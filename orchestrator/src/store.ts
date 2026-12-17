import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Run, RunStatus, RunSummary, StageName } from './domain.js';

export class RunStore {
  private readonly runs = new Map<string, Run>();

  save(run: Run): void {
    this.runs.set(run.id, run);
  }

  get(id: string): Run | undefined {
    return this.runs.get(id);
  }

  list(filter: { status?: RunStatus; limit?: number }): RunSummary[] {
    return [...this.runs.values()]
      .filter((r) => !filter.status || r.status === filter.status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, filter.limit ?? 20)
      .map(({ id, title, specPath, status, currentStage, createdAt, updatedAt }) => ({
        id, title, specPath, status, currentStage, createdAt, updatedAt,
      }));
  }
}

const SECRET_PATTERNS = [
  /Bearer\s+\S+/gi,
  /\b(token|secret|password|passwd|api[_-]?key|authorization)\s*[=:]\s*\S+/gi,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
];

/** Remove stack traces e segredos e limita a 500 caracteres (contrato RunEvent.message). */
export function sanitizeMessage(message: string): string {
  let text = message.split('\n').filter((l) => !/^\s+at\s/.test(l)).join(' ').trim();
  for (const p of SECRET_PATTERNS) text = text.replace(p, '[REDACTED]');
  return text.slice(0, 500);
}

export type EventLevel = 'INFO' | 'WARN' | 'ERROR';

export interface RunEvent {
  seq: number;
  runId: string;
  stage: StageName | null;
  level: EventLevel;
  message: string;
  at: string;
}

export class EventLog {
  private readonly byRun = new Map<string, RunEvent[]>();
  private readonly now: () => string;
  private readonly file: string | undefined;

  constructor(options: { now?: () => string; dataDir?: string } = {}) {
    this.now = options.now ?? (() => new Date().toISOString());
    if (options.dataDir) {
      mkdirSync(options.dataDir, { recursive: true });
      this.file = join(options.dataDir, 'events.jsonl');
    }
  }

  append(runId: string, stage: StageName | null, level: EventLevel, message: string): RunEvent {
    const events = this.byRun.get(runId) ?? [];
    this.byRun.set(runId, events);
    const event: RunEvent = { seq: events.length + 1, runId, stage, level, message: sanitizeMessage(message), at: this.now() };
    events.push(event);
    if (this.file) appendFileSync(this.file, `${JSON.stringify(event)}\n`);
    return event;
  }

  list(runId: string, after: number, limit: number): RunEvent[] {
    return (this.byRun.get(runId) ?? []).filter((e) => e.seq > after).slice(0, limit);
  }
}

/** Mapa Idempotency-Key -> runId com TTL. */
export class IdempotencyMap {
  private readonly entries = new Map<string, { runId: string; expiresAt: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly clock: () => number = Date.now,
  ) {}

  get(key: string): string | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.clock() > entry.expiresAt) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.runId;
  }

  set(key: string, runId: string): void {
    this.entries.set(key, { runId, expiresAt: this.clock() + this.ttlMs });
  }
}
