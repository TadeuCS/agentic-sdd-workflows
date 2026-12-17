#!/usr/bin/env bash
# Testes de scripts/deploy-lambda-localstack.sh com um `aws` falso (sem rede, sem LocalStack).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DEPLOY="$ROOT/scripts/deploy-lambda-localstack.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
fails=0

mkdir -p "$TMP/bin"
# aws falso: registra os argumentos; STUB_EXISTS=1 faz get-function funcionar; STUB_STATUS define o statusCode.
cat >"$TMP/bin/aws" <<'STUB'
#!/usr/bin/env bash
echo "$*" >>"$STUB_LOG"
case "$*" in
  *"lambda get-function "*) [[ "${STUB_EXISTS:-0}" == 1 ]] || { echo "ResourceNotFoundException" >&2; exit 254; } ;;
  *"sqs get-queue-url"*) echo "http://localhost:4566/000000000000/sdd-run-requests" ;;
  *"lambda invoke"*) out="${*: -1}"; printf '{"statusCode":%s,"body":"{}"}' "${STUB_STATUS:-202}" >"$out"; echo '{"StatusCode":200}' ;;
  *"sqs receive-message"*) echo "${STUB_RECEIVE-1}" ;;
esac
exit 0
STUB
chmod +x "$TMP/bin/aws"
echo "fake zip" >"$TMP/fn.zip"

run_deploy() { # args do script; ambiente via variaveis ja exportadas
  : >"$TMP/log"
  PATH="$TMP/bin:$PATH" STUB_LOG="$TMP/log" LAMBDA_ZIP="$TMP/fn.zip" GITHUB_WEBHOOK_SECRET=dev-secret \
    bash "$DEPLOY" "$@"
}
expect() { # nome, esperado, comando...
  local name="$1" want="$2"; shift 2
  local got=0; "$@" >"$TMP/out" 2>&1 || got=$?
  if [[ "$got" == "$want" ]]; then echo "ok   - $name"; else echo "FAIL - $name (esperado $want, obtido $got)"; sed 's/^/       /' "$TMP/out"; fails=$((fails+1)); fi
}
logged() { grep -q -- "$1" "$TMP/log"; }
check() { if [[ "$2" == 0 ]]; then echo "ok   - $1"; else echo "FAIL - $1"; fails=$((fails+1)); fi; }

STUB_EXISTS=0 expect "cria a funcao quando ela nao existe" 0 run_deploy
check "usou create-function" "$(logged 'lambda create-function' && echo 0 || echo 1)"
check "nao usou update-function-code" "$(logged 'update-function-code' && echo 1 || echo 0)"
check "usa o endpoint informado" "$(logged '--endpoint-url http://localhost:4566' && echo 0 || echo 1)"
check "cria o function url e a permissao" "$(logged 'create-function-url-config' && logged 'add-permission' && echo 0 || echo 1)"

STUB_EXISTS=1 expect "atualiza a funcao quando ela ja existe" 0 run_deploy
check "usou update-function-code" "$(logged 'update-function-code' && echo 0 || echo 1)"
check "nao usou create-function" "$(logged 'lambda create-function ' && echo 1 || echo 0)"

STUB_STATUS=401 expect "falha se a invocacao nao devolve 202" 1 run_deploy
STUB_RECEIVE="" expect "falha se a mensagem nao chega na fila" 1 run_deploy

expect "--dry-run imprime sem chamar aws" 0 env PATH="/usr/bin:/bin" STUB_LOG="$TMP/dry" bash "$DEPLOY" --dry-run
check "dry-run mostra create-function" "$(grep -q 'create-function' "$TMP/out" && echo 0 || echo 1)"
check "dry-run mostra invoke" "$(grep -q 'invoke' "$TMP/out" && echo 0 || echo 1)"
check "dry-run nao exige zip nem segredo" "$([[ ! -e "$TMP/dry" ]] && echo 0 || echo 1)"
check "dry-run nao vaza o segredo" "$(grep -q 'dev-secret' "$TMP/out" && echo 1 || echo 0)"

AWS_ENDPOINT_URL=https://sqs.us-east-1.amazonaws.com expect "recusa endpoint que nao e local" 2 run_deploy
expect "falha sem o zip" 2 env PATH="$TMP/bin:$PATH" STUB_LOG="$TMP/log" LAMBDA_ZIP="$TMP/nope.zip" GITHUB_WEBHOOK_SECRET=x bash "$DEPLOY"
expect "falha sem o segredo do webhook" 2 env -u GITHUB_WEBHOOK_SECRET PATH="$TMP/bin:$PATH" STUB_LOG="$TMP/log" LAMBDA_ZIP="$TMP/fn.zip" bash "$DEPLOY"
expect "rejeita argumento desconhecido" 2 run_deploy --apagar-tudo

if [[ "$fails" == 0 ]]; then echo "todos os testes passaram"; else echo "$fails falha(s)"; exit 1; fi
