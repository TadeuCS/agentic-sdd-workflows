import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import schema from './sdd-run-requested.schema.json' with { type: 'json' };

export interface SddRunRequested {
  type: 'sdd.run.requested';
  version: 1;
  deliveryId: string;
  repository: string;
  title: string;
  specPath: string;
  requestedAt: string;
}
export type ParseResult = { ok: true; message: SddRunRequested } | { ok: false; reason: string };

// ajv-formats e CJS: sob NodeNext o default vem embrulhado.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;
const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile<SddRunRequested>(schema);

/** O motivo lista so caminhos e palavras-chave do schema, nunca valores da mensagem. */
export function parseMessage(body: string | undefined): ParseResult {
  if (!body) return { ok: false, reason: 'empty body' };
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return { ok: false, reason: 'invalid json' };
  }
  if (validate(data)) return { ok: true, message: data };
  const reason = (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.keyword}`).join('; ');
  return { ok: false, reason };
}
