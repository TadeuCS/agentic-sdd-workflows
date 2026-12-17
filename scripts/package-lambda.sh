#!/usr/bin/env bash
# Uso: package-lambda.sh [--dry-run]
# Empacota lambda/github-webhook em build/github-webhook.zip (handler: dist/index.handler):
# compila, reinstala so dependencias de producao e zipa dist/, node_modules/ e package.json.
# Requer npm e zip no PATH (no CI: setup-node; localmente: use o container node:22 do README).
set -euo pipefail

dry=0
case "${1:-}" in
  "") ;;
  --dry-run) dry=1 ;;
  *) echo "uso: $0 [--dry-run]" >&2; exit 2 ;;
esac

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="${LAMBDA_ZIP:-build/github-webhook.zip}"
[[ "$out" == /* ]] || out="$root/$out"

run() { if [[ $dry -eq 1 ]]; then printf '+ %s\n' "$*"; else "$@"; fi; }

if [[ $dry -eq 1 ]]; then
  echo "+ cd lambda/github-webhook"
else
  cd "$root/lambda/github-webhook"
fi
run npm ci --no-audit --no-fund
run npm run build
run npm ci --omit=dev --no-audit --no-fund
run mkdir -p "$(dirname "$out")"
run rm -f "$out"
if [[ $dry -eq 1 ]]; then
  echo "+ zip -qr build/github-webhook.zip dist node_modules package.json"
else
  zip -qr "$out" dist node_modules package.json
  echo "gerado: $out"
fi
