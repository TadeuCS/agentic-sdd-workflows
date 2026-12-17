import { randomUUID } from 'node:crypto';
import {
  completeStage, createRun, decideStage, DomainError, failStage, nextStageToRun, startStage,
  type Decision, type Run, type StageName,
} from './domain.js';
import type {
  BusinessRulesPort, PullRequestPublisher, StepExecutors, TaskDelegator,
} from './ports.js';
import type { EventLog, RunStore } from './store.js';

export interface EngineDeps {
  store: RunStore;
  events: EventLog;
  executors: StepExecutors;
  rules: BusinessRulesPort;
  publisher: PullRequestPublisher;
  delegator: TaskDelegator;
  now?: () => string;
}

export class Engine {
  private readonly now: () => string;
  private readonly feedback = new Map<string, string>();

  constructor(private readonly deps: EngineDeps) {
    this.now = deps.now ?? (() => new Date().toISOString());
  }

  createRun(title: string, specPath: string): Run {
    const run = createRun({ id: randomUUID(), title, specPath, now: this.now() });
    this.deps.store.save(run);
    this.deps.events.append(run.id, null, 'INFO', `Run criado para ${specPath}`);
    this.schedule(run.id);
    return run;
  }

  getRun(id: string): Run {
    const run = this.deps.store.get(id);
    if (!run) throw new DomainError('Run não encontrado', 'RUN_NOT_FOUND', 404);
    return run;
  }

  decide(id: string, stage: StageName, input: { decision: Decision; reviewer: string; comment?: string }): Run {
    const run = decideStage(this.getRun(id), stage, input.decision, this.now());
    this.deps.store.save(run);
    const verb = input.decision === 'APPROVE' ? 'aprovada' : 'rejeitada';
    this.deps.events.append(id, stage, 'INFO', `Etapa ${stage} ${verb} por ${input.reviewer}`);
    if (input.decision === 'REJECT' && input.comment) this.feedback.set(id, input.comment);
    if (run.status === 'FAILED') this.deps.events.append(id, stage, 'ERROR', `Etapa ${stage} rejeitada em todas as tentativas`);
    else this.schedule(id);
    return run;
  }

  private schedule(runId: string): void {
    this.deps.delegator.delegate(() => this.advance(runId));
  }

  private save(run: Run): Run {
    this.deps.store.save(run);
    return run;
  }

  private async advance(runId: string): Promise<void> {
    let run = this.getRun(runId);
    for (let name = nextStageToRun(run); name; name = nextStageToRun(run)) {
      run = this.save(startStage(run, name, this.now()));
      const attempt = run.stages.find((s) => s.name === name)!.attempt;
      this.deps.events.append(runId, name, 'INFO', `Etapa ${name} iniciada (tentativa ${attempt})`);
      try {
        if (name === 'PLAN') run = this.save({ ...run, businessRules: await this.fetchRules(run) });
        const result = await this.deps.executors[name].execute({
          runId, stage: name, attempt, title: run.title, specPath: run.specPath, businessRules: run.businessRules,
          feedback: this.feedback.get(runId),
        });
        this.feedback.delete(runId);
        if (name === 'SAST' && result.findings?.some((f) => f.severity === 'HIGH')) {
          this.deps.events.append(runId, name, 'ERROR', 'SAST encontrou achado de severidade HIGH');
          run = this.save(failStage(run, name, this.now()));
          return;
        }
        const artifacts = [...result.artifacts];
        if (name === 'PR') {
          artifacts.push(await this.deps.publisher.publish({
            runId, title: run.title, specPath: run.specPath, summary: `Etapas concluídas: ${run.stages.map((s) => s.name).join(', ')}.`,
          }));
        }
        run = this.save(completeStage(run, name, artifacts, this.now()));
        this.deps.events.append(runId, name, 'INFO', `Etapa ${name} concluída`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.deps.events.append(runId, name, 'ERROR', `Etapa ${name} falhou: ${message}`);
        run = this.save(failStage(run, name, this.now()));
        return;
      }
    }
  }

  private async fetchRules(run: Run) {
    try {
      return await this.deps.rules.search(run.title);
    } catch {
      this.deps.events.append(run.id, 'PLAN', 'WARN', 'Consulta às regras de negócio falhou; seguindo sem regras');
      return [];
    }
  }
}
