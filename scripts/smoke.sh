#!/usr/bin/env bash
# Uso: smoke.sh [--dry-run] [orchestrator-url]   (padrao: http://127.0.0.1:8080)
# Smoke do orquestrador no ar: /healthz, criacao e leitura de run, validacao de spec e /workers.
# Cria UM run de teste (specPath docs/specs/smoke.md); nao toca em nada fora do orquestrador informado.
set -euo pipefail

dry=0
if [[ "${1:-}" == "--dry-run" ]]; then dry=1; shift; fi
[[ $# -le 1 ]] || { echo "uso: $0 [--dry-run] [orchestrator-url]" >&2; exit 2; }
base=${1:-http://127.0.0.1:8080}
base=${base%/}
[[ "$base" =~ ^https?:// ]] || { echo "URL invalida: use http ou https" >&2; exit 2; }

fails=0
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT

# http_check <nome> <status-esperado> <metodo> <caminho> [corpo-json]
http_check() {
  local name=$1 want=$2 method=$3 path=$4 body=${5:-}
  if [[ $dry -eq 1 ]]; then echo "+ curl -X $method $base$path ${body:+-d "$body"}  # espera $want"; return 0; fi
  local args=(-sS -m 10 -o "$tmp" -w '%{http_code}' -X "$method" -H 'Accept: application/json')
  [[ -n "$body" ]] && args+=(-H 'Content-Type: application/json' -H "Idempotency-Key: smoke-$$-$RANDOM" -d "$body")
  local got
  got=$(curl "${args[@]}" "$base$path" || true)
  if [[ "$got" == "$want" ]]; then echo "ok   - $name ($got)"; else echo "FAIL - $name (esperado $want, obtido ${got:-sem resposta})"; fails=$((fails+1)); return 1; fi
}

http_check "healthz" 200 GET /healthz || true
if http_check "cria run" 201 POST /api/v1/runs '{"title":"smoke","specPath":"docs/specs/smoke.md"}'; then
  run_id="<id>"
  if [[ $dry -eq 0 ]]; then
    run_id=$(sed -n 's/.*"id" *: *"\([^"]*\)".*/\1/p' "$tmp" | head -n1)
    [[ -n "$run_id" ]] || { echo "FAIL - resposta sem id"; fails=$((fails+1)); run_id=unknown; }
  fi
  http_check "le o run criado" 200 GET "/api/v1/runs/$run_id" || true
fi
http_check "rejeita spec invalida" 400 POST /api/v1/runs '{"title":"smoke","specPath":"../etc/passwd"}' || true
http_check "workers" 200 GET /api/v1/workers || true

if [[ $dry -eq 1 ]]; then exit 0; fi
if [[ $fails -gt 0 ]]; then echo "$fails verificacao(oes) falharam"; exit 1; fi
echo "smoke ok"
