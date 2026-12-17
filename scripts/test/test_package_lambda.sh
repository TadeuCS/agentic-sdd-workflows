#!/usr/bin/env bash
# Testes de scripts/package-lambda.sh (so --dry-run e validacao de argumentos; sem npm nem zip).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PKG="$ROOT/scripts/package-lambda.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
fails=0

check() { if [[ "$2" == 0 ]]; then echo "ok   - $1"; else echo "FAIL - $1"; fails=$((fails+1)); fi; }
got=0; env PATH=/usr/bin:/bin bash "$PKG" --dry-run >"$TMP/out" 2>&1 || got=$?
check "dry-run termina com 0 sem npm no PATH" "$got"
check "dry-run instala so dependencias de producao" "$(grep -q 'npm ci --omit=dev' "$TMP/out" && echo 0 || echo 1)"
check "dry-run compila antes de empacotar" "$(grep -q 'npm run build' "$TMP/out" && echo 0 || echo 1)"
check "dry-run gera o zip esperado pelo deploy" "$(grep -q 'build/github-webhook.zip' "$TMP/out" && echo 0 || echo 1)"
got=0; bash "$PKG" --apagar >"$TMP/out" 2>&1 || got=$?
check "rejeita argumento desconhecido (codigo 2)" "$([[ $got == 2 ]] && echo 0 || echo 1)"
check "zip padrao do deploy coincide com o do empacotador" "$(grep -q 'build/github-webhook.zip' "$ROOT/scripts/deploy-lambda-localstack.sh" && echo 0 || echo 1)"

if [[ "$fails" == 0 ]]; then echo "todos os testes passaram"; else echo "$fails falha(s)"; exit 1; fi
