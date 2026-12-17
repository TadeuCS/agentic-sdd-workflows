# agentic-sdd-workflows

![CI](https://github.com/TadeuCS/agentic-sdd-workflows/actions/workflows/ci-cd.yml/badge.svg?branch=main)

Orquestrador agêntico de runs SDD (`SPEC → PLAN → TDD → SAST → REVIEW → PR`) com checkpoints humanos, console React, MCP próprio e infraestrutura GitOps com scale-to-zero. Projeto 4 do portfólio, por Tadeu Sousa.

![testes](https://img.shields.io/badge/testes-334%20passando-brightgreen)
![cobertura de linhas](https://img.shields.io/badge/cobertura%20linhas%20(m%C3%ADn.%20por%20pacote)-99.6%25-brightgreen)
![cobertura de ramos](https://img.shields.io/badge/cobertura%20ramos%20(m%C3%ADn.%20por%20pacote)-91.6%25-brightgreen)
![node](https://img.shields.io/badge/node-22.22.2-brightgreen)

> Badges estáticos, atualizados manualmente a partir da última medição local em 2026-12-17 (antes da reescrita do histórico; o SHA original não existe mais):
> 5 pacotes Node, 334 testes (orchestrator 80, mcp-project-brain 53, console 111, worker 58, lambda/github-webhook 32),
> limiar de 90% imposto no `vitest.config` de cada pacote. Para reproduzir, rode `npm run test:coverage` em cada pacote
> (comando completo em "Como rodar os testes"). O CI (`.github/workflows/ci-cd.yml`) publica a tabela real no Step Summary.

## Em 30 segundos

- **Problema:** agentes de código erram, e três etapas do fluxo (especificação, plano, revisão) definem o que será construído ou publicado.
- **Solução:** uma máquina de estados com seis etapas em ordem fixa; `SPEC`, `PLAN` e `REVIEW` exigem aprovação humana, e 3 rejeições falham o run.
- **Diferencial técnico:** contratos versionados (OpenAPI e JSON Schema) como fonte da verdade, executores e delegação atrás de interfaces, e entrega GitOps dual (GitLab CI + ArgoCD e GitHub Actions + Lambda no LocalStack).
- **Medido:** 334 testes em 5 pacotes Node, cobertura mínima por pacote de 99,6% (linhas) e 91,6% (ramos), com limiar de 90% imposto no `vitest.config` de cada pacote.
- **Escopo honesto:** tudo roda localmente em modo de demonstração; nada é publicado e nenhum agente real é chamado nos testes (a etapa `PR` só grava `pr.md` em disco).

## Destaques de engenharia

| Decisão | Por quê | Evidência |
| --- | --- | --- |
| Checkpoints humanos só onde importam | Aprovar tudo gera fadiga; automatizar tudo tira o controle | [ADR 0001](docs/adr/0001-fluxo-sdd-com-checkpoints-humanos.md), `orchestrator/src/engine.ts` |
| Contract-first | API, mensagem SQS e tools do MCP têm contrato antes do código | [`contracts/orchestrator-api.yaml`](contracts/orchestrator-api.yaml), [`contracts/sdd-run-requested.schema.json`](contracts/sdd-run-requested.schema.json), [`contracts/project-brain-api.snapshot.yaml`](contracts/project-brain-api.snapshot.yaml) |
| Fornecedor externo atrás de interface | Multica sem API conhecida: `TaskDelegator` com `LocalParallelDelegator` real e `MulticaDelegator` só como esqueleto | [ADR 0006](docs/adr/0006-multica-atras-de-task-delegator.md), `orchestrator/src/ports.ts` |
| Entrada de eventos validada e resiliente | Webhook com assinatura HMAC, fila com DLQ após 3 falhas, worker que termina a mensagem em curso no SIGTERM | [ADR 0004](docs/adr/0004-lambda-e-sqs-como-entrada-de-eventos.md), `lambda/github-webhook/src/signature.ts`, `worker/src/index.ts` |
| Scale-to-zero | Worker escala pela fila (KEDA 0..10) e o console no Knative com `min-scale: "0"` | [ADR 0003](docs/adr/0003-keda-e-knative-para-scale-to-zero.md), `deploy/worker/`, `deploy/console/knative-service.yaml` |
| GitOps dual | GitLab CI + ArgoCD (sync com `prune` e `selfHeal`) e GitHub Actions que nunca publica | [ADR 0005](docs/adr/0005-gitops-dual-gitlab-argocd-e-github-actions.md), `deploy/argocd/application.yaml`, `.gitlab-ci.yml` |
| Hardening de runtime | PodDisruptionBudget, NetworkPolicy, portas ligadas só em `127.0.0.1`, segredos obrigatórios (`${VAR:?}`) | `deploy/orchestrator/pdb.yaml`, `deploy/orchestrator/networkpolicy.yaml`, `docker-compose.yml` |
| Ponte para o Projeto 3 via MCP | Agentes consultam regras de negócio por `search_business_rules` e `get_feature_subgraph` | [ADR 0002](docs/adr/0002-mcp-como-ponte-para-o-projeto-3.md), `mcp-project-brain/` |

## Arquitetura

```mermaid
flowchart LR
  GH[GitHub] -->|webhook HMAC| L[Lambda]
  L --> Q[(SQS + DLQ)]
  Q --> W[worker<br/>KEDA 0..10]
  W -->|POST /api/v1/runs| O[orchestrator]
  O -->|PLAN| P3[Projeto 3<br/>rag-engine]
  MCP[mcp-project-brain] --> P3
  C[console React<br/>Knative min-scale 0] -->|/api| O
  GL[GitLab CI] -->|bump de tag| GOPS[repo GitOps]
  GOPS --> ARGO[ArgoCD] --> RAN[Rancher]
```

O GitHub dispara um webhook validado por HMAC na Lambda, que publica `sdd.run.requested` no SQS (com DLQ). O worker, escalado pelo KEDA, cria runs no orquestrador, que executa as etapas SDD e consulta as regras de negócio do Projeto 3 na etapa `PLAN`. O console só fala com a API do orquestrador. Veja [`ARCHITECTURE.md`](ARCHITECTURE.md).

## Stack

| Camada | Tecnologia |
| --- | --- |
| Orquestrador e worker | Node 22, TypeScript estrito, sem framework HTTP |
| Console | React 18, Vite, Vitest, Testing Library, nginx |
| MCP | Servidor stdio em Node/TypeScript |
| Eventos | GitHub webhook, AWS Lambda (LocalStack), SQS + DLQ |
| Entrega | GitLab CI, ArgoCD, Rancher, GitHub Actions |
| Escala | KEDA (worker), Knative (console) |
| Validação | Vitest, unittest (infra), kubeconform, hadolint, shellcheck, actionlint, zizmor, gitleaks, semgrep |

## Como rodar a stack local

```bash
cp .env.example .env              # valores de exemplo, somente para desenvolvimento
docker compose config -q          # valida sem subir nada
docker compose up -d --build      # orchestrator + localstack (filas) + worker
docker compose --profile ui up -d # acrescenta o console (nginx)
bash scripts/smoke.sh             # smoke do orquestrador em http://127.0.0.1:8080
```

Para o orquestrador consultar as regras de negócio do Projeto 3, suba o profile `brain`
(`docker compose --profile brain up -d`), aponte `RAG_ENGINE_CONTEXT` para o código do `rag_graph_engine`
e defina `PROJECT_BRAIN_BASE_URL=http://rag-engine:8000` no `.env`. Sem isso a etapa `PLAN` registra um
evento `WARN` e segue com a lista de regras vazia.

### MCP `project-brain` no Claude Code

O `.mcp.json` da raiz registra o `mcp-project-brain` (stdio, sem segredos) com allowlist de hosts
(`PROJECT_BRAIN_ALLOWED_HOSTS`). Antes de abrir o Claude Code, gere o `dist/`:
`npm ci && npm run build` dentro de `mcp-project-brain/` (via Docker, como na seção de testes). A API do
Projeto 3 precisa estar em `http://127.0.0.1:8000` (profile `brain`).

### Portas (todas ligadas somente em `127.0.0.1`)

| Serviço | Porta no host (padrão) | Variável |
| --- | --- | --- |
| orchestrator | 8080 | `ORCHESTRATOR_PORT` |
| console (profile `ui`) | 3000 | `CONSOLE_PORT` |
| localstack | 4566 | `LOCALSTACK_PORT` |
| rag-engine (profile `brain`) | 8000 | `RAG_ENGINE_PORT` |

### Variáveis principais

Todas estão comentadas em [`.env.example`](.env.example). As credenciais AWS (`test`/`test`) são do
LocalStack e **somente para desenvolvimento**. `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY` são
obrigatórias (`${VAR:?}`): o compose falha cedo se faltarem. O orquestrador também lê `HOST`, `PORT`,
`DATA_DIR`, `ARTIFACTS_DIR`, `MAX_CONCURRENT_RUNS`, `CONSOLE_ORIGIN` e `PROJECT_BRAIN_BASE_URL`; o worker,
`SQS_QUEUE_URL`, `ORCHESTRATOR_BASE_URL`, `AWS_ENDPOINT_URL`, `HEALTH_PORT` e `HEALTH_HOST`.

## Como rodar os testes (somente via Docker, sem Node/Python no host)

```bash
SP=/caminho/do/cache; mkdir -p "$SP/npm"
# Pacotes Node (troque a pasta): orchestrator, mcp-project-brain, console, worker, lambda/github-webhook
docker run --rm -m 1500m -u "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/npm \
  -v "$SP/npm:/npm" -v "$PWD:/repo" -w /repo/orchestrator node:22.22.2-alpine \
  sh -c "npm ci && npm run lint && npm run test:coverage"

# Testes de infraestrutura (compose, Dockerfiles, manifestos, CI)
docker run --rm -m 300m -e HOME=/tmp -v "$PWD:/w:ro" -w /w python:3.12-alpine \
  sh -c "pip install -q pyyaml && python -m unittest discover -s tests -p 'test_*.py' -v"

# Testes dos scripts (o smoke precisa de um servidor falso em Python, por isso roda em container)
bash scripts/test/test_gitops_bump.sh && bash scripts/test/test_gitops_manifests.sh
bash scripts/test/test_deploy_lambda.sh && bash scripts/test/test_package_lambda.sh
docker run --rm -m 300m -v "$PWD:/w:ro" python:3.12-alpine \
  sh -c "apk add -q bash curl && bash /w/scripts/test/test_smoke.sh"
```

Validações estáticas (cada uma em container one-shot): `docker compose --env-file .env.example config -q`,
kubeconform (`ghcr.io/yannh/kubeconform:v0.8.0-alpine` com os schemas de CRD do catálogo datree),
`hadolint`, `shellcheck`, `actionlint`, `zizmor --offline`, `gitleaks detect --no-git` e `semgrep`.

Dependências: auditoria manual com `ghcr.io/google/osv-scanner` (`scan source -L <package-lock.json>` nos 5 lockfiles);
o estado atual é "No issues found". Ela não roda no CI para não depender de banco de vulnerabilidades externo mutável
a cada PR; repita-a ao atualizar dependências. O orquestrador usa zod 4 (o 3.25.76 tinha a GHSA-mrhx-c7xc-m3w5).

## Entrega e scale-to-zero

- **GitLab CI** (`.gitlab-ci.yml`): `build → test → sast → package → gitops`. Só `package` (push de imagem)
  e `gitops` (bump de tag via `scripts/gitops-bump-tag.sh`) publicam, com `interruptible: false`.
- **ArgoCD** (`deploy/argocd/application.yaml`): sync automático com `prune` e `selfHeal`; ignora o
  `spec.replicas` do worker, que pertence ao KEDA.
- **KEDA** (`deploy/worker/`): `ScaledObject` `minReplicaCount: 0`, `maxReplicaCount: 10`, `queueLength: "5"`,
  autenticado por `TriggerAuthentication` com `podIdentity` (sem chave estática).
- **Knative** (`deploy/console/knative-service.yaml`): `min-scale: "0"`.
- **GitHub Actions** (`.github/workflows/ci-cd.yml`): lint, testes, SAST e o job `deploy-localstack`
  (LocalStack como service container; empacota a Lambda e roda `scripts/deploy-lambda-localstack.sh`).
  Nenhum job publica ou faz push; o job `deploy-rancher` está desligado por padrão (`vars.RANCHER_DEPLOY_ENABLED`).

## Qualidade e evidências

Medição local de 2026-12-17 (antes da reescrita do histórico; o SHA original não existe mais), reproduzível com `npm run test:coverage` em cada pacote Node (comando Docker em "Como rodar os testes"). Os números dos badges não são recalculados automaticamente. CI executado no GitHub Actions: `ci-cd` verde na `main` em 2026-12-17, commit `f65b4db`, com os jobs Lint de infraestrutura, Testes de infraestrutura, Lint e testes (lambda/github-webhook, worker, orchestrator, console, mcp-project-brain), SAST e segredos e Deploy da Lambda no LocalStack; o job Deploy Rancher (desligado) foi pulado, como projetado. Não verifiquei o conteúdo do Step Summary desse run.

## Estado e limitações

- Estado do orquestrador em memória (+ JSONL opcional): 1 réplica; Postgres está no backlog.
- Sem autenticação de usuários no console (backlog): rode apenas em rede confiável.
- Nenhum cluster, KEDA, Knative, ArgoCD, GitLab ou Rancher reais foram usados: os manifestos e pipelines só
  foram validados estaticamente (kubeconform, actionlint, zizmor, yq).
- A Lambda no LocalStack só é exercitada no job de CI (o compose não monta o socket do Docker); esse job passou na `main` em 2026-12-17.
- Tags de imagem do Docker Hub usadas nos jobs do GitLab (`docker`, `python`, `semgrep`, `gitleaks`,
  `sonar-scanner`) não puderam ser conferidas com `docker manifest inspect` (HTTP 429 do Docker Hub);
  confirme no primeiro pipeline.
- A Lambda é publicada no LocalStack com o runtime `nodejs20.x` (a imagem `3.8.1` não aceita `nodejs22.x`); o pacote
  declara `engines.node >=22` e o código compila para ES2022, compatível com os dois. Na AWS real use `nodejs22.x`.
- O healthcheck do LocalStack (`/_localstack/init/ready`) e a imagem `localstack/localstack:3.8.1` não foram
  executados aqui.
- Executores reais de agentes (`ClaudeCodeStepExecutor`) e a Multica são apenas esqueletos documentados.

## ADRs

- [0001 Fluxo SDD com checkpoints humanos](docs/adr/0001-fluxo-sdd-com-checkpoints-humanos.md)
- [0002 MCP como ponte para o Projeto 3](docs/adr/0002-mcp-como-ponte-para-o-projeto-3.md)
- [0003 KEDA e Knative para scale-to-zero](docs/adr/0003-keda-e-knative-para-scale-to-zero.md)
- [0004 Lambda e SQS como entrada de eventos](docs/adr/0004-lambda-e-sqs-como-entrada-de-eventos.md)
- [0005 GitOps dual: GitLab CI + ArgoCD e GitHub Actions](docs/adr/0005-gitops-dual-gitlab-argocd-e-github-actions.md)
- [0006 Multica atrás de TaskDelegator](docs/adr/0006-multica-atras-de-task-delegator.md)

## Estrutura de pastas

| Pasta | O que é |
| --- | --- |
| `orchestrator/` | Motor SDD e API HTTP (Node 22, TypeScript, sem framework). |
| `mcp-project-brain/` | MCP (stdio) com `search_business_rules` e `get_feature_subgraph`. |
| `console/` | SPA React + Vite (lista de runs, detalhe, aprovação, workers). |
| `lambda/github-webhook/`, `worker/` | Caminho de eventos GitHub → Lambda → SQS → worker. |
| `deploy/` | Manifestos Kubernetes, KEDA, Knative e ArgoCD. |
| `scripts/`, `tests/`, `localstack/` | Smoke, deploy da Lambda, bump GitOps, testes de infra, init das filas. |

Detalhes em [`ARCHITECTURE.md`](ARCHITECTURE.md) e [`GUIDELINES.md`](GUIDELINES.md); especificação em [`docs/specs/sdd-workflow.md`](docs/specs/sdd-workflow.md).
