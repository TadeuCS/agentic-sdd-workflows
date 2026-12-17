import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeExecutors, FakeStepExecutor, HttpBusinessRulesAdapter } from '../src/adapters.js';
import type { StepContext, StepExecutor, StepResult } from '../src/ports.js';
import type { AppOptions } from '../src/app.js';
import { call, startApp, stopApp, VALID_RUN, waitFor, type Started } from './helpers.js';

let started: Started | undefined;
afterEach(async () => {
  if (started) await stopApp(started);
  started = undefined;
});

const boot = async (options: AppOptions = {}) => (started = await startApp(options));
const getRun = (id: string) => call(started!.base, 'GET', `/api/v1/runs/${id}`).then((r) => r.json as Record<string, any>); // eslint-disable-line @typescript-eslint/no-explicit-any
const until = (id: string, status: string) => waitFor(() => getRun(id), (r) => r['status'] === status);
const create = async () => (await call(started!.base, 'POST', '/api/v1/runs', VALID_RUN)).json!['id'] as string;
const decide = (id: string, stage: string, decision: string, comment?: string) =>
  call(started!.base, 'POST', `/api/v1/runs/${id}/stages/${stage}/decision`, { decision, reviewer: 'ana', comment });
const statuses = (run: Record<string, any>) => run['stages'].map((s: any) => s.status); // eslint-disable-line @typescript-eslint/no-explicit-any
const rulesPort = { search: async () => [{ docId: 'rule:CS-1', citation: '[a | rule=CS-1 | v1]' }] };

class Capturing implements StepExecutor {
  readonly calls: StepContext[] = [];
  async execute(ctx: StepContext): Promise<StepResult> {
    this.calls.push(ctx);
    return { artifacts: [] };
  }
}

describe('fluxo SDD ponta a ponta', () => {
  it('percorre as 6 etapas, para nos 3 checkpoints e termina SUCCEEDED com pr.md', async () => {
    await boot({ rules: rulesPort });
    const id = await create();

    let run = await until(id, 'AWAITING_APPROVAL');
    expect(run['currentStage']).toBe('SPEC');
    expect(statuses(run)).toEqual(['AWAITING_APPROVAL', 'PENDING', 'PENDING', 'PENDING', 'PENDING', 'PENDING']);

    expect((await decide(id, 'SPEC', 'APPROVE')).status).toBe(200);
    run = await waitFor(() => getRun(id), (r) => r['currentStage'] === 'PLAN' && r['status'] === 'AWAITING_APPROVAL');
    expect(run['businessRules']).toEqual([{ docId: 'rule:CS-1', citation: '[a | rule=CS-1 | v1]' }]);

    await decide(id, 'PLAN', 'APPROVE');
    run = await waitFor(() => getRun(id), (r) => r['currentStage'] === 'REVIEW' && r['status'] === 'AWAITING_APPROVAL');
    expect(statuses(run)).toEqual(['APPROVED', 'APPROVED', 'SUCCEEDED', 'SUCCEEDED', 'AWAITING_APPROVAL', 'PENDING']);

    await decide(id, 'REVIEW', 'APPROVE');
    run = await until(id, 'SUCCEEDED');
    expect(statuses(run).at(-1)).toBe('SUCCEEDED');
    expect(run['stages'][5].artifacts).toContain(`${id}/pr.md`);
    expect(existsSync(join(started!.artifactsDir, id, 'pr.md'))).toBe(true);

    const events = (await call(started!.base, 'GET', `/api/v1/runs/${id}/events`)).json!['events'] as { seq: number }[];
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
  });

  it('REJECT três vezes leva o run a FAILED e repassa o comentário ao executor', async () => {
    const spec = new Capturing();
    await boot({ executors: createFakeExecutors({ SPEC: spec }) });
    const id = await create();
    for (let attempt = 1; attempt <= 3; attempt++) {
      await waitFor(() => getRun(id), (r) => r['status'] === 'AWAITING_APPROVAL' && r['stages'][0].attempt === attempt);
      await decide(id, 'SPEC', 'REJECT', `ajuste ${attempt}`);
    }
    const run = await until(id, 'FAILED');
    expect(run['stages'][0]).toMatchObject({ status: 'REJECTED', attempt: 3 });
    expect(spec.calls.map((c) => c.attempt)).toEqual([1, 2, 3]);
    expect(spec.calls.map((c) => c.feedback)).toEqual([undefined, 'ajuste 1', 'ajuste 2']);
  });

  it('achado SAST HIGH falha a etapa e o run, sem avançar para REVIEW', async () => {
    await boot({ executors: createFakeExecutors({ SAST: new FakeStepExecutor('SAST', { findings: [{ severity: 'LOW' }, { severity: 'HIGH' }] }) }) });
    const id = await create();
    await until(id, 'AWAITING_APPROVAL');
    await decide(id, 'SPEC', 'APPROVE');
    await waitFor(() => getRun(id), (r) => r['status'] === 'AWAITING_APPROVAL' && r['currentStage'] === 'PLAN');
    await decide(id, 'PLAN', 'APPROVE');
    const run = await until(id, 'FAILED');
    expect(statuses(run)).toEqual(['APPROVED', 'APPROVED', 'SUCCEEDED', 'FAILED', 'PENDING', 'PENDING']);
  });

  it('SAST com achados MEDIUM e LOW não falha', async () => {
    await boot({ executors: createFakeExecutors({ SAST: new FakeStepExecutor('SAST', { findings: [{ severity: 'MEDIUM' }] }) }) });
    const id = await create();
    await until(id, 'AWAITING_APPROVAL');
    await decide(id, 'SPEC', 'APPROVE');
    await waitFor(() => getRun(id), (r) => r['status'] === 'AWAITING_APPROVAL' && r['currentStage'] === 'PLAN');
    await decide(id, 'PLAN', 'APPROVE');
    const run = await waitFor(() => getRun(id), (r) => r['currentStage'] === 'REVIEW' && r['status'] === 'AWAITING_APPROVAL');
    expect(run['stages'][3].status).toBe('SUCCEEDED');
  });

  it('Projeto 3 fora do ar gera WARN e o run segue com regras vazias', async () => {
    await boot({ rules: new HttpBusinessRulesAdapter({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 200 }) });
    const id = await create();
    await until(id, 'AWAITING_APPROVAL');
    await decide(id, 'SPEC', 'APPROVE');
    const run = await waitFor(() => getRun(id), (r) => r['currentStage'] === 'PLAN' && r['status'] === 'AWAITING_APPROVAL');
    expect(run['businessRules']).toEqual([]);
    const events = (await call(started!.base, 'GET', `/api/v1/runs/${id}/events`)).json!['events'] as { level: string; stage: string }[];
    expect(events.some((e) => e.level === 'WARN' && e.stage === 'PLAN')).toBe(true);
  });

  it('erro do executor falha a etapa com evento ERROR sanitizado (sem stack nem segredo)', async () => {
    const boom: StepExecutor = {
      execute: async () => {
        throw new Error('falha ' + 'secret=valor-de-teste\n    at Object.<anonymous> (/app/x.js:1:1)');
      },
    };
    await boot({ executors: createFakeExecutors({ SPEC: boom }) });
    const id = await create();
    const run = await until(id, 'FAILED');
    expect(statuses(run)[0]).toBe('FAILED');
    const events = (await call(started!.base, 'GET', `/api/v1/runs/${id}/events`)).json!['events'] as { level: string; message: string }[];
    const err = events.find((e) => e.level === 'ERROR')!;
    expect(err.message).not.toMatch(/valor-de-teste|\bat Object/);
  });

  it('erro não-Error lançado pelo executor também falha a etapa', async () => {
    const boom: StepExecutor = { execute: () => Promise.reject('texto puro') };
    await boot({ executors: createFakeExecutors({ SPEC: boom }) });
    expect((await until(await create(), 'FAILED'))['status']).toBe('FAILED');
  });

  it('respeita MAX_CONCURRENT_RUNS: o segundo run espera na fila', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: StepExecutor = { execute: async () => (await gate, { artifacts: [] }) };
    await boot({ maxConcurrentRuns: 1, executors: createFakeExecutors({ SPEC: slow }) });
    const first = await create();
    const second = await create();
    await waitFor(() => getRun(first), (r) => r['status'] === 'RUNNING');
    expect((await getRun(second))['status']).toBe('QUEUED');
    release();
    expect((await until(second, 'AWAITING_APPROVAL'))['status']).toBe('AWAITING_APPROVAL');
  });
});

describe('decisões', () => {
  it('decisão em etapa que não aguarda aprovação devolve 409', async () => {
    await boot();
    const id = await create();
    await until(id, 'AWAITING_APPROVAL');
    const res = await decide(id, 'PLAN', 'APPROVE');
    expect(res.status).toBe(409);
    expect(res.json!['code']).toBe('STAGE_NOT_AWAITING_APPROVAL');
  });

  it('run inexistente devolve 404 e corpo inválido devolve 400', async () => {
    await boot();
    expect((await decide('00000000-0000-4000-8000-000000000000', 'SPEC', 'APPROVE')).status).toBe(404);
    const id = await create();
    expect((await decide(id, 'SPEC', 'TALVEZ')).json!['code']).toBe('VALIDATION_ERROR');
    expect((await decide(id, 'NOPE', 'APPROVE')).status).toBe(400);
    const long = await call(started!.base, 'POST', `/api/v1/runs/${id}/stages/SPEC/decision`, { decision: 'APPROVE', reviewer: 'x', comment: 'c'.repeat(501) });
    expect(long.status).toBe(400);
  });
});
