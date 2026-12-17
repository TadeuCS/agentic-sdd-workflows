import { afterEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp, type App } from '../src/app.js';
import { createOrchestratorClient } from '../../worker/src/orchestrator.js';
import { component, responseSchema, validate } from './openapi.js';

const validMessage = (over: { deliveryId?: string } = {}) => ({
  deliveryId: 'delivery-1',
  title: 'Adicionar login',
  specPath: 'docs/specs/login-flow.md',
  ...over,
});

let app: App | undefined;
afterEach(async () => {
  if (app) await new Promise<void>((resolve) => app!.server.close(() => resolve()));
  app = undefined;
});

/** Sobe o orquestrador real em memoria (127.0.0.1, porta 0) e registra o que o worker enviou. */
async function boot() {
  app = buildApp({ artifactsDir: mkdtempSync(join(tmpdir(), 'sdd-contract-')) });
  await new Promise<void>((resolve) => app!.server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const sent: { body: unknown; headers: Record<string, string> }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    sent.push({ body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> });
    return fetch(input, init);
  };
  return { baseUrl, sent, client: createOrchestratorClient({ baseUrl, timeoutMs: 2000, fetchImpl }) };
}

describe('contrato worker -> orquestrador real (contracts/orchestrator-api.yaml)', () => {
  it('o corpo do POST /api/v1/runs do worker satisfaz CreateRunRequest', async () => {
    const { client, sent } = await boot();
    await client.createRun(validMessage());
    const body = sent[0]!.body as { title: string; specPath: string };
    expect(validate(component('CreateRunRequest'), body)).toEqual([]);
    const schema = component('CreateRunRequest') as { properties: { specPath: { pattern: string }; title: { maxLength: number } } };
    expect(body.specPath).toMatch(new RegExp(schema.properties.specPath.pattern));
    expect(body.title.length).toBeLessThanOrEqual(schema.properties.title.maxLength);
  });

  it('o orquestrador real aceita o corpo (201), devolve Run valido e reaproveita o Idempotency-Key (200)', async () => {
    const { client, baseUrl } = await boot();
    const message = validMessage({ deliveryId: 'contract-delivery-1' });
    expect(await client.createRun(message)).toBe('created');
    expect(await client.createRun(message)).toBe('created');
    const res = await fetch(`${baseUrl}/api/v1/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': message.deliveryId },
      body: JSON.stringify({ title: message.title, specPath: message.specPath }),
    });
    expect(res.status).toBe(200);
    expect(validate(responseSchema('/api/v1/runs', 'post', '201'), await res.json())).toEqual([]);
  });

  it('mensagem com specPath fora do padrao e rejeitada com 400 pelo orquestrador (veneno)', async () => {
    const { baseUrl } = await boot();
    const res = await fetch(`${baseUrl}/api/v1/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'x', specPath: '../etc/passwd' }),
    });
    expect(res.status).toBe(400);
  });
});
