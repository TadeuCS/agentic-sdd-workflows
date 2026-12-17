// Máquina de estados do run SDD (C2). Funções puras e imutáveis; sem I/O.

export const STAGE_NAMES = ['SPEC', 'PLAN', 'TDD', 'SAST', 'REVIEW', 'PR'] as const;
export type StageName = (typeof STAGE_NAMES)[number];
export type RunStatus = 'QUEUED' | 'RUNNING' | 'AWAITING_APPROVAL' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export type StageStatus =
  | 'PENDING' | 'RUNNING' | 'AWAITING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED';
export type Decision = 'APPROVE' | 'REJECT';

export const MAX_ATTEMPTS = 3;
const APPROVAL_STAGES: readonly StageName[] = ['SPEC', 'PLAN', 'REVIEW'];
const AGENTS: Record<StageName, string> = {
  SPEC: 'spec-agent', PLAN: 'plan-agent', TDD: 'tdd-agent', SAST: 'sast-agent', REVIEW: 'review-agent', PR: 'pr-agent',
};

export interface Stage {
  name: StageName;
  status: StageStatus;
  agent: string;
  requiresApproval: boolean;
  attempt: number;
  startedAt: string | null;
  finishedAt: string | null;
  artifacts: string[];
}

export interface BusinessRuleRef {
  docId: string;
  citation: string;
}

export interface RunSummary {
  id: string;
  title: string;
  specPath: string;
  status: RunStatus;
  currentStage: StageName | null;
  createdAt: string;
  updatedAt: string;
}

export interface Run extends RunSummary {
  stages: Stage[];
  businessRules: BusinessRuleRef[];
}

export class DomainError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function createRun(input: { id: string; title: string; specPath: string; now: string }): Run {
  return {
    id: input.id,
    title: input.title,
    specPath: input.specPath,
    status: 'QUEUED',
    currentStage: null,
    createdAt: input.now,
    updatedAt: input.now,
    businessRules: [],
    stages: STAGE_NAMES.map((name) => ({
      name,
      status: 'PENDING',
      agent: AGENTS[name],
      requiresApproval: APPROVAL_STAGES.includes(name),
      attempt: 1,
      startedAt: null,
      finishedAt: null,
      artifacts: [],
    })),
  };
}

const find = (run: Run, name: StageName): Stage => run.stages.find((s) => s.name === name) as Stage;

function patch(run: Run, name: StageName, stagePatch: Partial<Stage>, runPatch: Partial<Run>, now: string): Run {
  return {
    ...run,
    ...runPatch,
    updatedAt: now,
    stages: run.stages.map((s) => (s.name === name ? { ...s, ...stagePatch } : s)),
  };
}

/** Próxima etapa a executar: a primeira PENDING (ou REJECTED com tentativas sobrando); null se o run terminou/aguarda. */
export function nextStageToRun(run: Run): StageName | null {
  if (run.status !== 'QUEUED' && run.status !== 'RUNNING') return null;
  const next = run.stages.find((s) => s.status === 'PENDING' || s.status === 'REJECTED');
  return next?.name ?? null;
}

export function startStage(run: Run, name: StageName, now: string): Run {
  if (nextStageToRun(run) !== name) throw new DomainError(`Etapa ${name} fora de ordem`, 'INVALID_TRANSITION', 409);
  const stage = find(run, name);
  const attempt = stage.status === 'REJECTED' ? stage.attempt + 1 : stage.attempt;
  return patch(run, name, { status: 'RUNNING', attempt, startedAt: now, finishedAt: null }, { status: 'RUNNING', currentStage: name }, now);
}

export function completeStage(run: Run, name: StageName, artifacts: string[], now: string): Run {
  const stage = find(run, name);
  if (stage.status !== 'RUNNING') throw new DomainError(`Etapa ${name} não está em execução`, 'INVALID_TRANSITION', 409);
  const stagePatch = { finishedAt: now, artifacts: [...stage.artifacts, ...artifacts] };
  if (stage.requiresApproval) {
    return patch(run, name, { ...stagePatch, status: 'AWAITING_APPROVAL' }, { status: 'AWAITING_APPROVAL' }, now);
  }
  const last = name === STAGE_NAMES[STAGE_NAMES.length - 1];
  return patch(run, name, { ...stagePatch, status: 'SUCCEEDED' }, { status: last ? 'SUCCEEDED' : 'RUNNING' }, now);
}

export function failStage(run: Run, name: StageName, now: string): Run {
  return patch(run, name, { status: 'FAILED', finishedAt: now }, { status: 'FAILED' }, now);
}

export function decideStage(run: Run, name: StageName, decision: Decision, now: string): Run {
  const stage = find(run, name);
  if (stage.status !== 'AWAITING_APPROVAL') {
    throw new DomainError(`Etapa ${name} não está aguardando aprovação`, 'STAGE_NOT_AWAITING_APPROVAL', 409);
  }
  if (decision === 'APPROVE') return patch(run, name, { status: 'APPROVED' }, { status: 'RUNNING' }, now);
  const exhausted = stage.attempt >= MAX_ATTEMPTS;
  return patch(run, name, { status: 'REJECTED' }, { status: exhausted ? 'FAILED' : 'RUNNING' }, now);
}
