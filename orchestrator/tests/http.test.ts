import { afterEach, describe, expect, it } from 'vitest';
import { call, startApp, stopApp, VALID_RUN, waitFor, type Started } from './helpers.js';

let started: Started | undefined;
afterEach(async () => {
  if (started) await stopApp(started);
  started = undefined;
});
const boot = async (o = {}) => (started = await startApp(o));

describe('servidor HTTP', () => {
  it('Idempotency-Key repetida devolve o mesmo run com 200 em vez de 201', async () => {
    await boot();
    const h = { 'idempotency-key': 'delivery-1' };
    const a = await call(started!.base, 'POST', '/api/v1/runs', VALID_RUN, h);
    const b = await call(started!.base, 'POST', '/api/v1/runs', VALID_RUN, h);
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.json!['id']).toBe(a.json!['id']);
    expect((await call(started!.base, 'GET', '/api/v1/runs')).json!['runs']).toHaveLength(1);
  });

  it('lista runs com filtro por status, limite e mais recentes primeiro', async () => {
    await boot();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      ids.push((await call(started!.base, 'POST', '/api/v1/runs', VALID_RUN)).json!['id']);
      await new Promise((r) => setTimeout(r, 5));
    }
    await waitFor(() => call(started!.base, 'GET', '/api/v1/runs?status=AWAITING_APPROVAL'), (r) => r.json!['runs'].length === 3);
    const all = (await call(started!.base, 'GET', '/api/v1/runs?limit=2')).json!['runs'] as { id: string }[];
    expect(all.map((r) => r.id)).toEqual([ids[2], ids[1]]);
    expect((await call(started!.base, 'GET', '/api/v1/runs?status=FAILED')).json!['runs']).toEqual([]);
  });

  it.each(['status=NOPE', 'limit=0', 'limit=101', 'limit=abc'])('GET /runs com %s devolve 400', async (qs) => {
    await boot();
    const res = await call(started!.base, 'GET', `/api/v1/runs?${qs}`);
    expect([res.status, res.json!['code']]).toEqual([400, 'VALIDATION_ERROR']);
  });

  it('eventos aceitam after/limit e validam os parâmetros', async () => {
    await boot();
    const id = (await call(started!.base, 'POST', '/api/v1/runs', VALID_RUN)).json!['id'];
    await waitFor(() => call(started!.base, 'GET', `/api/v1/runs/${id}`), (r) => r.json!['status'] === 'AWAITING_APPROVAL');
    const all = (await call(started!.base, 'GET', `/api/v1/runs/${id}/events`)).json!['events'] as { seq: number }[];
    const rest = (await call(started!.base, 'GET', `/api/v1/runs/${id}/events?after=1&limit=1`)).json!['events'] as { seq: number }[];
    expect(rest.map((e) => e.seq)).toEqual([2]);
    expect(all.length).toBeGreaterThan(1);
    expect((await call(started!.base, 'GET', `/api/v1/runs/${id}/events?after=-1`)).status).toBe(400);
    expect((await call(started!.base, 'GET', `/api/v1/runs/${id}/events?limit=501`)).status).toBe(400);
    expect((await call(started!.base, 'GET', '/api/v1/runs/00000000-0000-4000-8000-000000000000/events')).status).toBe(404);
  });

  it.each([
    [{ title: '', specPath: 'docs/specs/a.md' }],
    [{ title: 'x'.repeat(121), specPath: 'docs/specs/a.md' }],
    [{ title: 'ok', specPath: '../etc/passwd' }],
    [{ title: 'ok', specPath: '/docs/specs/a.md' }],
    [{ title: 'ok', specPath: 'docs/specs/A.md' }],
    [{ title: 'ok', specPath: 'docs/specs/a.md', extra: 1 }],
    [{ specPath: 'docs/specs/a.md' }],
  ])('POST /runs rejeita corpo inválido %j', async (body) => {
    await boot();
    expect((await call(started!.base, 'POST', '/api/v1/runs', body)).status).toBe(400);
  });

  it('rejeita JSON malformado (400), content-type errado (415) e corpo acima de 16 KB (413)', async () => {
    await boot();
    expect((await call(started!.base, 'POST', '/api/v1/runs', '{oops')).json!['code']).toBe('VALIDATION_ERROR');
    expect((await call(started!.base, 'POST', '/api/v1/runs', '{}', { 'content-type': 'text/plain' })).status).toBe(415);
    const big = await call(started!.base, 'POST', '/api/v1/runs', JSON.stringify({ title: 'x'.repeat(20_000), specPath: 'docs/specs/a.md' }));
    expect(big.status).toBe(413);
  });

  it('inclui traceId nos erros e no header x-trace-id, sem stack', async () => {
    await boot();
    const res = await call(started!.base, 'GET', '/api/v1/runs/nao-existe');
    expect(res.status).toBe(404);
    expect(res.json!['traceId']).toBe(res.headers.get('x-trace-id'));
    expect(JSON.stringify(res.json)).not.toMatch(/\bat \w/);
  });

  it('rota desconhecida devolve 404 NOT_FOUND e método errado devolve 405', async () => {
    await boot();
    expect((await call(started!.base, 'GET', '/nada')).json!['code']).toBe('NOT_FOUND');
    expect((await call(started!.base, 'DELETE', '/api/v1/runs')).status).toBe(405);
    expect((await call(started!.base, 'POST', '/healthz')).status).toBe(405);
  });

  it('CORS só para CONSOLE_ORIGIN configurada, inclusive no preflight', async () => {
    await boot({ consoleOrigin: 'http://localhost:5173' });
    const ok = await call(started!.base, 'GET', '/healthz', undefined, { origin: 'http://localhost:5173' });
    expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    const other = await call(started!.base, 'GET', '/healthz', undefined, { origin: 'http://evil.example' });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
    const pre = await call(started!.base, 'OPTIONS', '/api/v1/runs', undefined, { origin: 'http://localhost:5173' });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-headers')).toContain('idempotency-key');
  });

  it('sem CONSOLE_ORIGIN não emite headers CORS', async () => {
    await boot();
    const res = await call(started!.base, 'GET', '/healthz', undefined, { origin: 'http://localhost:5173' });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});
