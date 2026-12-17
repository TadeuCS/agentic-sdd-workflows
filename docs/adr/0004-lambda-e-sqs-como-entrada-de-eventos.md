# ADR 0004: Lambda e SQS como entrada de eventos

- **Status**: Aceito
- **Data**: 2026-12-17
- **Autores**: TadeuCS

---

## Contexto

Eventos do GitHub (issue com label `sdd:start`, push de spec) precisam virar runs. O receptor deve responder rápido ao GitHub, sobreviver a picos e ser o gatilho do scale-to-zero.

## Decisão

Uma Lambda (`lambda/github-webhook`) valida a assinatura HMAC-SHA256, extrai a spec e publica `sdd.run.requested` (contrato `contracts/sdd-run-requested.schema.json`) em uma fila SQS com DLQ (`maxReceiveCount` 3, `VisibilityTimeout` 60 s). O worker consome a fila e chama `POST /api/v1/runs` com `Idempotency-Key = deliveryId`; apaga a mensagem só após 200/201. Localmente a stack usa LocalStack; a Lambda é publicada no LocalStack pelo job `deploy-localstack` do GitHub Actions (service container) por `scripts/deploy-lambda-localstack.sh`, que recusa endpoints não locais. O compose não monta o socket do Docker, então a Lambda só é exercitada no CI.

## Alternativas Consideradas

1. **Webhook direto no orquestrador**: sem fila nem desacoplamento; perde eventos se ele estiver fora; descartado.
2. **SNS + SQS**: fan-out desnecessário para um consumidor.
3. **EventBridge**: poderoso, mas mais caro de emular e de explicar.

## Consequências

### Positivas
- A fila absorve picos e a profundidade dela é a métrica do KEDA.
- Reentrega é segura por idempotência; mensagens venenosas vão para a DLQ.

### Negativas / Riscos e Mitigações
- Lambda/LocalStack só roda no CI -> erro de empacotamento pode aparecer tarde; `scripts/package-lambda.sh` e o deploy têm testes com `aws` falso e `--dry-run`.
- A Function URL pública usa auth NONE; a assinatura HMAC é a autenticação -> segredo só por variável de ambiente.
