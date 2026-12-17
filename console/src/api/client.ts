import type { Run, RunEvent, RunStatus, RunSummary, StageDecisionRequest, StageName, WorkersStatus } from './types.ts';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly traceId: string | null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const BASE = '/api/v1';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  if (res.ok) return (await res.json()) as T;
  const body = (await res.json().catch(() => null)) as { error?: string; code?: string; traceId?: string | null } | null;
  throw new ApiError(
    body?.error ?? `Falha na requisição (HTTP ${res.status})`,
    res.status,
    body?.code ?? `HTTP_${res.status}`,
    body?.traceId ?? null,
  );
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const api = {
  listRuns: async (filter: { status?: RunStatus; limit?: number } = {}, signal?: AbortSignal): Promise<RunSummary[]> =>
    (await request<{ runs: RunSummary[] }>(`/runs${query(filter)}`, { signal })).runs,
  getRun: (id: string, signal?: AbortSignal) => request<Run>(`/runs/${encodeURIComponent(id)}`, { signal }),
  listEvents: async (id: string, after: number, signal?: AbortSignal): Promise<RunEvent[]> =>
    (await request<{ events: RunEvent[] }>(`/runs/${encodeURIComponent(id)}/events${query({ after })}`, { signal })).events,
  decide: (id: string, stage: StageName, body: StageDecisionRequest) =>
    request<Run>(`/runs/${encodeURIComponent(id)}/stages/${stage}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  getWorkers: (signal?: AbortSignal) => request<WorkersStatus>('/workers', { signal }),
};
