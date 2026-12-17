# Arquitetura

```mermaid
flowchart LR
  GH[GitHub] -->|webhook HMAC| L[Lambda github-webhook]
  L -->|sdd.run.requested| Q[(SQS sdd-run-requests)]
  Q -.->|falhas x3| DLQ[(DLQ)]
  Q --> W[worker]
  W -->|POST /api/v1/runs| O[orchestrator]
  O -->|PLAN: regras de negócio| P3[Projeto 3 rag-engine]
  MCP[mcp-project-brain] -->|search / subgrafo| P3
  Agent[agentes Claude Code/Codex] --> MCP
  C[console React] -->|/api| O
  KEDA[KEDA 0..10] -.->|escala pela fila| W
```

## Componentes

| Pasta | Papel |
| --- | --- |
| `orchestrator/` | Motor SDD (máquina de estados, executores plugáveis, store em memória + JSONL) e API HTTP (`contracts/orchestrator-api.yaml`). |
| `mcp-project-brain/` | Servidor MCP (stdio) que consulta a API do Projeto 3. |
| `console/` | SPA React que consome só a API do orquestrador; servida por nginx. |
| `lambda/github-webhook/` | Receptor de webhooks: valida HMAC e publica no SQS. |
| `worker/` | Consome o SQS e cria runs; termina a mensagem em curso no SIGTERM. |
| `deploy/` | Manifestos Kubernetes (Deployment, Service, PDB, NetworkPolicy, KEDA, Knative, ArgoCD). |
| `localstack/init/` | Cria a fila e a DLQ no LocalStack. |
| `scripts/` | Smoke, empacotamento e deploy da Lambda no LocalStack, bump GitOps; testes em `scripts/test/`. |
| `tests/` | Testes de infraestrutura (compose, Dockerfiles, manifestos, CI). |

## Portas e health

| Serviço | Porta no container | Host (`127.0.0.1`) | Liveness | Readiness |
| --- | --- | --- | --- | --- |
| orchestrator | 8080 | `ORCHESTRATOR_PORT` (8080) | `/healthz` | `/healthz` |
| worker | 8081 (só saúde) | não publicada | `/healthz` | `/readyz` |
| console | 8080 | `CONSOLE_PORT` (3000) | `/healthz` | `/healthz` |
| localstack | 4566 | `LOCALSTACK_PORT` (4566) | `/_localstack/health` | `/_localstack/init/ready` |
| rag-engine (profile `brain`) | 8000 | `RAG_ENGINE_PORT` (8000) | `/graph` | `/graph` |

## Entrega

GitLab CI constrói e publica as imagens e atualiza a tag no repositório GitOps; o ArgoCD sincroniza no
Rancher. O GitHub Actions valida tudo e publica a Lambda só no LocalStack. Veja os ADRs 0003 a 0005.
