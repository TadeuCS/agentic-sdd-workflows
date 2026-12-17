import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api/client.ts';
import type { RunEvent } from './api/types.ts';

const EVENTS_PAGE = 100;

export interface Resource<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  reload: () => void;
  setData: (data: T) => void;
}

/** Carrega um recurso; `key` identifica a consulta e `intervalMs` liga o polling sequencial (sem sobreposição). */
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>, key: string, intervalMs?: number): Resource<T> {
  const [state, setState] = useState<{ data: T | null; error: Error | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [version, setVersion] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const keyRef = useRef(key);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Troca de chave descarta o dado antigo; reload mantém o dado e só limpa o erro (sem piscar a tela).
    if (keyRef.current !== key) {
      keyRef.current = key;
      setState({ data: null, error: null, loading: true });
    } else {
      setState((s) => (s.data === null ? { data: null, error: null, loading: true } : s));
    }
    const run = async () => {
      try {
        const data = await loadRef.current(controller.signal);
        if (!controller.signal.aborted) setState({ data, error: null, loading: false });
      } catch (error) {
        if (!controller.signal.aborted) setState((s) => ({ ...s, error: error as Error, loading: false }));
      }
      if (intervalMs && !controller.signal.aborted) timer = setTimeout(run, intervalMs);
    };
    void run();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, intervalMs, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const setData = useCallback((data: T) => setState({ data, error: null, loading: false }), []);
  return { ...state, reload, setData };
}

/** Polling incremental de eventos (`after=<último seq>`); com `active` falso faz só a busca final. */
export function useRunEvents(runId: string, active: boolean, intervalMs: number): { events: RunEvent[]; error: Error | null } {
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const lastSeq = useRef(0);
  const lastRun = useRef(runId);

  useEffect(() => {
    if (lastRun.current !== runId) {
      lastRun.current = runId;
      lastSeq.current = 0;
      setEvents([]);
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      let batchSize = 0;
      try {
        const batch = (await api.listEvents(runId, lastSeq.current, controller.signal)).filter((e) => e.seq > lastSeq.current);
        if (controller.signal.aborted) return;
        batchSize = batch.length;
        if (batch.length > 0) {
          lastSeq.current = batch[batch.length - 1]?.seq ?? lastSeq.current;
          setEvents((prev) => [...prev, ...batch]);
        }
        setError(null);
      } catch (e) {
        if (controller.signal.aborted) return;
        setError(e as Error);
      }
      if (active) timer = setTimeout(run, batchSize >= EVENTS_PAGE ? 0 : intervalMs);
      else if (batchSize >= EVENTS_PAGE) timer = setTimeout(run, 0);
    };
    void run();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [runId, active, intervalMs]);

  return { events, error };
}
