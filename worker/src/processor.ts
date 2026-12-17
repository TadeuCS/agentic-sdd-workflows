import type { Logger } from './log.js';
import type { OrchestratorClient } from './orchestrator.js';

export async function processBody(_body: string | undefined, _client: OrchestratorClient, _log: Logger): Promise<'delete' | 'keep'> {
  throw new Error('not implemented');
}
