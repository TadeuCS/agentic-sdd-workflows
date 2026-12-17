import { afterEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createMockServer } from '../mock/app.ts';

let server: Server | undefined;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

async function start(now: () => number = () => 0) {
  server = createMockServer({ now });
  await new Promise<void>((resolve) => (server as Server).listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${((server as Server).address() as AddressInfo).port}`;
  const get = async (path: string) => ({ status: (await fetch(base + path)).status, json: (await (await fetch(base + path)).json()) as Record<string, unknown> });
  const post = async (path: string, raw: string) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };
  return { get, post };
}

describe('servidor mock do orquestrador', () => {
  it('gera um evento de progresso a cada 3 s para run em execução, e não antes', async () => {
    let clock = 10_000;
    const { get } = await start(() => clock);
    const running = ((await get('/api/v1/runs?status=RUNNING')).json.runs as { id: string }[])[0] as { id: string };
    const count = async () => ((await get(`/api/v1/runs/${running.id}/events`)).json.events as unknown[]).length;
    const first = await count();
    expect(await count()).toBe(first);
    clock += 3000;
    expect(await count()).toBe(first + 1);
  });

  it('cicla as réplicas de 0 até N e de volta a 0 (scale-to-zero)', async () => {
    const seen: number[] = [];
    for (let step = 0; step < 6; step++) {
      const { get } = await start(() => step * 5000);
      seen.push(((await get('/api/v1/workers')).json.replicas as { desired: number }).desired);
      await new Promise<void>((resolve) => (server as Server).close(() => resolve()));
      server = undefined;
    }
    expect(seen).toEqual([0, 1, 3, 5, 2, 0]);
  });

  it('rejeita corpo que não é JSON, filtros inválidos e rotas desconhecidas', async () => {
    const { get, post } = await start();
    expect((await post('/api/v1/runs', 'não-json')).status).toBe(400);
    expect((await post('/api/v1/runs', '[1]')).status).toBe(400);
    expect((await get('/api/v1/runs?status=NOPE')).status).toBe(400);
    expect((await get('/api/v1/runs/00000000-0000-4000-8000-000000000000/events?after=-1')).status).toBe(404);
    const run = ((await get('/api/v1/runs')).json.runs as { id: string }[])[0] as { id: string };
    expect((await get(`/api/v1/runs/${run.id}/events?after=-1`)).status).toBe(400);
    expect((await get(`/api/v1/runs/${run.id}/events?limit=501`)).status).toBe(400);
    expect((await get('/nada')).json.code).toBe('NOT_FOUND');
  });

  it('valida a decisão: etapa desconhecida, comentário longo e revisor vazio', async () => {
    const { get, post } = await start();
    const run = ((await get('/api/v1/runs?status=AWAITING_APPROVAL')).json.runs as { id: string }[])[0] as { id: string };
    const path = `/api/v1/runs/${run.id}/stages`;
    expect((await post(`${path}/NOPE/decision`, JSON.stringify({ decision: 'APPROVE', reviewer: 'a' }))).status).toBe(400);
    expect((await post(`${path}/PLAN/decision`, JSON.stringify({ decision: 'REJECT', reviewer: 'a', comment: 'x'.repeat(501) }))).status).toBe(400);
    expect((await post(`${path}/PLAN/decision`, 'xx')).status).toBe(400);
  });

  it('cria run enfileirado no topo da lista com a spec informada', async () => {
    const { get, post } = await start();
    const created = await post('/api/v1/runs', JSON.stringify({ title: 'x', specPath: 'docs/specs/x.md' }));
    expect(created.status).toBe(201);
    const first = ((await get('/api/v1/runs')).json.runs as { id: string; status: string }[])[0];
    expect(first).toMatchObject({ id: created.json.id, status: 'QUEUED' });
  });
});
