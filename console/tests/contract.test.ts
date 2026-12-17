import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createMockServer } from '../mock/app.ts';
import { loadSpec, responseSchema, validate } from './openapi.ts';

const spec = loadSpec();
let server: Server;
let base: string;

beforeAll(async () => {
  server = createMockServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as unknown };
}

function expectConforms(specPath: string, method: string, status: number, json: unknown) {
  expect(validate(spec, responseSchema(spec, specPath, method, status), json)).toEqual([]);
}

describe('contrato do mock contra contracts/orchestrator-api.yaml', () => {
  it('listRuns devolve RunSummary válidos, com os 3 estados do seed', async () => {
    const { status, json } = await call('GET', '/api/v1/runs');
    expect(status).toBe(200);
    expectConforms('/api/v1/runs', 'get', 200, json);
    const statuses = (json as { runs: { status: string }[] }).runs.map((r) => r.status);
    expect(new Set(statuses).size).toBeGreaterThanOrEqual(3);
  });

  it('getRun devolve Run com 6 etapas e regras de negócio', async () => {
    const list = (await call('GET', '/api/v1/runs')).json as { runs: { id: string }[] };
    for (const { id } of list.runs) {
      const { status, json } = await call('GET', `/api/v1/runs/${id}`);
      expect(status).toBe(200);
      expectConforms('/api/v1/runs/{id}', 'get', 200, json);
    }
  });

  it('listRunEvents devolve eventos válidos e respeita after', async () => {
    const list = (await call('GET', '/api/v1/runs')).json as { runs: { id: string }[] };
    const id = list.runs[0]?.id as string;
    const all = await call('GET', `/api/v1/runs/${id}/events`);
    expectConforms('/api/v1/runs/{id}/events', 'get', 200, all.json);
    const events = (all.json as { events: { seq: number }[] }).events;
    expect(events.length).toBeGreaterThan(1);
    const after = await call('GET', `/api/v1/runs/${id}/events?after=${events[0]?.seq}`);
    expect((after.json as { events: unknown[] }).events).toHaveLength(events.length - 1);
  });

  it('getWorkers devolve WorkersStatus válido com min 0', async () => {
    const { status, json } = await call('GET', '/api/v1/workers');
    expect(status).toBe(200);
    expectConforms('/api/v1/workers', 'get', 200, json);
    expect((json as { replicas: { min: number } }).replicas.min).toBe(0);
  });

  it('getWorkers com réplicas ativas valida cada worker (status e currentRunId)', async () => {
    const fixed = createMockServer({ now: () => 15_000 });
    await new Promise<void>((resolve) => fixed.listen(0, '127.0.0.1', resolve));
    const port = (fixed.address() as AddressInfo).port;
    const json = (await (await fetch(`http://127.0.0.1:${port}/api/v1/workers`)).json()) as { workers: unknown[] };
    await new Promise<void>((resolve) => fixed.close(() => resolve()));
    expect(json.workers.length).toBeGreaterThan(0);
    expectConforms('/api/v1/workers', 'get', 200, json);
  });

  it('getHealth devolve ok', async () => {
    const { json } = await call('GET', '/healthz');
    expectConforms('/healthz', 'get', 200, json);
  });

  it('respostas de erro seguem ErrorResponse (404 e 400)', async () => {
    const missing = await call('GET', '/api/v1/runs/00000000-0000-4000-8000-000000000000');
    expect(missing.status).toBe(404);
    expectConforms('/api/v1/runs/{id}', 'get', 404, missing.json);
    expect((missing.json as { code: string }).code).toBe('RUN_NOT_FOUND');
    const invalid = await call('GET', '/api/v1/runs?limit=0');
    expect(invalid.status).toBe(400);
    expectConforms('/api/v1/runs', 'get', 400, invalid.json);
  });

  it('createRun cria (201) e é idempotente por Idempotency-Key (200)', async () => {
    const body = { title: 'Nova feature', specPath: 'docs/specs/nova-feature.md' };
    const post = (key: string) =>
      fetch(`${base}/api/v1/runs`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(body) });
    const first = await post('k1');
    expect(first.status).toBe(201);
    const firstJson = (await first.json()) as { id: string };
    expectConforms('/api/v1/runs', 'post', 201, firstJson);
    const second = await post('k1');
    expect(second.status).toBe(200);
    expect(((await second.json()) as { id: string }).id).toBe(firstJson.id);
    const bad = await call('POST', '/api/v1/runs', { title: '', specPath: '../x' });
    expect(bad.status).toBe(400);
    expectConforms('/api/v1/runs', 'post', 400, bad.json);
  });

  it('decideStage aprova (200), rejeita incrementando tentativa e devolve 409 fora de AWAITING_APPROVAL', async () => {
    const list = (await call('GET', '/api/v1/runs?status=AWAITING_APPROVAL')).json as { runs: { id: string; currentStage: string }[] };
    const run = list.runs[0] as { id: string; currentStage: string };
    const path = `/api/v1/runs/${run.id}/stages/${run.currentStage}/decision`;
    const reject = await call('POST', path, { decision: 'REJECT', reviewer: 'ana', comment: 'faltam critérios' });
    expect(reject.status).toBe(200);
    expectConforms('/api/v1/runs/{id}/stages/{stage}/decision', 'post', 200, reject.json);
    const stage = (reject.json as { stages: { name: string; attempt: number }[] }).stages.find((s) => s.name === run.currentStage);
    expect(stage?.attempt).toBe(2);
    const approve = await call('POST', path, { decision: 'APPROVE', reviewer: 'ana' });
    expect(approve.status).toBe(200);
    const again = await call('POST', path, { decision: 'APPROVE', reviewer: 'ana' });
    expect(again.status).toBe(409);
    expectConforms('/api/v1/runs/{id}/stages/{stage}/decision', 'post', 409, again.json);
    expect((again.json as { code: string }).code).toBe('STAGE_NOT_AWAITING_APPROVAL');
    const invalid = await call('POST', path, { decision: 'MAYBE', reviewer: '' });
    expect(invalid.status).toBe(400);
    const gone = await call('POST', '/api/v1/runs/00000000-0000-4000-8000-000000000000/stages/SPEC/decision', { decision: 'APPROVE', reviewer: 'a' });
    expect(gone.status).toBe(404);
  });
});

describe('validador OpenAPI (prova que o teste de contrato detecta divergências)', () => {
  const runSchema = { $ref: '#/components/schemas/Run' };
  const goodRun = () => ({
    id: '3f8c0c1e-8a7c-4c52-9d1e-5f1d2b7a9e10', title: 't', specPath: 'docs/specs/a.md', status: 'RUNNING', currentStage: null,
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', businessRules: [],
    stages: ['SPEC', 'PLAN', 'TDD', 'SAST', 'REVIEW', 'PR'].map((name) => ({
      name, status: 'PENDING', agent: 'fake', requiresApproval: false, attempt: 1, startedAt: null, finishedAt: null, artifacts: [],
    })),
  });

  it('aceita um Run válido', () => {
    expect(validate(spec, runSchema, goodRun())).toEqual([]);
  });

  it.each([
    ['enum inválido', (r: ReturnType<typeof goodRun>) => ({ ...r, status: 'DONE' }), 'enum'],
    ['campo obrigatório ausente', (r: ReturnType<typeof goodRun>) => ({ ...r, businessRules: undefined }), 'obrigatório'],
    ['tipo errado', (r: ReturnType<typeof goodRun>) => ({ ...r, title: 42 }), 'esperado string'],
    ['null em campo não anulável', (r: ReturnType<typeof goodRun>) => ({ ...r, title: null }), 'null'],
    ['quantidade de etapas', (r: ReturnType<typeof goodRun>) => ({ ...r, stages: r.stages.slice(0, 5) }), 'poucos itens'],
    ['attempt abaixo do mínimo', (r: ReturnType<typeof goodRun>) => ({ ...r, stages: r.stages.map((s) => ({ ...s, attempt: 0 })) }), 'mínimo'],
    ['data inválida', (r: ReturnType<typeof goodRun>) => ({ ...r, createdAt: 'ontem' }), 'formato'],
  ])('rejeita %s', (_name, mutate, fragment) => {
    const json = JSON.parse(JSON.stringify(mutate(goodRun()))) as unknown;
    expect(validate(spec, runSchema, json).join('\n')).toContain(fragment);
  });
});
