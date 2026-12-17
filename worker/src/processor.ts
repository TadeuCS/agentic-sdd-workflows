import type { Logger } from './log.js';
import type { OrchestratorClient } from './orchestrator.js';
import { parseMessage } from './validate.js';

/** Decide o destino da mensagem: 'delete' (sucesso ou veneno) ou 'keep' (volta a fila; DLQ apos 3). */
export async function processBody(body: string | undefined, client: OrchestratorClient, log: Logger): Promise<'delete' | 'keep'> {
  const parsed = parseMessage(body);
  if (!parsed.ok) {
    log({ level: 'error', msg: 'poison message dropped', cause: 'schema', reason: parsed.reason });
    return 'delete';
  }
  const { deliveryId } = parsed.message;
  const outcome = await client.createRun(parsed.message);
  if (outcome === 'created') {
    log({ level: 'info', msg: 'run created', deliveryId });
    return 'delete';
  }
  if (outcome === 'poison') {
    log({ level: 'error', msg: 'poison message dropped', cause: 'rejected by orchestrator', deliveryId });
    return 'delete';
  }
  log({ level: 'warn', msg: 'orchestrator unavailable, message kept', deliveryId });
  return 'keep';
}
