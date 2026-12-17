import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { Run, RunEvent, RunStatus, StageName } from '../src/api/types.ts';
import { STAGE_NAMES, seed, type MockState } from './data.ts';

const STATUSES: RunStatus[] = ['QUEUED', 'RUNNING', 'AWAITING_APPROVAL', 'SUCCEEDED', 'FAILED', 'CANCELLED'];
const SPEC_PATH = /^docs\/specs\/[a-z0-9-]+\.md$/;
const RUN_ROUTE = /^\/api\/v1\/runs\/([^/]+)(?:\/(events)|\/stages\/([^/]+)\/(decision))?$/;
// Ciclo de réplicas para demonstrar o scale-to-zero (0 -> N -> 0), um passo a cada 5 s.
const REPLICA_CYCLE = [0, 1, 3, 5, 2, 0];
const HEARTBEAT_MS = 3000;

export type MockOptions = { now?: () => number };
type Json = Record<string, unknown>;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function fail(res: ServerResponse, status: number, code: string, error: string): void {
  send(res, status, { error, code, traceId: randomUUID() });
}

async function readJson(req: IncomingMessage): Promise<Json | null> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Json) : null;
  } catch {
    return null;
  }
}

function intParam(value: string | null, min: number, max: number, fallback: number): number | null {
  if (value === null) return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export function createMockServer(options: MockOptions = {}): Server {
  const now = options.now ?? Date.now;
  const state: MockState = seed(now());
  const idempotency = new Map<string, string>();
  const lastHeartbeat = new Map<string, number>();

  const addEvent = (run: Run, level: RunEvent['level'], message: string, stage: StageName | null = run.currentStage) => {
    const list = state.events.get(run.id) ?? [];
    list.push({ seq: list.length + 1, runId: run.id, stage, level, message, at: new Date(now()).toISOString() });
    state.events.set(run.id, list);
  };

  const heartbeat = (run: Run) => {
    if (run.status !== 'RUNNING') return;
    const last = lastHeartbeat.get(run.id) ?? 0;
    if (now() - last >= HEARTBEAT_MS) {
      lastHeartbeat.set(run.id, now());
      addEvent(run, 'INFO', `Progresso da etapa ${run.currentStage}: execução em andamento`);
    }
  };

  const createRun = (title: string, specPath: string): Run => {
    const base = seed(now()).runs[0] as Run;
    const run: Run = {
      ...base,
      id: randomUUID(),
      title,
      specPath,
      status: 'QUEUED',
      currentStage: null,
      createdAt: new Date(now()).toISOString(),
      updatedAt: new Date(now()).toISOString(),
      businessRules: [],
      stages: base.stages.map((s) => ({ ...s, status: 'PENDING', attempt: 1, startedAt: null, finishedAt: null, artifacts: [] })),
    };
    state.runs.unshift(run);
    addEvent(run, 'INFO', 'Run enfileirado', null);
    return run;
  };

  const decide = (run: Run, stageName: StageName, body: Json): { status: number; body: unknown } | null => {
    const stage = run.stages.find((s) => s.name === stageName);
    if (!stage || stage.status !== 'AWAITING_APPROVAL') return null;
    const stamp = new Date(now()).toISOString();
    run.updatedAt = stamp;
    if (body.decision === 'APPROVE') {
      stage.status = 'APPROVED';
      stage.finishedAt = stamp;
      const next = run.stages[STAGE_NAMES.indexOf(stageName) + 1];
      if (next) Object.assign(next, { status: 'RUNNING', startedAt: stamp });
      run.currentStage = next?.name ?? null;
      run.status = next ? 'RUNNING' : 'SUCCEEDED';
      addEvent(run, 'INFO', `Etapa ${stageName} aprovada por ${String(body.reviewer)}`, stageName);
    } else {
      stage.attempt += 1;
      addEvent(run, 'WARN', `Etapa ${stageName} rejeitada por ${String(body.reviewer)}: ${String(body.comment ?? '')}`.slice(0, 500), stageName);
    }
    return { status: 200, body: run };
  };

  return createServer((req, res) => {
    void route(req, res).catch(() => fail(res, 500, 'INTERNAL_ERROR', 'Erro interno'));
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://mock');
    const method = req.method ?? 'GET';
    if (url.pathname === '/healthz') return send(res, 200, { status: 'ok' });
    if (url.pathname === '/api/v1/workers') return send(res, 200, workers());
    if (url.pathname === '/api/v1/runs') {
      if (method === 'GET') return listRuns(res, url);
      if (method === 'POST') return postRun(req, res);
    }
    const match = RUN_ROUTE.exec(url.pathname);
    if (!match) return fail(res, 404, 'NOT_FOUND', 'Rota não encontrada');
    const [, id, events, stageParam, decision] = match;
    const run = state.runs.find((r) => r.id === id);
    if (!run) return fail(res, 404, 'RUN_NOT_FOUND', 'Run não encontrado');
    if (events) return listEvents(res, url, run);
    if (decision && method === 'POST') return postDecision(req, res, run, stageParam as string);
    return send(res, 200, run);
  }

  function listRuns(res: ServerResponse, url: URL): void {
    const status = url.searchParams.get('status');
    const limit = intParam(url.searchParams.get('limit'), 1, 100, 20);
    if (limit === null || (status !== null && !STATUSES.includes(status as RunStatus))) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Parâmetros inválidos');
    }
    const runs = state.runs.filter((r) => status === null || r.status === status).slice(0, limit);
    send(res, 200, { runs: runs.map(({ stages: _s, businessRules: _b, ...summary }) => summary) });
  }

  async function postRun(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJson(req);
    const title = body?.title;
    const specPath = body?.specPath;
    if (typeof title !== 'string' || title.length < 1 || title.length > 120 || typeof specPath !== 'string' || !SPEC_PATH.test(specPath)) {
      return fail(res, 400, 'VALIDATION_ERROR', 'Corpo inválido');
    }
    const key = req.headers['idempotency-key'];
    const existing = typeof key === 'string' ? state.runs.find((r) => r.id === idempotency.get(key)) : undefined;
    if (existing) return send(res, 200, existing);
    const run = createRun(title, specPath);
    if (typeof key === 'string') idempotency.set(key, run.id);
    send(res, 201, run);
  }

  function listEvents(res: ServerResponse, url: URL, run: Run): void {
    const after = intParam(url.searchParams.get('after'), 0, Number.MAX_SAFE_INTEGER, 0);
    const limit = intParam(url.searchParams.get('limit'), 1, 500, 100);
    if (after === null || limit === null) return fail(res, 400, 'VALIDATION_ERROR', 'Parâmetros inválidos');
    heartbeat(run);
    const events = (state.events.get(run.id) ?? []).filter((e) => e.seq > after).slice(0, limit);
    send(res, 200, { events });
  }

  async function postDecision(req: IncomingMessage, res: ServerResponse, run: Run, stage: string): Promise<void> {
    const body = await readJson(req);
    const reviewer = body?.reviewer;
    const comment = body?.comment;
    const valid =
      (body?.decision === 'APPROVE' || body?.decision === 'REJECT') &&
      typeof reviewer === 'string' && reviewer.length >= 1 && reviewer.length <= 60 &&
      (comment === undefined || (typeof comment === 'string' && comment.length <= 500)) &&
      STAGE_NAMES.includes(stage as StageName);
    if (!valid || !body) return fail(res, 400, 'VALIDATION_ERROR', 'Corpo inválido');
    const result = decide(run, stage as StageName, body);
    if (!result) return fail(res, 409, 'STAGE_NOT_AWAITING_APPROVAL', 'A etapa não está aguardando aprovação');
    send(res, result.status, result.body);
  }

  function workers(): Json {
    const step = Math.floor(now() / 5000) % REPLICA_CYCLE.length;
    const desired = REPLICA_CYCLE[step] as number;
    const current = REPLICA_CYCLE[(step + REPLICA_CYCLE.length - 1) % REPLICA_CYCLE.length] as number;
    const active = state.runs.filter((r) => r.status === 'RUNNING').map((r) => r.id);
    const list = Array.from({ length: current }, (_v, i) => {
      const currentRunId = active[i] ?? null;
      return { id: `worker-${i + 1}`, status: currentRunId ? 'BUSY' : 'IDLE', currentRunId };
    });
    return {
      queue: { name: 'sdd-run-requests', visibleMessages: desired * 4, inFlightMessages: Math.min(current, desired) },
      replicas: { current, desired, min: 0, max: 10 },
      workers: list,
    };
  }
}
