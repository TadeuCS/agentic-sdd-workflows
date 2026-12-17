import type { Health } from './health.js';
import type { Logger } from './log.js';
import type { OrchestratorClient } from './orchestrator.js';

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
export function createWorker(_deps: WorkerDeps): Worker {
  throw new Error('not implemented');
}
