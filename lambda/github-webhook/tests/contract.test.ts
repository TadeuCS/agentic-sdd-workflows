import { readFileSync } from 'node:fs';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import { createHandler } from '../src/handler.js';
import { SECRET, issueLabeled, makeEvent, pushAddingSpec } from './helpers.js';

const schema = JSON.parse(readFileSync(new URL('../../../contracts/sdd-run-requested.schema.json', import.meta.url), 'utf8'));
// ajv-formats e CJS: sob NodeNext o default vem embrulhado.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;
const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(schema);

async function produced(eventName: string, payload: unknown): Promise<unknown> {
  let body = '';
  const handler = createHandler({
    secret: SECRET,
    queueUrl: 'q',
    sqs: { send: async (c) => { body = (c as SendMessageCommand).input.MessageBody!; return {}; } },
    log: () => {},
  });
  await handler(makeEvent(eventName, payload));
  return JSON.parse(body);
}

describe('contrato C3 (sdd-run-requested.schema.json)', () => {
  it('mensagem gerada a partir de issue valida contra o schema do contrato', async () => {
    const msg = await produced('issues', issueLabeled());
    expect(validate(msg), JSON.stringify(validate.errors)).toBe(true);
  });

  it('mensagem gerada a partir de push valida contra o schema do contrato', async () => {
    const msg = await produced('push', pushAddingSpec());
    expect(validate(msg), JSON.stringify(validate.errors)).toBe(true);
  });

  it('o validador detecta campo extra, tipo errado e caminho invalido (sanidade do teste)', async () => {
    const msg = (await produced('issues', issueLabeled())) as Record<string, unknown>;
    expect(validate({ ...msg, extra: 1 })).toBe(false);
    expect(validate({ ...msg, version: 2 })).toBe(false);
    expect(validate({ ...msg, specPath: '../x.md' })).toBe(false);
    expect(validate({ ...msg, requestedAt: 'ontem' })).toBe(false);
    expect(validate({ ...msg, deliveryId: 'delivery-1' })).toBe(false);
  });
});
