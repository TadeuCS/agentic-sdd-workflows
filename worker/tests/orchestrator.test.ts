import { afterEach, describe, expect, it } from 'vitest';
import { createOrchestratorClient } from '../src/orchestrator.js';
import { startFakeOrchestrator, validMessage } from './helpers.js';

let closers: Array<() => Promise<void>> = [];
afterEach(async () => { await Promise.all(closers.map((c) => c())); closers = []; });

async function setup(status: number, delayMs = 0, timeoutMs = 2000) {
  const fake = await startFakeOrchestrator(() => ({ status, delayMs }));
  closers.push(fake.close);
  return { fake, client: createOrchestratorClient({ baseUrl: fake.baseUrl + '/', timeoutMs }) };
}

describe('OrchestratorClient.createRun', () => {
  it('envia POST /api/v1/runs com Idempotency-Key = deliveryId e corpo { title, specPath }', async () => {
    const { fake, client } = await setup(201);
    expect(await client.createRun(validMessage({ deliveryId: 'abc-9' }))).toBe('created');
    const call = fake.calls[0]!;
    expect(call.method).toBe('POST');
    expect(call.url).toBe('/api/v1/runs');
    expect(call.headers['idempotency-key']).toBe('abc-9');
    expect(call.headers['content-type']).toMatch(/application\/json/);
    expect(JSON.parse(call.body)).toEqual({ title: 'Adicionar login', specPath: 'docs/specs/login-flow.md' });
  });

  it('trata 200 (run ja existente para a chave) como sucesso', async () => {
    expect(await (await setup(200)).client.createRun(validMessage())).toBe('created');
  });

  it('classifica 400 e 422 como mensagem venenosa', async () => {
    expect(await (await setup(400)).client.createRun(validMessage())).toBe('poison');
    expect(await (await setup(422)).client.createRun(validMessage())).toBe('poison');
  });

  it.each([401, 403, 404, 408, 429, 500, 502, 503])('classifica %i como retentativa (nao apaga)', async (status) => {
    expect(await (await setup(status)).client.createRun(validMessage())).toBe('retry');
  });

  it('classifica falha de rede como retentativa', async () => {
    const client = createOrchestratorClient({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 1000 });
    expect(await client.createRun(validMessage())).toBe('retry');
  });

  it('aplica timeout na chamada HTTP e devolve retentativa', async () => {
    const { client } = await setup(201, 500, 50);
    const t0 = Date.now();
    expect(await client.createRun(validMessage())).toBe('retry');
    expect(Date.now() - t0).toBeLessThan(450);
  });

  it('nao segue redirecionamentos', async () => {
    const { fake, client } = await setup(302);
    expect(await client.createRun(validMessage())).toBe('retry');
    expect(fake.calls).toHaveLength(1);
  });
});
