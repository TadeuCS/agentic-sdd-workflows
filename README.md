# agentic-sdd-workflows

![testes](https://img.shields.io/badge/testes-334%20passando-brightgreen)
![cobertura de linhas](https://img.shields.io/badge/cobertura%20linhas%20(m%C3%ADn.%20por%20pacote)-99.6%25-brightgreen)
![cobertura de ramos](https://img.shields.io/badge/cobertura%20ramos%20(m%C3%ADn.%20por%20pacote)-91.6%25-brightgreen)
![node](https://img.shields.io/badge/node-22.22.2-brightgreen)

> Badges estáticos, atualizados manualmente a partir da última medição local em 2026-12-17 (SHA `d29e130`):
> 5 pacotes Node, 334 testes (orchestrator 80, mcp-project-brain 53, console 111, worker 58, lambda/github-webhook 32),
> limiar de 90% imposto no `vitest.config` de cada pacote. Para reproduzir, rode `npm run test:coverage` em cada pacote
> (comando completo em "Como rodar os testes"). O CI (`.github/workflows/ci-cd.yml`) publica a tabela real no Step Summary.

Projeto 4 do portfólio. Orquestração agêntica de runs SDD (`SPEC → PLAN → TDD → SAST → REVIEW → PR`)
com checkpoints humanos, regras de negócio consultadas no Projeto 3 por um servidor MCP próprio, um
console React com o grafo de execução e uma infraestrutura que demonstra GitOps (GitLab CI → ArgoCD →
Rancher), AWS (GitHub Actions → Lambda no LocalStack) e scale-to-zero (KEDA sobre SQS + Knative).

> Tudo roda localmente e em modo de demonstração: nada é publicado, nenhum agente real é chamado nos
> testes e a etapa `PR` só grava `pr.md` em disco (dry-run). Contratos em `contracts/` são a fonte da verdade;
> a especificação está em `docs/specs/sdd-workflow.md`.

## Visão geral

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

| Pasta | O que é |
| --- | --- |
| `orchestrator/` | Motor SDD e API HTTP (Node 22, TypeScript, sem framework). |
| `mcp-project-brain/` | MCP (stdio) com `search_business_rules` e `get_feature_subgraph`. |
| `console/` | SPA React + Vite (lista de runs, detalhe, aprovação, workers). |
| `lambda/github-webhook/`, `worker/` | Caminho de eventos GitHub → Lambda → SQS → worker. |
| `deploy/` | Manifestos Kubernetes, KEDA, Knative e ArgoCD. |
| `scripts/`, `tests/`, `localstack/` | Smoke, deploy da Lambda, bump GitOps, testes de infra, init das filas. |

Detalhes em [`ARCHITECTURE.md`](ARCHITECTURE.md) e [`GUIDELINES.md`](GUIDELINES.md).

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

## ADRs

- [0001 Fluxo SDD com checkpoints humanos](docs/adr/0001-fluxo-sdd-com-checkpoints-humanos.md)
- [0002 MCP como ponte para o Projeto 3](docs/adr/0002-mcp-como-ponte-para-o-projeto-3.md)
- [0003 KEDA e Knative para scale-to-zero](docs/adr/0003-keda-e-knative-para-scale-to-zero.md)
- [0004 Lambda e SQS como entrada de eventos](docs/adr/0004-lambda-e-sqs-como-entrada-de-eventos.md)
- [0005 GitOps dual: GitLab CI + ArgoCD e GitHub Actions](docs/adr/0005-gitops-dual-gitlab-argocd-e-github-actions.md)
- [0006 Multica atrás de TaskDelegator](docs/adr/0006-multica-atras-de-task-delegator.md)

## Limitações

- Estado do orquestrador em memória (+ JSONL opcional): 1 réplica; Postgres está no backlog.
- Sem autenticação de usuários no console (backlog): rode apenas em rede confiável.
- Nenhum cluster, KEDA, Knative, ArgoCD, GitLab ou Rancher reais foram usados: os manifestos e pipelines só
  foram validados estaticamente (kubeconform, actionlint, zizmor, yq).
- A Lambda no LocalStack só é exercitada no job de CI (o compose não monta o socket do Docker).
- Tags de imagem do Docker Hub usadas nos jobs do GitLab (`docker`, `python`, `semgrep`, `gitleaks`,
  `sonar-scanner`) não puderam ser conferidas com `docker manifest inspect` (HTTP 429 do Docker Hub);
  confirme no primeiro pipeline.
- O healthcheck do LocalStack (`/_localstack/init/ready`) e a imagem `localstack/localstack:3.8.1` não foram
  executados aqui.
- Executores reais de agentes (`ClaudeCodeStepExecutor`) e a Multica são apenas esqueletos documentados.
