# worker

Consumidor da fila SQS `sdd-run-requests`: valida a mensagem `sdd.run.requested` (C3) e cria o run no
orquestrador (`POST /api/v1/runs`). Escala 0→N via KEDA sobre o tamanho da fila.

```mermaid
sequenceDiagram
  participant Q as SQS sdd-run-requests
  participant W as worker
  participant O as orquestrador
  loop até SIGTERM
    W->>Q: ReceiveMessage (long poll 20 s, max 1)
    Q-->>W: mensagem
    W->>W: valida JSON Schema (contracts/sdd-run-requested.schema.json)
    alt inválida
      W->>Q: DeleteMessage (veneno, logado sem o corpo)
    else válida
      W->>O: POST /api/v1/runs (Idempotency-Key = deliveryId, timeout)
      alt 200 ou 201
        W->>Q: DeleteMessage
      else 400 ou 422
        W->>Q: DeleteMessage (veneno)
      else 401, 404, 429, 5xx, rede ou timeout
        Note over W,Q: não apaga; a mensagem volta após o visibility timeout e vai à DLQ após 3 recebimentos
      end
    end
  end
```

## Decisões

- Só 400/422 são tratados como veneno. Outros 4xx (401, 404, 429...) indicam erro de configuração ou
  sobrecarga e voltam à fila, para não perder mensagens válidas.
- Idempotência: `Idempotency-Key = deliveryId`; reentrega (falha no `DeleteMessage`, timeout) não duplica run.
- SIGTERM: aborta só o long poll; a mensagem em curso termina e é apagada antes de sair. O
  `terminationGracePeriodSeconds` deve ser maior que `HTTP_TIMEOUT_MS` (padrão 10 s) com folga.
- Erro no `ReceiveMessage`: backoff exponencial 1 s → `BACKOFF_MAX_MS`.
- A cópia local do schema (`src/sdd-run-requested.schema.json`) é verificada por teste contra `contracts/`.

## Configuração

| Variável | Padrão | Uso |
| --- | --- | --- |
| `SQS_QUEUE_URL` | obrigatória | URL da fila |
| `ORCHESTRATOR_BASE_URL` | `http://127.0.0.1:8080` | só http/https |
| `AWS_ENDPOINT_URL` | - | LocalStack |
| `WAIT_TIME_SECONDS` | 20 | 0 a 20 |
| `HTTP_TIMEOUT_MS` | 10000 | timeout de toda chamada ao orquestrador |
| `BACKOFF_MAX_MS` | 30000 | teto do backoff |
| `HEALTH_PORT` | 0 (desligado) | `/healthz` (vivo) e `/readyz` |
| `HEALTH_HOST` | `0.0.0.0` | bind do servidor de saúde |

`/readyz` só responde 200 se o último `ReceiveMessage` deu certo e é recente; fica 503 com a fila fora do ar,
loop travado ou worker parando.

## Testes

```bash
docker run --rm -m 1500m -u "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/npm \
  -v <scratchpad>/npm:/npm -v <repo>:/repo -w /repo/worker node:22-alpine \
  sh -c "npm ci && npm run lint && npm run typecheck && npm run test:coverage"
```

O repositório inteiro é montado porque o teste de contrato lê `contracts/`.
