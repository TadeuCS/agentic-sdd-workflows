#!/usr/bin/env bash
# Uso: deploy-lambda-localstack.sh [--dry-run]
# Publica a Lambda github-webhook no LocalStack, invoca com um payload assinado de exemplo e confere
# que a mensagem sdd.run.requested chegou na fila. Recusa endpoints que nao sejam locais (nunca AWS real).
# Variaveis: AWS_ENDPOINT_URL (http://localhost:4566), AWS_REGION (us-east-1), FUNCTION_NAME (sdd-github-webhook),
#   QUEUE_NAME (sdd-run-requests), LAMBDA_ZIP (build/github-webhook.zip), GITHUB_WEBHOOK_SECRET (obrigatoria).
# --dry-run so imprime os comandos; nao exige zip, segredo nem aws instalado.
set -euo pipefail

dry=0
case "${1:-}" in
  "") ;;
  --dry-run) dry=1 ;;
  *) echo "uso: $0 [--dry-run]" >&2; exit 2 ;;
esac
[[ $# -le 1 ]] || { echo "uso: $0 [--dry-run]" >&2; exit 2; }

endpoint=${AWS_ENDPOINT_URL:-http://localhost:4566}
region=${AWS_REGION:-us-east-1}
function_name=${FUNCTION_NAME:-sdd-github-webhook}
queue_name=${QUEUE_NAME:-sdd-run-requests}
zip=${LAMBDA_ZIP:-build/github-webhook.zip}
role="arn:aws:iam::000000000000:role/lambda-role"

if [[ ! "$endpoint" =~ ^https?://(localhost|127\.0\.0\.1|localstack)(:[0-9]+)?/?$ ]]; then
  echo "recusado: AWS_ENDPOINT_URL ($endpoint) nao e local; este script so publica no LocalStack" >&2
  exit 2
fi
if [[ $dry -eq 0 ]]; then
  [[ -f "$zip" ]] || { echo "zip nao encontrado: $zip (gere com scripts/package-lambda.sh)" >&2; exit 2; }
  [[ -n "${GITHUB_WEBHOOK_SECRET:-}" ]] || { echo "GITHUB_WEBHOOK_SECRET e obrigatoria" >&2; exit 2; }
  # Credenciais de dev: o LocalStack aceita qualquer valor.
  export AWS_ACCESS_KEY_ID=${AWS_ACCESS_KEY_ID:-test} AWS_SECRET_ACCESS_KEY=${AWS_SECRET_ACCESS_KEY:-test}
fi

awsl() { aws --endpoint-url "$endpoint" --region "$region" "$@"; }
step() { # imprime o comando (sem segredos) e, fora do dry-run, executa
  if [[ $dry -eq 1 ]]; then printf '+ aws --endpoint-url %s --region %s' "$endpoint" "$region"; printf ' %q' "$@"; echo; else awsl "$@"; fi
}

queue_url="$endpoint/000000000000/$queue_name"
if [[ $dry -eq 0 ]]; then queue_url=$(awsl sqs get-queue-url --queue-name "$queue_name" --query QueueUrl --output text); fi
# Nome do endpoint dentro do container da Lambda: o LocalStack expoe o proprio host como localhost.
env_json="Variables={GITHUB_WEBHOOK_SECRET=${GITHUB_WEBHOOK_SECRET:-<segredo>},SQS_QUEUE_URL=$queue_url,AWS_ENDPOINT_URL=http://localhost.localstack.cloud:4566}"
env_print="Variables={GITHUB_WEBHOOK_SECRET=<segredo>,SQS_QUEUE_URL=$queue_url,AWS_ENDPOINT_URL=http://localhost.localstack.cloud:4566}"

# LocalStack 3.8.1 nao aceita nodejs22.x (enum so vai ate nodejs20.x); o bundle (ES2022) roda em Node 20 e 22.
# Ao subir a imagem do LocalStack, volte para nodejs22.x e atualize LOCALSTACK_RUNTIMES em tests/test_infra.py.
exists=0
if [[ $dry -eq 0 ]] && awsl lambda get-function --function-name "$function_name" >/dev/null 2>&1; then exists=1; fi

if [[ $exists -eq 1 ]]; then
  step lambda update-function-code --function-name "$function_name" --zip-file "fileb://$zip"
  step lambda wait function-updated-v2 --function-name "$function_name"
  step lambda update-function-configuration --function-name "$function_name" --environment "$env_json"
else
  if [[ $dry -eq 1 ]]; then
    step lambda create-function --function-name "$function_name" --runtime nodejs20.x --handler dist/index.handler \
      --role "$role" --zip-file "fileb://$zip" --timeout 10 --memory-size 256 --environment "$env_print"
  else
    step lambda create-function --function-name "$function_name" --runtime nodejs20.x --handler dist/index.handler \
      --role "$role" --zip-file "fileb://$zip" --timeout 10 --memory-size 256 --environment "$env_json"
  fi
fi
step lambda wait function-active-v2 --function-name "$function_name"

# Function URL publica (auth NONE): a assinatura HMAC do GitHub e quem autentica o chamador.
if [[ $exists -eq 0 ]]; then
  step lambda create-function-url-config --function-name "$function_name" --auth-type NONE
  step lambda add-permission --function-name "$function_name" --statement-id allow-function-url \
    --action lambda:InvokeFunctionUrl --principal '*' --function-url-auth-type NONE
fi

# Payload de exemplo (issues/labeled com sdd:start), assinado com HMAC-SHA256 do corpo cru.
delivery=$(cat /proc/sys/kernel/random/uuid)
body='{"action":"labeled","label":{"name":"sdd:start"},"issue":{"title":"Smoke LocalStack","body":"spec: docs/specs/smoke.md"},"repository":{"full_name":"example/demo"}}'
if [[ $dry -eq 1 ]]; then
  echo "+ openssl dgst -sha256 -hmac <segredo>  (assina o corpo do evento issues/labeled)"
  step lambda invoke --function-name "$function_name" --cli-binary-format raw-in-base64-out --payload file://event.json response.json
  step sqs receive-message --queue-url "$queue_url" --wait-time-seconds 5 --query 'Messages[0].Body' --output text
  exit 0
fi

signature=$(printf '%s' "$body" | openssl dgst -sha256 -hmac "$GITHUB_WEBHOOK_SECRET" | sed 's/^.* //')
escaped=${body//\"/\\\"}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
printf '{"headers":{"x-github-event":"issues","x-github-delivery":"%s","x-hub-signature-256":"sha256=%s"},"body":"%s","isBase64Encoded":false}' \
  "$delivery" "$signature" "$escaped" >"$work/event.json"

awsl lambda invoke --function-name "$function_name" --cli-binary-format raw-in-base64-out \
  --payload "file://$work/event.json" "$work/response.json" >/dev/null
if ! grep -q '"statusCode":202' "$work/response.json"; then
  echo "invocacao falhou: esperado statusCode 202" >&2
  exit 1
fi
received=$(awsl sqs receive-message --queue-url "$queue_url" --wait-time-seconds 5 --query 'Messages[0].Body' --output text)
if [[ -z "$received" || "$received" == "None" ]]; then
  echo "nenhuma mensagem chegou na fila $queue_name" >&2
  exit 1
fi
echo "ok: Lambda $function_name respondeu 202 e a mensagem chegou na fila $queue_name"
