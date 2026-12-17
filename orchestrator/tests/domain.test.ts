import { describe, expect, it } from 'vitest';
import {
  completeStage, createRun, decideStage, DomainError, failStage, MAX_ATTEMPTS, nextStageToRun, startStage, STAGE_NAMES,
  type Run,
} from '../src/domain.js';

const T0 = '2026-01-01T00:00:00.000Z';
const T1 = '2026-01-01T00:01:00.000Z';
const fresh = (): Run => createRun({ id: '11111111-1111-4111-8111-111111111111', title: 't', specPath: 'docs/specs/a.md', now: T0 });
const stage = (run: Run, name: string) => run.stages.find((s) => s.name === name)!;

function reachAwaiting(name: 'SPEC' | 'PLAN' | 'REVIEW' = 'SPEC'): Run {
  let run = fresh();
  for (const n of STAGE_NAMES) {
    run = completeStage(startStage(run, n, T1), n, [], T1);
    if (n === name) return run;
    if (run.status === 'AWAITING_APPROVAL') run = decideStage(run, n, 'APPROVE', T1);
  }
  return run;
}

describe('máquina de estados do run', () => {
  it('createRun cria 6 etapas em ordem, todas PENDING, com aprovação em SPEC, PLAN e REVIEW', () => {
    const run = fresh();
    expect(run.status).toBe('QUEUED');
    expect(run.currentStage).toBeNull();
    expect(run.stages.map((s) => s.name)).toEqual(['SPEC', 'PLAN', 'TDD', 'SAST', 'REVIEW', 'PR']);
    expect(run.stages.every((s) => s.status === 'PENDING' && s.attempt === 1 && s.artifacts.length === 0)).toBe(true);
    expect(run.stages.filter((s) => s.requiresApproval).map((s) => s.name)).toEqual(['SPEC', 'PLAN', 'REVIEW']);
    expect(run.businessRules).toEqual([]);
  });

  it('startStage marca etapa e run como RUNNING e define currentStage', () => {
    const run = startStage(fresh(), 'SPEC', T1);
    expect(stage(run, 'SPEC')).toMatchObject({ status: 'RUNNING', startedAt: T1 });
    expect(run).toMatchObject({ status: 'RUNNING', currentStage: 'SPEC', updatedAt: T1 });
  });

  it('startStage não altera o run original (imutabilidade)', () => {
    const run = fresh();
    startStage(run, 'SPEC', T1);
    expect(stage(run, 'SPEC').status).toBe('PENDING');
  });

  it('startStage rejeita etapa fora de ordem', () => {
    expect(() => startStage(fresh(), 'PLAN', T1)).toThrowError(DomainError);
  });

  it('completeStage em etapa com aprovação deixa etapa e run em AWAITING_APPROVAL', () => {
    const run = reachAwaiting('SPEC');
    expect(stage(run, 'SPEC')).toMatchObject({ status: 'AWAITING_APPROVAL', finishedAt: T1 });
    expect(run.status).toBe('AWAITING_APPROVAL');
  });

  it('completeStage em etapa sem aprovação conclui como SUCCEEDED e mantém o run RUNNING', () => {
    let run = reachAwaiting('PLAN');
    run = decideStage(run, 'PLAN', 'APPROVE', T1);
    run = completeStage(startStage(run, 'TDD', T1), 'TDD', ['tests.md'], T1);
    expect(stage(run, 'TDD')).toMatchObject({ status: 'SUCCEEDED', artifacts: ['tests.md'] });
    expect(run.status).toBe('RUNNING');
  });

  it('completar a última etapa (PR) marca o run como SUCCEEDED', () => {
    let run = fresh();
    for (const n of STAGE_NAMES) {
      run = completeStage(startStage(run, n, T1), n, [], T1);
      if (run.status === 'AWAITING_APPROVAL') run = decideStage(run, n, 'APPROVE', T1);
    }
    expect(run.status).toBe('SUCCEEDED');
    expect(nextStageToRun(run)).toBeNull();
  });

  it('APPROVE marca a etapa como APPROVED e libera a próxima', () => {
    const run = decideStage(reachAwaiting('SPEC'), 'SPEC', 'APPROVE', T1);
    expect(stage(run, 'SPEC').status).toBe('APPROVED');
    expect(run.status).toBe('RUNNING');
    expect(nextStageToRun(run)).toBe('PLAN');
  });

  it('REJECT marca REJECTED e a mesma etapa reexecuta com attempt+1', () => {
    let run = decideStage(reachAwaiting('SPEC'), 'SPEC', 'REJECT', T1);
    expect(stage(run, 'SPEC').status).toBe('REJECTED');
    expect(nextStageToRun(run)).toBe('SPEC');
    run = startStage(run, 'SPEC', T1);
    expect(stage(run, 'SPEC')).toMatchObject({ status: 'RUNNING', attempt: 2 });
  });

  it('após 3 tentativas rejeitadas o run vira FAILED', () => {
    let run = reachAwaiting('SPEC');
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      run = decideStage(run, 'SPEC', 'REJECT', T1);
      run = completeStage(startStage(run, 'SPEC', T1), 'SPEC', [], T1);
    }
    run = decideStage(run, 'SPEC', 'REJECT', T1);
    expect(run.status).toBe('FAILED');
    expect(stage(run, 'SPEC')).toMatchObject({ status: 'REJECTED', attempt: 3 });
    expect(nextStageToRun(run)).toBeNull();
  });

  it('decisão em etapa que não está AWAITING_APPROVAL lança 409 STAGE_NOT_AWAITING_APPROVAL', () => {
    const running = startStage(fresh(), 'SPEC', T1);
    expect(() => decideStage(running, 'SPEC', 'APPROVE', T1)).toThrowError(
      expect.objectContaining({ code: 'STAGE_NOT_AWAITING_APPROVAL', status: 409 }),
    );
    expect(() => decideStage(fresh(), 'PLAN', 'REJECT', T1)).toThrowError(DomainError);
  });

  it('failStage marca etapa e run como FAILED', () => {
    const run = failStage(startStage(fresh(), 'SPEC', T1), 'SPEC', T1);
    expect(stage(run, 'SPEC')).toMatchObject({ status: 'FAILED', finishedAt: T1 });
    expect(run.status).toBe('FAILED');
    expect(nextStageToRun(run)).toBeNull();
  });

  it('nextStageToRun devolve SPEC em um run novo', () => {
    expect(nextStageToRun(fresh())).toBe('SPEC');
  });
});
