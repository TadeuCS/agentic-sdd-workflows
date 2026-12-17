#!/usr/bin/env bash
# A linha image de cada componente de deploy/ precisa ser casada por gitops-bump-tag.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BUMP="$ROOT/scripts/gitops-bump-tag.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
fails=0

expect() { # nome, esperado, comando...
  local name="$1" want="$2"; shift 2
  local got=0; "$@" >/dev/null 2>&1 || got=$?
  if [[ "$got" == "$want" ]]; then echo "ok   - $name"; else echo "FAIL - $name (esperado $want, obtido $got)"; fails=$((fails+1)); fi
}
check() { # nome, condicao (0 = ok)
  if [[ "$2" == 0 ]]; then echo "ok   - $1"; else echo "FAIL - $1"; fails=$((fails+1)); fi
}

# Manifestos reais de deploy/: a linha image de cada componente precisa ser encontrada.
for spec in "orchestrator/deployment.yaml:orchestrator" "worker/deployment.yaml:worker" "console/knative-service.yaml:console"; do
  f="$ROOT/deploy/${spec%%:*}" c="${spec##*:}"
  cp "$f" "$TMP/real.yaml"
  expect "manifesto real $c recebe a tag" 0 bash "$BUMP" "$TMP/real.yaml" "$c" "registry.example.com/sdd/$c" deadbee
  check "linha real $c contem a nova tag" "$(grep -q "image: registry.example.com/sdd/$c:deadbee" "$TMP/real.yaml"; echo $?)"
done


if [[ "$fails" == 0 ]]; then echo "todos os testes passaram"; else echo "$fails falha(s)"; exit 1; fi
