import { DeleteMessageCommand, ReceiveMessageCommand } from '@aws-sdk/client-sqs';
import type { Health } from './health.js';
import type { Logger } from './log.js';
import type { OrchestratorClient } from './orchestrator.js';
import { processBody } from './processor.js';

export interface SqsLike {
  send(command: unknown, options?: { abortSignal?: AbortSignal }): Promise<unknown>;
}
export interface WorkerDeps {
  sqs: SqsLike;
  queueUrl: string;
  waitTimeSeconds: number;
  client: OrchestratorClient;
  log: Logger;
  health: Health;
  backoffMaxMs?: number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}
export interface Worker {
  run(): Promise<void>;
  stop(): void;
}

const abortableSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
  });

/**
 * Um loop sequencial (1 mensagem por vez). stop() aborta so o long poll/backoff;
 * a mensagem em processamento termina e e apagada antes de run() resolver.
 */
export function createWorker(deps: WorkerDeps): Worker {
  const stopper = new AbortController();
  const sleep = deps.sleep ?? abortableSleep;
  const backoffMax = deps.backoffMaxMs ?? 30000;
  const { sqs, queueUrl, log, health } = deps;

  async function handle(message: { Body?: string; ReceiptHandle?: string }): Promise<void> {
    if (!message.ReceiptHandle) {
      log({ level: 'error', msg: 'message without receipt handle' });
      return;
    }
    if ((await processBody(message.Body, deps.client, log)) !== 'delete') return;
    try {
      await sqs.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: message.ReceiptHandle }), {
        abortSignal: AbortSignal.timeout(10000),
      });
    } catch (err) {
      // A mensagem volta apos o visibility timeout; a Idempotency-Key evita run duplicado.
      log({ level: 'error', msg: 'delete failed', errorName: err instanceof Error ? err.name : 'unknown' });
    }
  }

  return {
    stop: () => stopper.abort(),
    async run() {
      let failures = 0;
      while (!stopper.signal.aborted) {
        try {
          const out = (await sqs.send(
            new ReceiveMessageCommand({ QueueUrl: queueUrl, MaxNumberOfMessages: 1, WaitTimeSeconds: deps.waitTimeSeconds }),
            { abortSignal: stopper.signal },
          )) as { Messages?: Array<{ Body?: string; ReceiptHandle?: string }> };
          failures = 0;
          health.markPoll(true);
          for (const m of out.Messages ?? []) await handle(m);
        } catch (err) {
          if (stopper.signal.aborted) break;
          health.markPoll(false);
          log({ level: 'error', msg: 'receive failed', errorName: err instanceof Error ? err.name : 'unknown' });
          await sleep(Math.min(1000 * 2 ** failures++, backoffMax), stopper.signal);
        }
      }
      health.markStopped();
      log({ level: 'info', msg: 'worker stopped' });
    },
  };
}
