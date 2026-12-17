import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/api/client.ts';

function stubFetch(status: number, body: unknown, raw = false) {
  const fn = vi.fn().mockResolvedValue(new Response(raw ? (body as string) : JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('cliente da API do orquestrador', () => {
  it('listRuns monta a query com status e limit e devolve as runs', async () => {
    const fetchFn = stubFetch(200, { runs: [{ id: 'a' }] });
    const runs = await api.listRuns({ status: 'FAILED', limit: 5 });
    expect(runs).toEqual([{ id: 'a' }]);
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/v1/runs?status=FAILED&limit=5');
  });

  it('listRuns sem filtros não envia query', async () => {
    const fetchFn = stubFetch(200, { runs: [] });
    await api.listRuns();
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/v1/runs');
  });

  it('getRun codifica o id e repassa o AbortSignal', async () => {
    const fetchFn = stubFetch(200, { id: 'x/y' });
    const controller = new AbortController();
    await api.getRun('x/y', controller.signal);
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/v1/runs/x%2Fy');
    expect((fetchFn.mock.calls[0]?.[1] as RequestInit).signal).toBe(controller.signal);
  });

  it('listEvents envia after e devolve apenas os eventos', async () => {
    const fetchFn = stubFetch(200, { events: [{ seq: 4 }] });
    expect(await api.listEvents('r1', 3)).toEqual([{ seq: 4 }]);
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/v1/runs/r1/events?after=3');
  });

  it('decide envia POST JSON com a decisão', async () => {
    const fetchFn = stubFetch(200, { id: 'r1' });
    await api.decide('r1', 'PLAN', { decision: 'REJECT', reviewer: 'ana', comment: 'ajustar' });
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/runs/r1/stages/PLAN/decision');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ decision: 'REJECT', reviewer: 'ana', comment: 'ajustar' });
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('getWorkers devolve o estado dos workers', async () => {
    const fetchFn = stubFetch(200, { replicas: { current: 0 } });
    expect(await api.getWorkers()).toEqual({ replicas: { current: 0 } });
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/v1/workers');
  });

  it('converte o corpo de erro do contrato em ApiError', async () => {
    stubFetch(409, { error: 'Etapa não aguarda', code: 'STAGE_NOT_AWAITING_APPROVAL', traceId: 't-1' });
    const error = await api.getRun('r1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'STAGE_NOT_AWAITING_APPROVAL', traceId: 't-1', message: 'Etapa não aguarda' });
  });

  it('usa mensagem genérica quando o erro não é JSON do contrato', async () => {
    stubFetch(502, '<html>bad gateway</html>', true);
    const error = (await api.getWorkers().catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ status: 502, code: 'HTTP_502', traceId: null });
    expect(error.message).toBe('Falha na requisição (HTTP 502)');
  });

  it('propaga falhas de rede sem mascarar', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(api.getWorkers()).rejects.toThrow('Failed to fetch');
  });
});
