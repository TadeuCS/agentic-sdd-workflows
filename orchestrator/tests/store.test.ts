import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRun } from '../src/domain.js';
import { EventLog, IdempotencyMap, RunStore, sanitizeMessage } from '../src/store.js';

const mk = (id: string, now: string) => createRun({ id, title: id, specPath: 'docs/specs/a.md', now });

describe('RunStore', () => {
  it('salva, busca e lista mais recentes primeiro com filtro e limite', () => {
    const store = new RunStore();
    store.save(mk('a', '2026-01-01T00:00:01Z'));
    store.save(mk('b', '2026-01-01T00:00:02Z'));
    store.save({ ...mk('c', '2026-01-01T00:00:03Z'), status: 'FAILED' });
    expect(store.get('a')?.id).toBe('a');
    expect(store.get('zzz')).toBeUndefined();
    expect(store.list({}).map((r) => r.id)).toEqual(['c', 'b', 'a']);
    expect(store.list({ status: 'QUEUED' }).map((r) => r.id)).toEqual(['b', 'a']);
    expect(store.list({ limit: 1 }).map((r) => r.id)).toEqual(['c']);
  });

  it('list devolve apenas RunSummary (sem stages)', () => {
    const store = new RunStore();
    store.save(mk('a', '2026-01-01T00:00:01Z'));
    expect(Object.keys(store.list({})[0]!).sort()).toEqual(
      ['createdAt', 'currentStage', 'id', 'specPath', 'status', 'title', 'updatedAt'],
    );
  });
});

describe('sanitizeMessage', () => {
  it('remove stack, redige segredos e limita a 500 caracteres', () => {
    expect(sanitizeMessage('falhou\n    at foo (/app/x.js:1:1)\n    at bar')).toBe('falhou');
    expect(sanitizeMessage('Authorization: Bearer abc.def token=xyz123')).not.toMatch(/abc\.def|xyz123/);
    expect(sanitizeMessage('key ghp_' + 'a'.repeat(30))).toContain('[REDACTED]');
    expect(sanitizeMessage('AKIA' + 'ABCDEFGHIJKLMNOP')).toBe('[REDACTED]');
    expect(sanitizeMessage('x'.repeat(900))).toHaveLength(500);
  });
});

describe('EventLog', () => {
  const clock = () => '2026-01-01T00:00:00.000Z';

  it('numera seq por run a partir de 1 e filtra por after/limit', () => {
    const log = new EventLog({ now: clock });
    log.append('r1', null, 'INFO', 'um');
    log.append('r1', 'SPEC', 'WARN', 'dois');
    log.append('r2', null, 'INFO', 'outro');
    log.append('r1', 'SPEC', 'ERROR', 'três');
    expect(log.list('r1', 0, 100).map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(log.list('r2', 0, 100).map((e) => e.seq)).toEqual([1]);
    expect(log.list('r1', 1, 1).map((e) => e.message)).toEqual(['dois']);
    expect(log.list('r1', 3, 100)).toEqual([]);
    expect(log.list('nada', 0, 10)).toEqual([]);
  });

  it('sanitiza a mensagem ao anexar', () => {
    const log = new EventLog({ now: clock });
    expect(log.append('r', null, 'ERROR', 'password=hunter2').message).not.toContain('hunter2');
  });

  it('grava JSONL em DATA_DIR quando configurado', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ev-'));
    const log = new EventLog({ now: clock, dataDir: dir });
    log.append('r1', 'SPEC', 'INFO', 'ola');
    const lines = readFileSync(join(dir, 'events.jsonl'), 'utf8').trim().split('\n');
    expect(JSON.parse(lines[0]!)).toMatchObject({ seq: 1, runId: 'r1', stage: 'SPEC', level: 'INFO', message: 'ola' });
  });
});

describe('IdempotencyMap', () => {
  it('lembra a chave até o TTL expirar', () => {
    let t = 0;
    const m = new IdempotencyMap(1000, () => t);
    m.set('k', 'run-1');
    expect(m.get('k')).toBe('run-1');
    t = 999;
    expect(m.get('k')).toBe('run-1');
    t = 1001;
    expect(m.get('k')).toBeUndefined();
    expect(m.get('outra')).toBeUndefined();
  });
});
