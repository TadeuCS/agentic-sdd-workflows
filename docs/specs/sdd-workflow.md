# Fase 5a — Projeto 4 `agentic-sdd-workflows` (spec compartilhada)

Repo base (a criar na 5a-0, só local): /home/tadeu-sousa/Projects/portfolio-repos/agentic-sdd-workflows (main).
Roadmap: /home/tadeu-sousa/Projects/portfolio/01-roadmap-portfolio-github.md (seção Projeto 4) e /home/tadeu-sousa/Projects/portfolio/04-estrategia-modelos-e-custos.md (seção `/design`, Projeto 4). Leia as duas antes.
Convenções a reaproveitar (somente leitura):
- MCP em TypeScript: /home/tadeu-sousa/Projects/portfolio-repos/ai-harness-enterprise-kit/mcp-adr-governance (`@modelcontextprotocol/sdk`, `zod`, `vitest`, `tsc`).
- API consultada pelo MCP: /home/tadeu-sousa/Projects/portfolio-repos/_worktrees/brain-integration/rag_graph_engine/openapi.yaml (Projeto 3, branch `integration/phase-3`, stdlib `http.server`, porta 8000).
- Compose, CI dual, `deploy/` K8s, ADRs, `scripts/smoke.sh` + `scripts/test/`: /home/tadeu-sousa/Projects/portfolio-repos/_worktrees/router-integration (Projeto 2, `integration/phase-4`).
- Estado geral e regras: /home/tadeu-sousa/Projects/portfolio/CHECKPOINT.md.

## Objetivo
Provar orquestração agêntica ponta a ponta: um run SDD percorre `SPEC → PLAN → TDD → SAST → REVIEW → PR` com checkpoints humanos, agentes consultam as regras de negócio do Projeto 3 por um MCP server próprio antes de codar, um console React mostra o grafo de execução e as aprovações, e a infra demonstra GitOps (GitLab CI → ArgoCD → Rancher), AWS (GitHub Actions → Lambda no LocalStack) e scale-to-zero (KEDA sobre SQS + Knative).

## Escopo
- `orchestrator/`: motor do fluxo SDD (máquina de estados, executores de etapa plugáveis, store em memória + log de eventos JSONL), API HTTP do contrato abaixo.
- `mcp-project-brain/`: MCP server (stdio) com 2 tools que consultam a API do Projeto 3.
- `console/`: SPA React + TypeScript (Vite) que consome só o contrato do orquestrador.
- `lambda/github-webhook/` + `worker/`: caminho de eventos GitHub → Lambda → SQS → worker → `POST /api/v1/runs`.
- Infra: `docker-compose.yml`, Dockerfiles, `.gitlab-ci.yml`, `.github/workflows/ci-cd.yml`, `deploy/` (Deployment, Service, KEDA `ScaledObject` + `TriggerAuthentication`, Knative `Service`, ArgoCD `Application`), `localstack/init/`, `scripts/`, ADRs, README raiz, `.devcontainer/`, `sonar-project.properties`, `.gitguardian.yaml`.

## Fora de escopo
- Chamar LLM real ou agentes reais (Claude Code/Codex) dentro dos testes: executores reais ficam atrás de interface, com implementação fake determinística. Executor real (`ClaudeCodeStepExecutor` via CLI) só como esqueleto documentado, desligado por padrão.
- Abrir PR de verdade, `git push`, publicar imagem, deploy real em AWS/Rancher/cluster. A etapa PR gera `pr.md` em disco (dry-run).
- Subir cluster Kubernetes, KEDA ou Knative: manifests validados só com kubeconform.
- Integração real com Multica (ver Decisões, D3).
- Autenticação de usuários no console (backlog; documentar).

## Restrições de ambiente (valem para TODAS as sub-fases)
- Host com ~800 MB de RAM livre e swap cheia. Antes de cada comando Docker, rode `free -h`; se `disponível` < 1,2 GB, não rode o passo pesado (build de imagem, semgrep, n8n, playwright) e registre "não verificado por memória".
- Proibido `docker compose up`/`start`/`run`. Compose só com `docker compose ... config -q`.
- Maven/Node/Python SOMENTE via Docker one-shot `--rm -m 1500m`, um container por vez. Nada de `npm`/`node`/`python` no host.
- Nenhum push, nenhuma publicação (GitHub, registry, npm), nenhum segredo real. Valores de exemplo só em `.env.example`, marcados como dev.
- Nunca edite o checkout principal: `cd` no worktree e confirme `git branch --show-current` antes de qualquer edição.
- Código, nomes, commits e branches en-US; docs pt-BR; `describe`/`it` em pt-BR, nomes de função en-US (BDD).
- TDD: teste primeiro, mostre RED (saída do teste falhando), depois GREEN. Commits pequenos (Conventional Commits). Cada commit termina com:
  Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01GBs84iGjUCMzbYWousMDoV
- Cobertura ≥ 90% (linhas e branches) do código novo, número mostrado no relatório.
- Lição das Fases 3 e 4: o CONTRATO é a fonte da verdade. Use os nomes de campo e valores EXATAMENTE como abaixo; os arquivos de contrato já estarão em `contracts/` (5a-0) e não podem ser editados pelas sub-fases (mudança de contrato = parar e reportar).
- Relatório final curto em pt-BR: o que mudou, SHAs, evidências RED/GREEN, cobertura, ferramentas rodadas e resultado, decisões, riscos, o que NÃO verificou.

### Comandos Docker one-shot (padrão)
```bash
SP=/tmp/claude-1000/s/329059918684/scratchpad
# Node 22 (npm cache no scratchpad; node_modules fica no worktree e é gitignored)
docker run --rm -m 1500m -u "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/npm \
  -v $SP/npm:/npm -v <worktree>/<pasta>:/w -w /w node:22-alpine \
  sh -c "npm ci && npm run lint && npm run typecheck && npm run test:coverage"
# compose (host, sem subir nada)
docker compose -f <worktree>/docker-compose.yml --env-file <worktree>/.env.example config -q
# kubeconform (confirme a tag e as flags com -h antes; schemas de CRD do catálogo datree)
docker run --rm -m 512m -v <worktree>/deploy:/deploy:ro ghcr.io/yannh/kubeconform:<tag> \
  -strict -summary -kubernetes-version 1.30.0 -schema-location default \
  -schema-location 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json' /deploy
# demais (rode cada um isolado, worktree montado :ro)
rhysd/actionlint · ghcr.io/zizmorcore/zizmor · hadolint/hadolint · koalaman/shellcheck:stable
mikefarah/yq (parse do .gitlab-ci.yml) · zricethezav/gitleaks (detect --no-git --redact)
semgrep/semgrep (p/typescript p/secrets p/github-actions --error) · ghcr.io/google/osv-scanner (lockfiles)
```
Pinar imagens por tag existente (confirmar com `docker manifest inspect <img>:<tag>`, sem pull). `:latest` só para ferramentas de validação one-shot.

## Estrutura e worktrees
| Sub-fase | Worktree (`/home/tadeu-sousa/Projects/portfolio-repos/_worktrees/…`) | Branch | Pasta(s) exclusivas |
| --- | --- | --- | --- |
| 5a-0 | (checkout principal do repo novo, coordenador/Haiku) | `main` | esqueleto + `contracts/` |
| 5a-1 | `sdd-5a1-orchestrator` | `feat/phase-5a1-orchestrator` | `orchestrator/` |
| 5a-2 | `sdd-5a2-mcp-project-brain` | `feat/phase-5a2-mcp-project-brain` | `mcp-project-brain/` |
| 5a-3 | `sdd-5a3-console` | `feat/phase-5a3-console` | `console/` |
| 5a-4 | `sdd-5a4-event-path` | `feat/phase-5a4-event-path` | `lambda/github-webhook/`, `worker/` |
| 5a-5 | `sdd-5a5-infra-gitops` | `feat/phase-5a5-infra-gitops` | raiz, `deploy/`, `localstack/`, `scripts/`, `docs/`, `.github/`, `.gitlab-ci.yml`, `.devcontainer/`, e APENAS `<pasta>/Dockerfile` + `<pasta>/.dockerignore` das outras |
| 5a-I | `sdd-integration` | `integration/phase-5a` | merges + ajustes de borda |

5a-1 a 5a-5 rodam em paralelo depois da 5a-0. Nenhuma sub-fase toca pasta de outra.

## 5a-0 — Bootstrap (coordenador; Haiku basta)
1. `git init -b main` em `portfolio-repos/agentic-sdd-workflows`, identidade local `TadeuCS` (só no repo).
2. Commit inicial com: `README.md` (stub pt-BR), `.gitignore` (node_modules, dist, coverage, .env, artifacts/), `.gitguardian.yaml`, `sonar-project.properties` (`TadeuCS_agentic-sdd-workflows`), `docs/adr/_template-adr.md`, `docs/specs/sdd-workflow.md` (cópia desta spec), e `contracts/`:
   - `contracts/orchestrator-api.yaml` (OpenAPI 3.0.3 do contrato HTTP abaixo, VERBATIM).
   - `contracts/sdd-run-requested.schema.json` (JSON Schema draft 2020-12 da mensagem SQS abaixo).
   - `contracts/project-brain-api.snapshot.yaml` (cópia do `rag_graph_engine/openapi.yaml` do Projeto 3, branch `integration/phase-3`).
3. Criar os 6 worktrees da tabela a partir desse commit.

## Contratos (fonte da verdade)

### C1 — API HTTP do orquestrador (`contracts/orchestrator-api.yaml`)
Base `/api/v1`, JSON camelCase. Erros: `{ "error": string, "code": string, "traceId": string|null }`. Porta 8080, bind `127.0.0.1` por padrão (`HOST` configurável).
- Enums: `RunStatus` = `QUEUED|RUNNING|AWAITING_APPROVAL|SUCCEEDED|FAILED|CANCELLED`. `StageName` = `SPEC|PLAN|TDD|SAST|REVIEW|PR` (nesta ordem). `StageStatus` = `PENDING|RUNNING|AWAITING_APPROVAL|APPROVED|REJECTED|SUCCEEDED|FAILED|SKIPPED`. `EventLevel` = `INFO|WARN|ERROR`. `WorkerStatus` = `IDLE|BUSY`.
- `RunSummary` = `{ id: string (uuid), title: string, specPath: string, status: RunStatus, currentStage: StageName|null, createdAt: ISO-8601, updatedAt: ISO-8601 }`.
- `Stage` = `{ name: StageName, status: StageStatus, agent: string, requiresApproval: boolean, attempt: int (≥1), startedAt: ISO-8601|null, finishedAt: ISO-8601|null, artifacts: string[] }`.
- `Run` = `RunSummary` + `{ stages: Stage[] (sempre 6, na ordem), businessRules: [ { docId: string, citation: string } ] }`.
- `GET /api/v1/runs?status=&limit=` (limit 1–100, default 20, mais recentes primeiro) → `{ runs: RunSummary[] }`.
- `POST /api/v1/runs` body `{ title: string (1–120), specPath: string (relativo, regex `^docs/specs/[a-z0-9-]+\.md$`) }`, header opcional `Idempotency-Key` (mesma chave → mesmo run, 200 em vez de 201) → 201 `Run`. 400 `code: "VALIDATION_ERROR"`.
- `GET /api/v1/runs/{id}` → `Run`; 404 `code: "RUN_NOT_FOUND"`.
- `GET /api/v1/runs/{id}/events?after=<seq>&limit=` (limit 1–500, default 100) → `{ events: [ { seq: int (crescente por run, começa em 1), runId: string, stage: StageName|null, level: EventLevel, message: string (máx 500, sanitizado), at: ISO-8601 } ] }`.
- `POST /api/v1/runs/{id}/stages/{stage}/decision` body `{ decision: "APPROVE"|"REJECT", reviewer: string (1–60), comment?: string (máx 500) }` → 200 `Run`. 409 `code: "STAGE_NOT_AWAITING_APPROVAL"`; 400 `VALIDATION_ERROR`; 404 `RUN_NOT_FOUND`.
- `GET /api/v1/workers` → `{ queue: { name: string, visibleMessages: int, inFlightMessages: int }, replicas: { current: int, desired: int, min: int, max: int }, workers: [ { id: string, status: WorkerStatus, currentRunId: string|null } ] }`. (Valores vêm de um `ScalingStatusProvider` com fake; `min` = 0.)
- `GET /healthz` → `{ status: "ok" }`.

### C2 — Regras do fluxo (implementadas pela 5a-1)
- Ordem fixa das etapas. `requiresApproval = true` em `SPEC`, `PLAN` e `REVIEW` (checkpoints humanos); demais `false`.
- Etapa com aprovação termina em `AWAITING_APPROVAL` (run também). `APPROVE` → `APPROVED` e avança. `REJECT` → `REJECTED`, a MESMA etapa reexecuta com `attempt+1` e o `comment` vira entrada do executor; após 3 tentativas rejeitadas, run `FAILED`.
- `PLAN` consulta regras de negócio por `BusinessRulesPort` (fake nos testes; adaptador HTTP para a API do Projeto 3 configurável por `PROJECT_BRAIN_BASE_URL`) e grava `businessRules` no run. Falha da consulta não derruba o run: evento `WARN` e segue com lista vazia.
- `SAST`: executor retorna achados `{ severity: "HIGH"|"MEDIUM"|"LOW" }`; qualquer `HIGH` → etapa `FAILED` e run `FAILED`.
- `PR`: `PullRequestPublisher` com implementação única `DryRunPullRequestPublisher` que escreve `artifacts/<runId>/pr.md` (diretório configurável, path traversal bloqueado) e nunca chama git/rede.
- Etapa lança erro → `FAILED`, evento `ERROR` com mensagem sanitizada (sem stack, sem segredo).
- Um run por vez por worker; concorrência do motor configurável (`MAX_CONCURRENT_RUNS`, default 2).

### C3 — Mensagem SQS `sdd.run.requested` (`contracts/sdd-run-requested.schema.json`)
`{ "type": "sdd.run.requested", "version": 1, "deliveryId": string UUID (X-GitHub-Delivery), "repository": string ("owner/name"), "title": string (1–120), "specPath": string (mesma regex do C1), "requestedAt": ISO-8601 }`. `additionalProperties: false`. Fila `sdd-run-requests` + DLQ `sdd-run-requests-dlq` (`maxReceiveCount` 3).

### C4 — Tools do MCP `mcp-project-brain` (stdio)
Configuração por env: `PROJECT_BRAIN_BASE_URL` (default `http://127.0.0.1:8000`), `PROJECT_BRAIN_ALLOWED_HOSTS` (default `127.0.0.1,localhost,rag-engine`), `PROJECT_BRAIN_TIMEOUT_MS` (default 5000). Só `http:`/`https:`; host fora da allowlist → erro na inicialização (anti-SSRF). Resposta > 1 MB → erro.
- `search_business_rules` input `{ query: string (1–500), topK?: int 1–20 (default 5) }` → chama `GET /search?q=&top_k=` → `structuredContent` `{ query: string, results: [ { docId, featureId, title, snippet, score, citation } ] }` (`citation` = `citation.text` do Projeto 3) + `content[0].text` com as citações em lista legível.
- `get_feature_subgraph` input `{ node: string (regex `^[a-z_]+:[A-Za-z0-9._-]+$`), depth?: int 1–5 (default 2) }` → `GET /graph/subgraph?node=&depth=` → `structuredContent` `{ nodes: [...], edges: [...] }` exatamente como o Projeto 3 devolve.
- Erros (4xx/5xx/timeout/JSON inválido) → `isError: true` com mensagem curta em pt-BR, sem URL completa com query, sem stack. 404 do subgrafo → mensagem "nó não encontrado".

## 5a-1 — Orquestrador (`orchestrator/`, Node 22 + TypeScript estrito, sem framework HTTP)
1. Primeiro commit: testes de contrato que carregam `../contracts/orchestrator-api.yaml` (dev dep `yaml`) e validam enums e `required` das respostas reais da API (RED).
2. Domínio: máquina de estados de `Run`/`Stage` (C2) como funções puras; teste que rejeita transição inválida (ex.: decisão em etapa `RUNNING` → 409).
3. `StepExecutor` por etapa (interface) + `FakeStepExecutor` determinístico; `BusinessRulesPort` + `HttpBusinessRulesAdapter` (fetch com `AbortSignal.timeout`, testado com servidor `node:http` local efêmero em porta 0); `PullRequestPublisher` dry-run; `TaskDelegator` (ver D3) com `LocalParallelDelegator`.
4. `RunStore` em memória + `EventLog` (append JSONL em `DATA_DIR`, opcional; seq monotônico). Idempotência de `POST /runs` por `Idempotency-Key` (mapa com TTL).
5. Servidor `node:http`: roteamento do C1, validação de entrada (zod), limite de corpo 16 KB, `Content-Type` JSON, CORS só para `CONSOLE_ORIGIN` configurável, erros sem stack, `traceId` por requisição.
6. Testes BDD de ponta a ponta no processo (servidor em porta 0): criar run → avança até `AWAITING_APPROVAL` em SPEC → APPROVE → ... → `SUCCEEDED` com `pr.md`; REJECT 3x → `FAILED`; SAST HIGH → `FAILED`; brain fora do ar → `WARN` e segue.
7. `orchestrator/README.md` (pt-BR) com diagrama Mermaid de estados.
Aceite: `lint`, `typecheck`, `test:coverage` ≥ 90% verdes via Docker; semgrep e gitleaks limpos; nenhum acesso a rede externa nos testes.

## 5a-2 — MCP server (`mcp-project-brain/`, Node 22 + TS, mesmas deps do `mcp-adr-governance`)
1. Primeiro commit: teste de contrato que lê `../contracts/project-brain-api.snapshot.yaml` e valida que os fixtures usados nos testes batem com `SearchResult`/`Graph` (required + tipos + enum `node_type`). Prove com 1 mutação manual (restaurada) que o teste falha.
2. `ProjectBrainClient` (fetch injetável) + validação de config (C4, allowlist), mapeamento snake_case → camelCase só em `search_business_rules`.
3. Registro das 2 tools com schemas zod; handlers testados chamando o handler direto e também via `InMemoryTransport`/`Client` do SDK (se disponível na versão pinada) para provar o protocolo.
4. Testes de falha: timeout, 500, 404, JSON inválido, resposta grande, host fora da allowlist, `query` vazia.
5. `mcp-project-brain/README.md`: como registrar em `.mcp.json` do Claude Code (exemplo com `command: node`, `args: [dist/index.js]`, env), exemplo de uso pelo agente na etapa PLAN.
Aceite: `build`, `lint`, `typecheck`, `test:coverage` ≥ 90%; `osv-scanner` no lockfile sem vulnerabilidade alta (lição do Projeto 1: zod/vitest vulneráveis — use versões corrigidas).

## 5a-3 — Console (`console/`, React 18 + TS estrito + Vite + Vitest + Testing Library)
Consome SÓ o C1. Mock server `console/mock/` (Node `http`, 127.0.0.1:8080) com dados plausíveis (3 runs em estados diferentes, eventos, workers 0→N), proxy `/api` do Vite com `API_TARGET`. Teste de contrato que valida fixtures do mock contra `../contracts/orchestrator-api.yaml` (enums, required, tipos) + 1 mutação manual provando a falha.
Telas: (1) Lista de runs com filtro por status; (2) Detalhe do run: pipeline visual das 6 etapas (SVG próprio, sem lib de grafo; tabela equivalente acessível), estado e tentativa por etapa, regras de negócio citadas, log de eventos com polling incremental (`after=seq`, AbortController, sem corrida); (3) Aprovação: botões Aprovar/Rejeitar só em `AWAITING_APPROVAL`, comentário obrigatório para rejeitar, tratamento do 409; (4) Workers & Scale-to-Zero: réplicas atuais/desejadas (0→N), mensagens na fila, lista de workers.
Requisitos: estados loading/erro/vazio, tema escuro técnico (fundo `#0F172A`, superfície `#1E293B`, acentos `#38BDF8`/`#10B981`) + claro, responsivo sem overflow em 390px, acessível (labels, foco visível, `aria-live` nos eventos, contraste ≥ 4,5:1, teclado). Visual sem cara de template (skill `frontend-design:frontend-design` ou `ui-ux-pro-max:ui-ux-pro-max`). Screenshots em `console/docs/` (claro, escuro, mobile) SÓ se houver memória para Chromium; senão registre "não verificado".
Aceite: `build`, `lint`, `test:coverage` ≥ 90% via Docker; mock encerrado pelo PID.

## 5a-4 — Caminho de eventos (`lambda/github-webhook/` e `worker/`, Node 22 + TS)
1. Lambda `handler(event)` (API Gateway v2 payload): valida `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru, `timingSafeEqual`, segredo por env `GITHUB_WEBHOOK_SECRET`), aceita só `issues` com action `labeled` e label `sdd:start` (spec no corpo da issue: linha `spec: docs/specs/<nome>.md`) e `push` na branch default que adiciona arquivo em `docs/specs/*.md`; demais → 204. Monta C3 e envia via `@aws-sdk/client-sqs` (cliente injetado; endpoint configurável para LocalStack). Respostas: 202 enviado, 204 ignorado, 400 payload inválido, 401 assinatura inválida, 500 sem detalhes. Corpo base64 (`isBase64Encoded`) tratado.
2. `worker/`: loop `ReceiveMessage` (long poll 20 s, `MaxNumberOfMessages` 1), valida C3 com o JSON Schema (ajv), chama `POST /api/v1/runs` com `Idempotency-Key = deliveryId`, `DeleteMessage` só após 200/201; 4xx de validação → apaga e loga (veneno); 5xx/rede → não apaga (volta à fila, DLQ após 3). Encerramento gracioso em SIGTERM (termina a mensagem atual) — essencial para scale-to-zero.
3. Testes com fakes do SQS e servidor `node:http` local; nenhum LocalStack real.
4. `lambda/github-webhook/README.md` e `worker/README.md` (pt-BR) com diagrama de sequência Mermaid.
Aceite: `lint`, `typecheck`, `test:coverage` ≥ 90%; teste de HMAC com vetor conhecido; semgrep limpo.

## 5a-5 — Infra, GitOps e scale-to-zero (raiz, `deploy/`, CI, docs)
1. `docker-compose.yml`: `orchestrator` (8080), `localstack` (pin de versão, serviços `sqs,lambda,iam,logs`; init em `localstack/init/ready.d/init-aws.sh` criando fila + DLQ com `RedrivePolicy` e `VisibilityTimeout` ≥ 60 s — lição do Projeto 3), `worker`, `console` (nginx, profile `ui`), `rag-engine` opcional (profile `brain`, documentado como apontando para o Projeto 3). Portas só em `127.0.0.1`, mapeamento por `.env`, healthchecks, `mem_limit` (orchestrator 256m, worker 192m, localstack 768m, console 64m), `restart`, rede interna, sem segredo real. `.env.example` comentado.
2. Dockerfiles (`orchestrator/`, `worker/`, `console/` + `nginx.conf`, `mcp-project-brain/`): multi-stage, não-root, `npm ci --omit=dev`, healthcheck coerente. hadolint limpo. NÃO buildar se memória baixa.
3. `deploy/`: `orchestrator` (Deployment + Service + PDB), `worker` (Deployment `replicas: 0` + KEDA `ScaledObject` com trigger `aws-sqs-queue`, `minReplicaCount: 0`, `maxReplicaCount: 10`, `queueLength: "5"`, `cooldownPeriod: 300`, `pollingInterval: 15` + `TriggerAuthentication` com `podIdentity` — sem chave estática), `console` como Knative `Service` com `autoscaling.knative.dev/min-scale: "0"` e `max-scale`, ArgoCD `Application` (sync automático com `prune`/`selfHeal`, repo GitOps de exemplo). Kustomize opcional. Validar com kubeconform (CRDs do catálogo datree; se offline, registrar e usar `-ignore-missing-schemas` só para CRDs, nunca para kinds nativos). `terminationGracePeriodSeconds` coerente com o SIGTERM do worker.
4. `.gitlab-ci.yml`: build → test (matriz das 5 pastas) → SAST (semgrep, gitleaks, Sonar opcional por variável) → build/push de imagem (só em tag/default, registry do GitLab) → bump de tag no repo GitOps (`scripts/gitops-bump-tag.sh`, reaproveitar o do Projeto 2) → ArgoCD sincroniza no Rancher. Validar com yq.
5. `.github/workflows/ci-cd.yml`: `permissions: contents: read` no topo; jobs lint/test/SAST; job `deploy-localstack` com LocalStack como `services:` do job, empacota a Lambda e roda `scripts/deploy-lambda-localstack.sh` (create/update-function + permissão + teste de invocação com payload assinado de exemplo); job `deploy-rancher` documentado e desligado (`if: false` ou `workflow_dispatch` + environment com aprovação). Actions pinadas por SHA confirmado com `gh api repos/<owner>/<repo>/git/ref/tags/<tag>`, `persist-credentials: false`. actionlint + zizmor limpos.
6. `scripts/`: `deploy-lambda-localstack.sh` e `smoke.sh` com `set -euo pipefail`, `--dry-run` que só imprime os comandos; testes em `scripts/test/` (bash, padrão do Projeto 2). shellcheck limpo.
7. Docs: README raiz (pt-BR) com visão, diagrama Mermaid (GitHub → Lambda → SQS → worker (KEDA 0→N) → orquestrador → MCP → Projeto 3; console; GitLab/ArgoCD/Rancher), como rodar testes via Docker, portas, variáveis, limitações. ADRs: 0001 fluxo SDD com checkpoints humanos; 0002 MCP como ponte para o Projeto 3; 0003 KEDA + Knative para scale-to-zero; 0004 Lambda + SQS como entrada de eventos; 0005 GitOps dual (GitLab/ArgoCD e GitHub Actions); 0006 Multica atrás de `TaskDelegator`. `GUIDELINES.md` e `ARCHITECTURE.md` curtos. `.devcontainer/devcontainer.json` (Node 22, docker-outside-of-docker, aws-cli). `tests/test_infra.*` (asserts em compose/manifests: portas em 127.0.0.1, `minReplicaCount: 0`, `min-scale "0"`, sem `:latest` em serviços).
Aceite: `compose config -q`, kubeconform, actionlint, zizmor, hadolint, shellcheck, yq, gitleaks, semgrep (`p/github-actions`) verdes; testes de infra e scripts verdes.

## 5a-I — Integração (`integration/phase-5a`)
Mesclar 5a-1..5a-5; conferir que todos usam `contracts/` sem divergência; `.mcp.json` na raiz registrando `mcp-project-brain`; rodar TODOS os checks acima no SHA final; review independente (Sonnet, revisor ≠ implementador) com severidades Danger/Warning/Info e certeza 0–100; atualizar CHECKPOINT.

## Critérios de aceite (projeto)
1. Run de ponta a ponta no teste in-process do orquestrador passa pelas 6 etapas, para nos 3 checkpoints e termina `SUCCEEDED` com `pr.md`; rejeição e SAST HIGH cobertos.
2. MCP responde às 2 tools contra servidor fake com fixtures validados no snapshot do Projeto 3; allowlist bloqueia host desconhecido.
3. Console renderiza as 4 telas a partir do mock validado contra C1; sem overflow em 390 px (se verificável).
4. Lambda rejeita assinatura inválida (401) e publica C3 válido; worker apaga mensagem só após sucesso.
5. Manifests passam no kubeconform com `minReplicaCount: 0` (KEDA) e `min-scale: "0"` (Knative); compose passa em `config -q`.
6. Cobertura ≥ 90% em cada pacote; gitleaks/semgrep/actionlint/zizmor limpos; nada enviado/publicado.

## Riscos
- Memória do host: builds, semgrep e Chromium podem não rodar → declarar "não verificado"; merge bloqueado até verificar.
- kubeconform precisa baixar schemas de CRD (rede); sem rede, CRDs ficam sem validação de schema.
- API do Projeto 3 pode mudar na integração da Fase 3: o snapshot em `contracts/` é a referência; teste de contrato acusa divergência.
- Lambda/LocalStack só exercitada em CI (não roda local) → risco de erro de empacotamento descoberto tarde.
- Versão do `@modelcontextprotocol/sdk` muda API de registro de tools; pinar e testar via `Client` em memória.
- SonarQube indisponível → política de merge não atendida (igual às Fases 3 e 4).

## Decisões (suposições declaradas)
- D1: Todo o Projeto 4 em TypeScript/Node 22 (mesma stack do MCP do Projeto 1 e das UIs); Java já é provado nos Projetos 2 e 3.
- D2: Orquestrador sem framework HTTP (`node:http` + zod) e store em memória + JSONL: menos dependências, suficiente para demo; Postgres fica no backlog.
- D3: Multica não tem API conhecida no repositório. Fica atrás de `TaskDelegator` com `LocalParallelDelegator` real e um `MulticaDelegator` só como esqueleto documentado (ADR 0006). Confirmar com o usuário a API real antes de implementar.
- D4: Checkpoints humanos em SPEC, PLAN e REVIEW; PR sempre dry-run.
- D5: Entrada de eventos por Lambda → SQS para casar com o scale-to-zero do KEDA (fila é a métrica de escala).
- D6: Console com SVG próprio para o pipeline (6 nós fixos), sem lib de grafo.
