import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useResource, useRunEvents } from '../src/hooks.ts';
import { api } from '../src/api/client.ts';
import type { RunEvent } from '../src/api/types.ts';

const event = (seq: number): RunEvent => ({ seq, runId: 'r1', stage: null, level: 'INFO', message: `e${seq}`, at: '2026-01-01T00:00:00Z' });

describe('useResource', () => {
  it('carrega o dado e sai do estado de loading', async () => {
    const { result } = renderHook(() => useResource(async () => 42, 'k'));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.data).toBe(42));
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('expõe o erro e permite recarregar com reload', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('falhou')).mockResolvedValue('ok');
    const { result } = renderHook(() => useResource(load, 'k'));
    await waitFor(() => expect(result.current.error?.message).toBe('falhou'));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data).toBe('ok'));
    expect(result.current.error).toBeNull();
  });

  it('faz polling sequencial no intervalo e para ao desmontar', async () => {
    const load = vi.fn().mockResolvedValue(1);
    const { unmount } = renderHook(() => useResource(load, 'k', 10));
    await waitFor(() => expect(load.mock.calls.length).toBeGreaterThanOrEqual(3));
    unmount();
    const calls = load.mock.calls.length;
    await new Promise((r) => setTimeout(r, 40));
    expect(load.mock.calls.length).toBe(calls);
  });

  it('aborta a requisição em andamento ao desmontar e ignora a resposta tardia', async () => {
    let signal: AbortSignal | undefined;
    let resolveLoad: (v: string) => void = () => {};
    const load = (s: AbortSignal) => {
      signal = s;
      return new Promise<string>((resolve) => { resolveLoad = resolve; });
    };
    const { result, unmount } = renderHook(() => useResource(load, 'k'));
    unmount();
    expect(signal?.aborted).toBe(true);
    resolveLoad('tarde');
    await new Promise((r) => setTimeout(r, 5));
    expect(result.current.data).toBeNull();
  });

  it('recarrega quando a chave muda, descartando o resultado da chave anterior', async () => {
    const load = vi.fn(async () => 'novo');
    const { result, rerender } = renderHook(({ k }) => useResource(load, k), { initialProps: { k: 'a' } });
    await waitFor(() => expect(result.current.data).toBe('novo'));
    rerender({ k: 'b' });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
});

describe('useRunEvents', () => {
  it('acumula eventos incrementalmente usando after=último seq, sem duplicar', async () => {
    const spy = vi.spyOn(api, 'listEvents')
      .mockResolvedValueOnce([event(1), event(2)])
      .mockResolvedValueOnce([event(2), event(3)])
      .mockResolvedValue([]);
    const { result, unmount } = renderHook(() => useRunEvents('r1', true, 10));
    await waitFor(() => expect(result.current.events.map((e) => e.seq)).toEqual([1, 2, 3]));
    expect(spy.mock.calls[0]?.[1]).toBe(0);
    expect(spy.mock.calls[1]?.[1]).toBe(2);
    unmount();
    spy.mockRestore();
  });

  it('com polling desativado faz apenas uma busca final', async () => {
    const spy = vi.spyOn(api, 'listEvents').mockResolvedValue([event(1)]);
    const { result } = renderHook(() => useRunEvents('r1', false, 10));
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 40));
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('reinicia a lista ao trocar de run', async () => {
    const spy = vi.spyOn(api, 'listEvents').mockImplementation(async (id) => [{ ...event(1), runId: id }]);
    const { result, rerender } = renderHook(({ id }) => useRunEvents(id, false, 10), { initialProps: { id: 'r1' } });
    await waitFor(() => expect(result.current.events[0]?.runId).toBe('r1'));
    rerender({ id: 'r2' });
    await waitFor(() => expect(result.current.events[0]?.runId).toBe('r2'));
    expect(result.current.events).toHaveLength(1);
    spy.mockRestore();
  });

  it('registra erro de polling e continua tentando', async () => {
    const spy = vi.spyOn(api, 'listEvents').mockRejectedValueOnce(new Error('rede')).mockResolvedValue([event(1)]);
    const { result, unmount } = renderHook(() => useRunEvents('r1', true, 300));
    await waitFor(() => expect(result.current.error?.message).toBe('rede'));
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    expect(result.current.error).toBeNull();
    unmount();
    spy.mockRestore();
  });

  it('busca imediatamente a próxima página quando o lote vem cheio', async () => {
    const full = Array.from({ length: 100 }, (_v, i) => event(i + 1));
    const spy = vi.spyOn(api, 'listEvents').mockResolvedValueOnce(full).mockResolvedValue([event(101)]);
    const { result } = renderHook(() => useRunEvents('r1', false, 10_000));
    await waitFor(() => expect(result.current.events).toHaveLength(101));
    spy.mockRestore();
  });
});
