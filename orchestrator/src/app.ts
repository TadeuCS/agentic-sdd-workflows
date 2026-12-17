import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  createFakeExecutors, DryRunPullRequestPublisher, FakeScalingStatusProvider, LocalParallelDelegator,
} from './adapters.js';
import { DomainError, STAGE_NAMES } from './domain.js';
import { Engine } from './engine.js';
import type { BusinessRulesPort, ScalingStatusProvider, StepExecutors, TaskDelegator, PullRequestPublisher } from './ports.js';
import { EventLog, IdempotencyMap, RunStore } from './store.js';

const MAX_BODY_BYTES = 16 * 1024;
const RUN_STATUSES = ['QUEUED', 'RUNNING', 'AWAITING_APPROVAL', 'SUCCEEDED', 'FAILED', 'CANCELLED'] as const;

export interface AppOptions {
  executors?: StepExecutors;
  rules?: BusinessRulesPort;
  publisher?: PullRequestPublisher;
  delegator?: TaskDelegator;
  scaling?: ScalingStatusProvider;
  artifactsDir?: string;
  dataDir?: string;
  consoleOrigin?: string;
  maxConcurrentRuns?: number;
  idempotencyTtlMs?: number;
}

export interface App {
  server: Server;
  engine: Engine;
  delegator: TaskDelegator;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const createBody = z.object({
  title: z.string().min(1).max(120),
  specPath: z.string().regex(/^docs\/specs\/[a-z0-9-]+\.md$/),
}).strict();

const decisionBody = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewer: z.string().min(1).max(60),
  comment: z.string().max(500).optional(),
}).strict();

const intParam = (min: number, max: number, fallback: number) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(min).max(max)).optional().transform((v) => v ?? fallback);

const listQuery = z.object({ status: z.enum(RUN_STATUSES).optional(), limit: intParam(1, 100, 20) });
const eventsQuery = z.object({ after: intParam(0, Number.MAX_SAFE_INTEGER, 0), limit: intParam(1, 500, 100) });

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  throw new HttpError(400, 'VALIDATION_ERROR', `${issue.path.join('.') || 'corpo'}: ${issue.message}`);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type deve ser application/json');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Corpo acima de 16 KB');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'VALIDATION_ERROR', 'JSON inválido');
  }
}

export function buildApp(options: AppOptions = {}): App {
  const store = new RunStore();
  const events = new EventLog({ dataDir: options.dataDir });
  const delegator = options.delegator ?? new LocalParallelDelegator(options.maxConcurrentRuns ?? 2);
  const engine = new Engine({
    store,
    events,
    delegator,
    executors: options.executors ?? createFakeExecutors(),
    rules: options.rules ?? { search: async () => [] },
    publisher: options.publisher ?? new DryRunPullRequestPublisher(options.artifactsDir ?? 'artifacts'),
  });
  const scaling = options.scaling ?? new FakeScalingStatusProvider();
  const idempotency = new IdempotencyMap(options.idempotencyTtlMs ?? 24 * 60 * 60 * 1000);

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  async function route(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const method = req.method ?? 'GET';
    const parts = url.pathname.split('/').filter(Boolean);
    const query = Object.fromEntries(url.searchParams);
    const allow = (...methods: string[]) => {
      if (!methods.includes(method)) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Método não permitido');
    };

    if (url.pathname === '/healthz') {
      allow('GET');
      return send(res, 200, { status: 'ok' });
    }
    if (parts[0] !== 'api' || parts[1] !== 'v1') throw new HttpError(404, 'NOT_FOUND', 'Rota não encontrada');
    const [, , resource, id, sub, stage, action] = parts;

    if (resource === 'workers' && parts.length === 3) {
      allow('GET');
      return send(res, 200, scaling.get());
    }
    if (resource !== 'runs') throw new HttpError(404, 'NOT_FOUND', 'Rota não encontrada');

    if (parts.length === 3) {
      allow('GET', 'POST');
      if (method === 'GET') {
        const q = parse(listQuery, query);
        return send(res, 200, { runs: store.list({ status: q.status, limit: q.limit }) });
      }
      const body = parse(createBody, await readJson(req));
      const key = req.headers['idempotency-key'];
      const existing = typeof key === 'string' ? idempotency.get(key) : undefined;
      if (existing) return send(res, 200, engine.getRun(existing));
      const run = engine.createRun(body.title, body.specPath);
      if (typeof key === 'string') idempotency.set(key, run.id);
      return send(res, 201, run);
    }
    if (parts.length === 4) {
      allow('GET');
      return send(res, 200, engine.getRun(id!));
    }
    if (parts.length === 5 && sub === 'events') {
      allow('GET');
      engine.getRun(id!);
      const q = parse(eventsQuery, query);
      return send(res, 200, { events: events.list(id!, q.after, q.limit) });
    }
    if (parts.length === 7 && sub === 'stages' && action === 'decision') {
      allow('POST');
      const name = parse(z.enum(STAGE_NAMES), stage);
      const body = parse(decisionBody, await readJson(req));
      engine.getRun(id!);
      return send(res, 200, engine.decide(id!, name, body));
    }
    throw new HttpError(404, 'NOT_FOUND', 'Rota não encontrada');
  }

  const server = createServer((req, res) => {
    const traceId = randomUUID();
    res.setHeader('x-trace-id', traceId);
    const origin = req.headers.origin;
    if (options.consoleOrigin && origin === options.consoleOrigin) {
      res.setHeader('access-control-allow-origin', options.consoleOrigin);
      res.setHeader('vary', 'Origin');
      res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type,idempotency-key');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return void res.end();
    }
    route(req, res, new URL(req.url ?? '/', 'http://localhost')).catch((error: unknown) => {
      const known = error instanceof HttpError || error instanceof DomainError;
      const status = known ? error.status : 500;
      send(res, status, {
        error: known ? error.message : 'Erro interno',
        code: known ? error.code : 'INTERNAL_ERROR',
        traceId,
      });
    });
  });
  return { server, engine, delegator };
}
