import type { Run, RunEvent, StageName, StageStatus } from '../src/api/types.ts';

export const STAGE_NAMES: StageName[] = ['SPEC', 'PLAN', 'TDD', 'SAST', 'REVIEW', 'PR'];
export const APPROVAL_STAGES: StageName[] = ['SPEC', 'PLAN', 'REVIEW'];
const AGENTS: Record<StageName, string> = {
  SPEC: 'spec-writer',
  PLAN: 'planner',
  TDD: 'tdd-implementer',
  SAST: 'semgrep-scanner',
  REVIEW: 'reviewer',
  PR: 'dry-run-publisher',
};

export type MockState = { runs: Run[]; events: Map<string, RunEvent[]> };

function makeRun(id: string, title: string, statuses: StageStatus[], minutesAgo: number, now: number): Run {
  const at = (m: number) => new Date(now - m * 60_000).toISOString();
  const stages = STAGE_NAMES.map((name, i) => {
    const status = statuses[i] ?? 'PENDING';
    const started = status !== 'PENDING';
    const finished = ['APPROVED', 'SUCCEEDED', 'FAILED', 'REJECTED'].includes(status);
    return {
      name,
      status,
      agent: AGENTS[name],
      requiresApproval: APPROVAL_STAGES.includes(name),
      attempt: 1,
      startedAt: started ? at(minutesAgo - i) : null,
      finishedAt: finished ? at(minutesAgo - i - 0.5) : null,
      artifacts: finished && name !== 'PR' ? [`artifacts/${id}/${name.toLowerCase()}.md`] : [],
    };
  });
  const active = stages.find((s) => ['RUNNING', 'AWAITING_APPROVAL', 'FAILED'].includes(s.status));
  const status = stages.some((s) => s.status === 'FAILED')
    ? 'FAILED'
    : (active?.status === 'AWAITING_APPROVAL' ? 'AWAITING_APPROVAL' : active ? 'RUNNING' : 'SUCCEEDED');
  return {
    id,
    title,
    specPath: `docs/specs/${title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
    status,
    currentStage: active?.name ?? null,
    createdAt: at(minutesAgo),
    updatedAt: at(1),
    stages,
    businessRules: statuses.length > 1 ? [
      { docId: 'regra-credito-001', citation: 'Regra de limite de crédito, seção 2.1' },
      { docId: 'regra-prazo-014', citation: 'Prazo máximo de aprovação, seção 4' },
    ] : [],
  };
}

export function seed(now: number): MockState {
  const runs = [
    makeRun('0b7e4c2a-6d1f-4a3e-9c58-1f2a3b4c5d01', 'Limite de crédito', ['APPROVED', 'AWAITING_APPROVAL'], 30, now),
    makeRun('1c8f5d3b-7e20-4b4f-8d69-2a3b4c5d6e02', 'Exportação de relatórios', ['APPROVED', 'APPROVED', 'RUNNING'], 90, now),
    makeRun('2d906e4c-8f31-4c50-ae7a-3b4c5d6e7f03', 'Webhook de pagamento', ['APPROVED', 'APPROVED', 'SUCCEEDED', 'FAILED'], 180, now),
    makeRun('3ea17f5d-9042-4d61-bf8b-4c5d6e7f8a04', 'Notificações por e-mail', ['APPROVED', 'APPROVED', 'SUCCEEDED', 'SUCCEEDED', 'APPROVED', 'SUCCEEDED'], 600, now),
  ];
  const events = new Map<string, RunEvent[]>();
  for (const run of runs) {
    const list: RunEvent[] = [];
    for (const stage of run.stages.filter((s) => s.startedAt)) {
      list.push({ seq: list.length + 1, runId: run.id, stage: stage.name, level: 'INFO', message: `Etapa ${stage.name} iniciada por ${stage.agent}`, at: stage.startedAt as string });
    }
    if (run.status === 'FAILED') {
      list.push({ seq: list.length + 1, runId: run.id, stage: 'SAST', level: 'ERROR', message: 'Achado de severidade HIGH: segredo embutido no código', at: run.updatedAt });
    } else if (run.status === 'AWAITING_APPROVAL') {
      list.push({ seq: list.length + 1, runId: run.id, stage: run.currentStage, level: 'WARN', message: 'Aguardando decisão humana', at: run.updatedAt });
    }
    events.set(run.id, list);
  }
  return { runs, events };
}
