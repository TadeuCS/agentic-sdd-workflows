import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { z } from 'zod';
import { STAGE_NAMES, type BusinessRuleRef, type StageName } from './domain.js';
import type {
  BusinessRulesPort, Finding, PullRequestInput, PullRequestPublisher, ScalingStatusProvider, StepContext, StepExecutor,
  StepExecutors, StepResult, TaskDelegator, WorkersStatus,
} from './ports.js';

export class FakeStepExecutor implements StepExecutor {
  constructor(
    private readonly stage: StageName,
    private readonly options: { findings?: Finding[]; error?: Error } = {},
  ) {}

  async execute(ctx: StepContext): Promise<StepResult> {
    if (this.options.error) throw this.options.error;
    const result: StepResult = { artifacts: [`${this.stage.toLowerCase()}.attempt-${ctx.attempt}.md`] };
    if (this.options.findings) result.findings = this.options.findings;
    return result;
  }
}

export function createFakeExecutors(overrides: Partial<StepExecutors> = {}): StepExecutors {
  return Object.fromEntries(STAGE_NAMES.map((s) => [s, overrides[s] ?? new FakeStepExecutor(s)])) as StepExecutors;
}

const searchResponse = z.object({
  results: z.array(z.object({ doc_id: z.string(), citation: z.object({ text: z.string() }) })),
});

/** Consulta a API do Projeto 3 (contracts/project-brain-api.snapshot.yaml). */
export class HttpBusinessRulesAdapter implements BusinessRulesPort {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  private readonly maxResponseBytes: number;

  constructor(options: { baseUrl: string; timeoutMs?: number; maxResponseBytes?: number }) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.maxResponseBytes = options.maxResponseBytes ?? 1024 * 1024;
  }

  async search(query: string): Promise<BusinessRuleRef[]> {
    const url = `${this.baseUrl}/search?${new URLSearchParams({ q: query, top_k: '5' })}`;
    // redirect: 'error' impede que um 3xx leve a requisição a outro host (SSRF).
    const res = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs), redirect: 'error' });
    if (!res.ok) throw new Error(`Projeto 3 respondeu ${res.status}`);
    const body = searchResponse.parse(JSON.parse(await this.readLimited(res)));
    return body.results.map((r) => ({ docId: r.doc_id, citation: r.citation.text }));
  }

  private async readLimited(res: Response): Promise<string> {
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of res.body ?? []) {
      total += chunk.byteLength;
      if (total > this.maxResponseBytes) throw new Error('Resposta do Projeto 3 acima do limite');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
}

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dry-run: só escreve `<dir>/<runId>/pr.md`. Nunca chama git nem rede. */
export class DryRunPullRequestPublisher implements PullRequestPublisher {
  private readonly root: string;

  constructor(dir: string) {
    this.root = resolve(dir);
  }

  async publish(input: PullRequestInput): Promise<string> {
    if (!RUN_ID.test(input.runId)) throw new Error('runId inválido');
    const target = resolve(this.root, input.runId, 'pr.md');
    if (!target.startsWith(this.root + sep)) throw new Error('runId inválido');
    await mkdir(join(this.root, input.runId), { recursive: true });
    const body = `# ${input.title}\n\n> PR em modo dry-run: nada foi enviado ao remoto.\n\n- Spec: \`${input.specPath}\`\n- Run: \`${input.runId}\`\n\n${input.summary}\n`;
    await writeFile(target, body, 'utf8');
    return `${input.runId}/pr.md`;
  }
}

export class LocalParallelDelegator implements TaskDelegator {
  private readonly queue: (() => Promise<void>)[] = [];
  private active = 0;
  private waiters: (() => void)[] = [];

  constructor(private readonly maxConcurrent: number) {}

  delegate(task: () => Promise<void>): void {
    this.queue.push(task);
    this.pump();
  }

  onIdle(): Promise<void> {
    if (this.active === 0 && this.queue.length === 0) return Promise.resolve();
    return new Promise((r) => this.waiters.push(r));
  }

  private pump(): void {
    while (this.active < this.maxConcurrent && this.queue.length > 0) {
      const task = this.queue.shift() as () => Promise<void>;
      this.active++;
      task()
        .catch(() => undefined) // o motor já registra a falha; o delegator não derruba o processo
        .finally(() => {
          this.active--;
          this.pump();
          if (this.active === 0 && this.queue.length === 0) this.waiters.splice(0).forEach((w) => w());
        });
    }
  }
}

export class FakeScalingStatusProvider implements ScalingStatusProvider {
  constructor(private readonly status: WorkersStatus = {
    queue: { name: 'sdd-run-requests', visibleMessages: 0, inFlightMessages: 0 },
    replicas: { current: 0, desired: 0, min: 0, max: 10 },
    workers: [],
  }) {}

  get(): WorkersStatus {
    return this.status;
  }
}
