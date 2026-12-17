import { DeleteMessageCommand, ReceiveMessageCommand } from '@aws-sdk/client-sqs';
import { describe, expect, it, vi } from 'vitest';
import { createHealth } from '../src/health.js';
import type { Outcome } from '../src/orchestrator.js';
import { createWorker, type Worker } from '../src/worker.js';
import { validMessage } from './helpers.js';

interface Msg { Body?: string; ReceiptHandle?: string }

/** SQS falso: entrega as mensagens na ordem; depois disso, long poll que so termina por abort. */
function fakeSqs(messages: Msg[], opts: { failReceives?: number; failDeletes?: boolean } = {}) {
  const queue = [...messages];
  const deleted: string[] = [];
  const receives: ReceiveMessageCommand['input'][] = [];
  let failReceives = opts.failReceives ?? 0;
  const send = vi.fn(async (cmd: unknown, o?: { abortSignal?: AbortSignal }) => {
    if (cmd instanceof ReceiveMessageCommand) {
      receives.push(cmd.input);
      if (failReceives-- > 0) throw new Error('sqs down');
      const next = queue.shift();
      if (next) return { Messages: [next] };
      return new Promise((_res, rej) => {
        o?.abortSignal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    }
    if (cmd instanceof DeleteMessageCommand) {
      if (opts.failDeletes) throw new Error('delete failed');
      deleted.push(cmd.input.ReceiptHandle!);
      return {};
    }
    throw new Error('comando inesperado');
  });
  return { send, deleted, receives };
}

const msg = (id: string, m = validMessage()): Msg => ({ Body: JSON.stringify(m), ReceiptHandle: id });
const until = async (cond: () => boolean) => { for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5)); };

function build(sqs: ReturnType<typeof fakeSqs>, outcome: Outcome | (() => Promise<Outcome>) = 'created', extra: { sleep?: (ms: number) => Promise<void> } = {}) {
  const createRun = vi.fn(typeof outcome === 'function' ? outcome : async () => outcome);
  const health = createHealth({ staleMs: 60000 });
  const logs: Record<string, unknown>[] = [];
  const sleeps: number[] = [];
  const worker: Worker = createWorker({
    sqs,
    queueUrl: 'q-url',
    waitTimeSeconds: 20,
    client: { createRun },
    log: (e) => logs.push(e),
    health,
    backoffMaxMs: 4000,
    sleep: extra.sleep ? async (ms) => extra.sleep!(ms) : async (ms) => { sleeps.push(ms); },
  });
  return { worker, createRun, health, logs, sleeps };
}

describe('worker SQS -> orquestrador', () => {
  it('faz long poll de 20 s com no maximo 1 mensagem', async () => {
    const sqs = fakeSqs([]);
    const { worker } = build(sqs);
    const running = worker.run();
    await until(() => sqs.receives.length > 0);
    worker.stop();
    await running;
    expect(sqs.receives[0]).toMatchObject({ QueueUrl: 'q-url', MaxNumberOfMessages: 1, WaitTimeSeconds: 20 });
  });

  it('apaga a mensagem somente depois de criar o run', async () => {
    const sqs = fakeSqs([msg('r1')]);
    const { worker, createRun } = build(sqs);
    const running = worker.run();
    await until(() => sqs.deleted.length === 1);
    worker.stop();
    await running;
    expect(createRun).toHaveBeenCalledOnce();
    expect(sqs.deleted).toEqual(['r1']);
  });

  it('nao apaga quando o orquestrador responde 5xx ou cai (volta para a fila)', async () => {
    const sqs = fakeSqs([msg('r1')]);
    const { worker, createRun } = build(sqs, 'retry');
    const running = worker.run();
    await until(() => createRun.mock.calls.length === 1 && sqs.receives.length >= 2);
    worker.stop();
    await running;
    expect(sqs.deleted).toEqual([]);
  });

  it('apaga mensagem venenosa (JSON invalido) sem chamar o orquestrador', async () => {
    const sqs = fakeSqs([{ Body: '{nao-json', ReceiptHandle: 'bad' }]);
    const { worker, createRun } = build(sqs);
    const running = worker.run();
    await until(() => sqs.deleted.length === 1);
    worker.stop();
    await running;
    expect(createRun).not.toHaveBeenCalled();
    expect(sqs.deleted).toEqual(['bad']);
  });

  it('ignora mensagem sem ReceiptHandle sem quebrar o loop', async () => {
    const sqs = fakeSqs([{ Body: JSON.stringify(validMessage()) }, msg('r2')]);
    const { worker, logs } = build(sqs);
    const running = worker.run();
    await until(() => sqs.deleted.length === 1);
    worker.stop();
    await running;
    expect(sqs.deleted).toEqual(['r2']);
    expect(logs.some((l) => l.msg === 'message without receipt handle')).toBe(true);
  });

  it('continua apos falha no DeleteMessage (reentrega e idempotente)', async () => {
    const sqs = fakeSqs([msg('r1'), msg('r2')], { failDeletes: true });
    const { worker, createRun, logs } = build(sqs);
    const running = worker.run();
    await until(() => createRun.mock.calls.length === 2);
    worker.stop();
    await running;
    expect(logs.some((l) => l.msg === 'delete failed')).toBe(true);
  });

  it('faz backoff exponencial limitado quando o ReceiveMessage falha e se recupera', async () => {
    const sqs = fakeSqs([msg('r1')], { failReceives: 5 });
    const { worker, sleeps, health } = build(sqs);
    const running = worker.run();
    await until(() => sqs.deleted.length === 1);
    worker.stop();
    await running;
    expect(sleeps).toEqual([1000, 2000, 4000, 4000, 4000]);
    expect(health.isReady()).toBe(false); // parado
  });

  it('readiness reflete a saude do poll: falso com SQS fora, verdadeiro depois de poll ok', async () => {
    const sqs = fakeSqs([msg('r1')], { failReceives: 1 });
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const { worker, health } = build(sqs, 'created', { sleep: () => gate });
    const running = worker.run();
    await until(() => sqs.receives.length === 1);
    await new Promise((r) => setTimeout(r, 10));
    expect(health.isReady()).toBe(false);
    release();
    await until(() => sqs.receives.length === 2);
    await new Promise((r) => setTimeout(r, 10));
    expect(health.isReady()).toBe(true);
    worker.stop();
    await running;
  });

  it('SIGTERM durante o long poll encerra imediatamente sem processar nada', async () => {
    const sqs = fakeSqs([]);
    const { worker } = build(sqs);
    const running = worker.run();
    await until(() => sqs.receives.length === 1);
    const t0 = Date.now();
    worker.stop();
    await running;
    expect(Date.now() - t0).toBeLessThan(200);
  });

  it('SIGTERM durante o processamento termina a mensagem atual e nao recebe outra', async () => {
    const sqs = fakeSqs([msg('r1'), msg('r2')]);
    let finish!: () => void;
    const slow = new Promise<Outcome>((r) => { finish = () => r('created'); });
    const { worker, createRun } = build(sqs, () => slow);
    const running = worker.run();
    await until(() => createRun.mock.calls.length === 1);
    worker.stop();
    await new Promise((r) => setTimeout(r, 20));
    expect(sqs.deleted).toEqual([]); // ainda processando
    finish();
    await running;
    expect(sqs.deleted).toEqual(['r1']);
    expect(createRun).toHaveBeenCalledOnce();
    expect(sqs.receives).toHaveLength(1);
  });

  it('SIGTERM durante o backoff interrompe a espera', async () => {
    const sqs = fakeSqs([], { failReceives: 99 });
    const worker = createWorker({ sqs, queueUrl: 'q', waitTimeSeconds: 1, client: { createRun: async () => 'created' }, log: () => {}, health: createHealth({ staleMs: 1000 }), backoffMaxMs: 60000 });
    const running = worker.run();
    await until(() => sqs.receives.length === 1);
    await new Promise((r) => setTimeout(r, 10));
    worker.stop();
    await Promise.race([running, new Promise((_r, rej) => setTimeout(() => rej(new Error('nao encerrou')), 500))]);
  });

  it('usa o sleep padrao abortavel quando nao injetado', async () => {
    const sqs = fakeSqs([], { failReceives: 99 });
    const worker = createWorker({ sqs, queueUrl: 'q', waitTimeSeconds: 1, client: { createRun: async () => 'created' }, log: () => {}, health: createHealth({ staleMs: 1000 }), backoffMaxMs: 50 });
    const running = worker.run();
    await until(() => sqs.receives.length >= 2);
    worker.stop();
    await running;
    expect(sqs.receives.length).toBeGreaterThanOrEqual(2);
  });

  it('nao registra o corpo das mensagens nos logs', async () => {
    const sqs = fakeSqs([msg('r1', validMessage({ title: 'TITULO-SENSIVEL' }))]);
    const { worker, logs } = build(sqs);
    const running = worker.run();
    await until(() => sqs.deleted.length === 1);
    worker.stop();
    await running;
    expect(JSON.stringify(logs)).not.toContain('SENSIVEL');
  });
});
