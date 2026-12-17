#!/usr/bin/env bash
# Testes de scripts/gitops-bump-tag.sh: a troca precisa casar a linha image do container certo.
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

cat >"$TMP/dep.yaml" <<'YAML'
spec:
  template:
    spec:
      containers:
        - name: sidecar
          image: registry.example.com/x/sidecar:1.0.0
        - name: worker
          image: registry.example.com/sdd/worker:0.1.0 # tag atualizada pelo job gitops
          ports:
            - {name: http, containerPort: 8081}
        - name: other
          image: registry.example.com/x/other:2.0.0
YAML

cp "$TMP/dep.yaml" "$TMP/a.yaml"
expect "troca a imagem do container informado" 0 bash "$BUMP" "$TMP/a.yaml" worker registry.example.com/sdd/worker abc1234
check "linha do worker atualizada" "$(grep -q 'image: registry.example.com/sdd/worker:abc1234 # tag' "$TMP/a.yaml"; echo $?)"
check "sidecar intacto" "$(grep -q 'sidecar:1.0.0' "$TMP/a.yaml"; echo $?)"
check "other intacto" "$(grep -q 'other:2.0.0' "$TMP/a.yaml"; echo $?)"

cp "$TMP/a.yaml" "$TMP/b.yaml"
expect "e idempotente com a mesma tag" 0 bash "$BUMP" "$TMP/b.yaml" worker registry.example.com/sdd/worker abc1234
check "arquivo igual apos repetir" "$(cmp -s "$TMP/a.yaml" "$TMP/b.yaml"; echo $?)"

cp "$TMP/dep.yaml" "$TMP/c.yaml"
expect "falha se o container nao existe" 1 bash "$BUMP" "$TMP/c.yaml" ghost registry.example.com/sdd/worker abc1234
check "arquivo intacto apos falha" "$(cmp -s "$TMP/dep.yaml" "$TMP/c.yaml"; echo $?)"
expect "nao casa container por prefixo (work != worker)" 1 bash "$BUMP" "$TMP/c.yaml" work registry.example.com/sdd/worker abc1234
expect "exige 4 argumentos" 2 bash "$BUMP" "$TMP/c.yaml" worker abc1234
expect "falha se o manifesto nao existe" 2 bash "$BUMP" "$TMP/nope.yaml" worker r/x abc1234
expect "rejeita tag com caractere invalido" 2 bash "$BUMP" "$TMP/c.yaml" worker r/x 'a b;rm'
expect "rejeita repo com caractere invalido" 2 bash "$BUMP" "$TMP/c.yaml" worker 'r/x y' abc1234


if [[ "$fails" == 0 ]]; then echo "todos os testes passaram"; else echo "$fails falha(s)"; exit 1; fi
