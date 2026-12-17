import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, startApp, stopApp, VALID_RUN, waitFor, type Started } from './helpers.js';
import { component, responseSchema, spec, validate } from './openapi.js';

describe('contrato C1 (contracts/orchestrator-api.yaml)', () => {
  let s: Started;
  beforeAll(async () => {
    s = await startApp();
  });
  afterAll(() => stopApp(s));

  it('mantém os enums do contrato na ordem esperada', () => {
    expect((component('StageName') as { enum: string[] }).enum).toEqual(['SPEC', 'PLAN', 'TDD', 'SAST', 'REVIEW', 'PR']);
    expect((spec['servers'] as { url: string }[])[0]?.url).toBe('http://127.0.0.1:8080');
  });

  it('GET /healthz devolve o schema do contrato', async () => {
    const res = await call(s.base, 'GET', '/healthz');
    expect(res.status).toBe(200);
    expect(validate(responseSchema('/healthz', 'get', '200'), res.json)).toEqual([]);
  });

  it('POST /api/v1/runs devolve Run válido com 6 etapas', async () => {
    const res = await call(s.base, 'POST', '/api/v1/runs', VALID_RUN);
    expect(res.status).toBe(201);
    expect(validate(responseSchema('/api/v1/runs', 'post', '201'), res.json)).toEqual([]);
    expect(res.json?.['stages']).toHaveLength(6);
  });

  it('GET /api/v1/runs e /runs/{id} devolvem schemas do contrato', async () => {
    const created = await call(s.base, 'POST', '/api/v1/runs', VALID_RUN);
    const list = await call(s.base, 'GET', '/api/v1/runs');
    expect(validate(responseSchema('/api/v1/runs', 'get', '200'), list.json)).toEqual([]);
    const one = await call(s.base, 'GET', `/api/v1/runs/${created.json?.['id']}`);
    expect(validate(responseSchema('/api/v1/runs/{id}', 'get', '200'), one.json)).toEqual([]);
  });

  it('GET /runs/{id}/events devolve eventos válidos', async () => {
    const created = await call(s.base, 'POST', '/api/v1/runs', VALID_RUN);
    const id = created.json?.['id'];
    const res = await waitFor(
      () => call(s.base, 'GET', `/api/v1/runs/${id}/events`),
      (r) => (r.json?.['events'] as unknown[]).length > 0,
    );
    expect(validate(responseSchema('/api/v1/runs/{id}/events', 'get', '200'), res.json)).toEqual([]);
  });

  it('GET /workers devolve WorkersStatus com min = 0', async () => {
    const res = await call(s.base, 'GET', '/api/v1/workers');
    expect(validate(responseSchema('/api/v1/workers', 'get', '200'), res.json)).toEqual([]);
    expect(res.json?.['replicas'].min).toBe(0);
  });

  it('erros seguem ErrorResponse (400 e 404)', async () => {
    const bad = await call(s.base, 'POST', '/api/v1/runs', { title: '', specPath: '../x' });
    const missing = await call(s.base, 'GET', '/api/v1/runs/00000000-0000-4000-8000-000000000000');
    for (const r of [bad, missing]) expect(validate(component('ErrorResponse'), r.json)).toEqual([]);
    expect(bad.json?.['code']).toBe('VALIDATION_ERROR');
    expect(missing.json?.['code']).toBe('RUN_NOT_FOUND');
  });
});
