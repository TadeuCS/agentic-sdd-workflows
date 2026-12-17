import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createFakeExecutors, DryRunPullRequestPublisher, FakeScalingStatusProvider, FakeStepExecutor, HttpBusinessRulesAdapter,
  LocalParallelDelegator,
} from '../src/adapters.js';
import type { StepContext } from '../src/ports.js';

const ctx: StepContext = { runId: 'r', stage: 'SPEC', attempt: 1, title: 't', specPath: 'docs/specs/a.md', businessRules: [] };
const RUN_ID = '22222222-2222-4222-8222-222222222222';

describe('FakeStepExecutor', () => {
  it('devolve artefato determinístico por etapa e tentativa', async () => {
    const r = await new FakeStepExecutor('SPEC').execute({ ...ctx, attempt: 2 });
    expect(r.artifacts).toEqual(['spec.attempt-2.md']);
  });

  it('devolve os achados configurados (SAST)', async () => {
    const r = await new FakeStepExecutor('SAST', { findings: [{ severity: 'HIGH' }] }).execute({ ...ctx, stage: 'SAST' });
    expect(r.findings).toEqual([{ severity: 'HIGH' }]);
  });

  it('lança o erro configurado', async () => {
    await expect(new FakeStepExecutor('TDD', { error: new Error('boom') }).execute(ctx)).rejects.toThrow('boom');
  });

  it('createFakeExecutors cobre as 6 etapas e aceita override', () => {
    const custom = new FakeStepExecutor('PLAN');
    const all = createFakeExecutors({ PLAN: custom });
    expect(Object.keys(all)).toEqual(['SPEC', 'PLAN', 'TDD', 'SAST', 'REVIEW', 'PR']);
    expect(all.PLAN).toBe(custom);
  });
});

describe('HttpBusinessRulesAdapter', () => {
  let server: Server | undefined;
  let afterRedirect: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await afterRedirect?.();
    afterRedirect = undefined;
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  });

  const serve = async (handler: Parameters<typeof createServer>[1]) => {
    server = createServer(handler);
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };

  it('mapeia resultados do Projeto 3 para { docId, citation }', async () => {
    let url = '';
    const base = await serve((req, res) => {
      url = req.url ?? '';
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ query: 'q', results: [{ doc_id: 'rule:CS-1', citation: { text: '[a | rule=CS-1 | v1]' } }] }));
    });
    const rules = await new HttpBusinessRulesAdapter({ baseUrl: base }).search('multa contratual');
    expect(rules).toEqual([{ docId: 'rule:CS-1', citation: '[a | rule=CS-1 | v1]' }]);
    expect(url).toBe('/search?q=multa+contratual&top_k=5');
  });

  it('falha em status não 2xx', async () => {
    const base = await serve((_req, res) => {
      res.statusCode = 500;
      res.end('{}');
    });
    await expect(new HttpBusinessRulesAdapter({ baseUrl: base }).search('x')).rejects.toThrow(/500/);
  });

  it('rejeita redirecionamento em vez de segui-lo', async () => {
    const target = createServer((_req, res) => res.end('{"results":[]}'));
    await new Promise<void>((r) => target.listen(0, '127.0.0.1', r));
    const targetUrl = `http://127.0.0.1:${(target.address() as AddressInfo).port}/interno`;
    const base = await serve((_req, res) => {
      res.statusCode = 302;
      res.setHeader('location', targetUrl);
      res.end();
    });
    afterRedirect = () => new Promise<void>((r) => target.close(() => r()));
    await expect(new HttpBusinessRulesAdapter({ baseUrl: base }).search('x')).rejects.toThrow();
  });

  it('rejeita resposta acima do limite de tamanho', async () => {
    const base = await serve((_req, res) => res.end(JSON.stringify({ results: [], pad: 'x'.repeat(500) })));
    await expect(new HttpBusinessRulesAdapter({ baseUrl: base, maxResponseBytes: 100 }).search('x')).rejects.toThrow(/limite/);
  });

  it('falha em corpo fora do formato esperado', async () => {
    const base = await serve((_req, res) => res.end('{"nope":true}'));
    await expect(new HttpBusinessRulesAdapter({ baseUrl: base }).search('x')).rejects.toThrow();
  });

  it('falha por timeout', async () => {
    const base = await serve(() => undefined);
    await expect(new HttpBusinessRulesAdapter({ baseUrl: base, timeoutMs: 50 }).search('x')).rejects.toThrow();
  });
});

describe('DryRunPullRequestPublisher', () => {
  const input = { runId: RUN_ID, title: 'Meu PR', specPath: 'docs/specs/a.md', summary: 'resumo' };

  it('escreve artifacts/<runId>/pr.md e devolve o caminho relativo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pr-'));
    const rel = await new DryRunPullRequestPublisher(dir).publish(input);
    expect(rel).toBe(`${RUN_ID}/pr.md`);
    const text = readFileSync(join(dir, rel), 'utf8');
    expect(text).toContain('# Meu PR');
    expect(text).toContain('dry-run');
  });

  it('bloqueia path traversal no runId', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pr-'));
    await expect(new DryRunPullRequestPublisher(dir).publish({ ...input, runId: '../../etc' })).rejects.toThrow(/runId/);
  });
});

describe('LocalParallelDelegator', () => {
  it('respeita o limite de concorrência e termina todas as tarefas', async () => {
    const d = new LocalParallelDelegator(2);
    let running = 0;
    let peak = 0;
    let done = 0;
    for (let i = 0; i < 5; i++) {
      d.delegate(async () => {
        running++;
        peak = Math.max(peak, running);
        await new Promise((r) => setTimeout(r, 10));
        running--;
        done++;
      });
    }
    await d.onIdle();
    expect(peak).toBe(2);
    expect(done).toBe(5);
  });

  it('não propaga falha de uma tarefa e segue com as demais', async () => {
    const d = new LocalParallelDelegator(1);
    let ok = false;
    d.delegate(async () => {
      throw new Error('x');
    });
    d.delegate(async () => {
      ok = true;
    });
    await d.onIdle();
    expect(ok).toBe(true);
  });

  it('onIdle resolve de imediato quando ocioso', async () => {
    await expect(new LocalParallelDelegator(1).onIdle()).resolves.toBeUndefined();
  });
});

describe('FakeScalingStatusProvider', () => {
  it('devolve réplicas com min = 0 e lista de workers', () => {
    const s = new FakeScalingStatusProvider().get();
    expect(s.replicas.min).toBe(0);
    expect(s.queue.name).toBe('sdd-run-requests');
    expect(Array.isArray(s.workers)).toBe(true);
  });
});
