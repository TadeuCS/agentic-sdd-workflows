// Tipos espelhados de contracts/orchestrator-api.yaml (fonte da verdade). Não renomeie campos.
export type RunStatus = 'QUEUED' | 'RUNNING' | 'AWAITING_APPROVAL' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
export type StageName = 'SPEC' | 'PLAN' | 'TDD' | 'SAST' | 'REVIEW' | 'PR';
export type StageStatus = 'PENDING' | 'RUNNING' | 'AWAITING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED';
export type EventLevel = 'INFO' | 'WARN' | 'ERROR';
export type WorkerStatus = 'IDLE' | 'BUSY';

export interface RunSummary {
  id: string;
  title: string;
  specPath: string;
  status: RunStatus;
  currentStage: StageName | null;
  createdAt: string;
  updatedAt: string;
}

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

export interface Run extends RunSummary {
  stages: Stage[];
  businessRules: BusinessRuleRef[];
}

export interface RunEvent {
  seq: number;
  runId: string;
  stage: StageName | null;
  level: EventLevel;
  message: string;
  at: string;
}

export interface StageDecisionRequest {
  decision: 'APPROVE' | 'REJECT';
  reviewer: string;
  comment?: string;
}

export interface WorkersStatus {
  queue: { name: string; visibleMessages: number; inFlightMessages: number };
  replicas: { current: number; desired: number; min: number; max: number };
  workers: { id: string; status: WorkerStatus; currentRunId: string | null }[];
}
