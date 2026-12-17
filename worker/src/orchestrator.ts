import type { SddRunRequested } from './validate.js';

export type Outcome = 'created' | 'poison' | 'retry';
export interface OrchestratorClient {
  createRun(message: SddRunRequested): Promise<Outcome>;
}
export function createOrchestratorClient(_opts: { baseUrl: string; timeoutMs: number; fetchImpl?: typeof fetch }): OrchestratorClient {
  throw new Error('not implemented');
}
