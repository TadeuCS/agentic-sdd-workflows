# orchestrator

Motor do fluxo SDD (`SPEC → PLAN → TDD → SAST → REVIEW → PR`) com checkpoints humanos e API HTTP
do contrato C1 (`../contracts/orchestrator-api.yaml`, fonte da verdade). Node 22, TypeScript
estrito, `node:http` + `zod`, sem framework. Store em memória e log de eventos JSONL opcional.

## Estados

```mermaid
stateDiagram-v2
    [*] --> QUEUED: POST /runs
    QUEUED --> RUNNING: etapa inicia
    RUNNING --> AWAITING_APPROVAL: SPEC, PLAN ou REVIEW concluída
    AWAITING_APPROVAL --> RUNNING: APPROVE (próxima etapa)
    AWAITING_APPROVAL --> RUNNING: REJECT (mesma etapa, attempt+1)
    AWAITING_APPROVAL --> FAILED: REJECT na 3ª tentativa
    RUNNING --> FAILED: erro no executor ou SAST HIGH
    RUNNING --> SUCCEEDED: PR concluída
    SUCCEEDED --> [*]
    FAILED --> [*]
```

Regras (C2): aprovação humana em `SPEC`, `PLAN` e `REVIEW`; `PLAN` consulta o Projeto 3 e, se a
consulta falhar, registra `WARN` e segue sem regras; `SAST` com achado `HIGH` falha o run; `PR`
só escreve `artifacts/<runId>/pr.md` (dry-run, nunca usa git nem rede).

## Arquitetura

| Arquivo | Papel |
| --- | --- |
| `src/domain.ts` | máquina de estados pura e imutável |
| `src/ports.ts` | interfaces: `StepExecutor`, `BusinessRulesPort`, `PullRequestPublisher`, `TaskDelegator`, `ScalingStatusProvider` |
| `src/adapters.ts` | `FakeStepExecutor`, `HttpBusinessRulesAdapter`, `DryRunPullRequestPublisher`, `LocalParallelDelegator`, `FakeScalingStatusProvider` |
| `src/store.ts` | `RunStore`, `EventLog` (JSONL), `IdempotencyMap` (TTL), sanitização de mensagens |
| `src/engine.ts` | orquestra etapas, eventos e decisões |
| `src/app.ts` | servidor `node:http`: rotas, validação, limite de 16 KB, CORS, `traceId` |

Executores reais (por exemplo Claude Code via CLI) e o Multica entram por `StepExecutor` e
`TaskDelegator` (ADR 0006); aqui só existem implementações fake/locais, determinísticas.

## Variáveis de ambiente

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `8080` | bind do servidor |
| `MAX_CONCURRENT_RUNS` | `2` | runs processados em paralelo |
| `ARTIFACTS_DIR` | `artifacts` | destino do `pr.md` |
| `DATA_DIR` | (vazio) | se definido, grava `events.jsonl` |
| `CONSOLE_ORIGIN` | (vazio) | única origem liberada em CORS |
| `PROJECT_BRAIN_BASE_URL` | (vazio) | API do Projeto 3; vazio = sem regras |

## Testes (Docker one-shot, sem Node no host)

```bash
docker run --rm -m 1500m -u "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/npm \
  -v /caminho/npm-cache:/npm -v "$PWD/..":/w -w /w/orchestrator node:22-alpine \
  sh -c "npm ci && npm run lint && npm run typecheck && npm run test:coverage"
```

O volume monta a raiz do repositório porque os testes de contrato leem `../contracts/`.
Cobertura mínima de 90% (linhas, branches, funções) imposta em `vitest.config.ts`.

## Limitações

Sem persistência de runs (reinício perde o estado; Postgres no backlog), sem autenticação, uma
única instância. O estado dos workers vem de um provedor fake até a integração com KEDA/SQS.
