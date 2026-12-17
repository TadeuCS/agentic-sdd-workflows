import type { BusinessRuleRef, StageName } from './domain.js';

export interface StepContext {
  runId: string;
  stage: StageName;
  attempt: number;
  title: string;
  specPath: string;
  /** Comentário da rejeição anterior, quando a etapa reexecuta. */
  feedback?: string;
  businessRules: BusinessRuleRef[];
}

export interface Finding {
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface StepResult {
  artifacts: string[];
  findings?: Finding[];
}

/** Executor de uma etapa. Implementações reais (ex.: Claude Code via CLI) ficam atrás desta interface. */
export interface StepExecutor {
  execute(ctx: StepContext): Promise<StepResult>;
}

export type StepExecutors = Record<StageName, StepExecutor>;

export interface BusinessRulesPort {
  search(query: string): Promise<BusinessRuleRef[]>;
}

export interface PullRequestInput {
  runId: string;
  title: string;
  specPath: string;
  summary: string;
}

export interface PullRequestPublisher {
  /** Devolve o caminho do artefato, relativo ao diretório de artefatos. */
  publish(input: PullRequestInput): Promise<string>;
}

/** Delega trabalho assíncrono. Multica entra aqui (ADR 0006); hoje só há LocalParallelDelegator. */
export interface TaskDelegator {
  delegate(task: () => Promise<void>): void;
  onIdle(): Promise<void>;
}

export interface WorkersStatus {
  queue: { name: string; visibleMessages: number; inFlightMessages: number };
  replicas: { current: number; desired: number; min: number; max: number };
  workers: { id: string; status: 'IDLE' | 'BUSY'; currentRunId: string | null }[];
}

export interface ScalingStatusProvider {
  get(): WorkersStatus;
}
