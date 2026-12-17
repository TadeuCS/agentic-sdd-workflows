# lambda/github-webhook

Lambda (payload API Gateway v2) que recebe webhooks do GitHub, valida a assinatura e publica a mensagem
`sdd.run.requested` (contrato C3, `contracts/sdd-run-requested.schema.json`) na fila SQS `sdd-run-requests`.

```mermaid
sequenceDiagram
  participant GH as GitHub
  participant L as Lambda github-webhook
  participant Q as SQS sdd-run-requests
  GH->>L: POST (X-Hub-Signature-256, X-GitHub-Event, X-GitHub-Delivery)
  L->>L: HMAC-SHA256 sobre os bytes crus (timingSafeEqual)
  alt assinatura invalida
    L-->>GH: 401
  else evento nao relevante
    L-->>GH: 204
  else payload invalido
    L-->>GH: 400
  else valido
    L->>Q: SendMessage (timeout 5 s)
    L-->>GH: 202
  end
```

## Eventos aceitos

- `issues` com `action: labeled` e label `sdd:start`; o corpo da issue deve ter uma linha `spec: docs/specs/<nome>.md`.
- `push` na branch default que adiciona `docs/specs/<nome>.md`. Com várias specs no mesmo push, só a primeira
  (ordem alfabética) gera run (limitação documentada).
- Qualquer outro evento: 204.

## Respostas

| Código | Quando |
| --- | --- |
| 202 | mensagem enviada ao SQS |
| 204 | evento ignorado |
| 400 | corpo > 1 MiB, JSON inválido, cabeçalhos ausentes, spec ou repositório inválidos |
| 401 | assinatura ausente ou inválida |
| 500 | segredo/fila não configurados ou falha no SQS (sem detalhes no corpo) |

## Configuração

| Variável | Uso |
| --- | --- |
| `GITHUB_WEBHOOK_SECRET` | segredo do webhook (nunca logado) |
| `SQS_QUEUE_URL` | URL da fila |
| `AWS_ENDPOINT_URL` | opcional; aponta para o LocalStack |

Sem segredo ou fila configurados a função falha fechada (500). Logs JSON não incluem corpo, assinatura nem segredo.

## Testes

```bash
docker run --rm -m 1500m -u "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/npm \
  -v <scratchpad>/npm:/npm -v <repo>:/repo -w /repo/lambda/github-webhook node:22-alpine \
  sh -c "npm ci && npm run lint && npm run typecheck && npm run test:coverage"
```

O repositório inteiro é montado porque o teste de contrato lê `contracts/`.
