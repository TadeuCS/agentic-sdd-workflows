#!/usr/bin/env bash
# Uso: gitops-bump-tag.sh <manifest> <container> <image-repo> <tag>
# Troca a imagem do container <container> por <image-repo>:<tag>, preservando o resto da linha
# (comentarios e indentacao). A linha `image:` precisa vir depois de `- name: <container>`.
# Sai com 1 se o container/linha de image nao for encontrado (nunca falha em silencio).
# Sai com 2 em uso incorreto. Idempotente: tag igual nao altera o arquivo.
set -euo pipefail

if [[ $# -ne 4 ]]; then
  echo "uso: $0 <manifest> <container> <image-repo> <tag>" >&2
  exit 2
fi
manifest=$1 container=$2 repo=$3 tag=$4
[[ -f "$manifest" ]] || { echo "manifesto nao encontrado: $manifest" >&2; exit 2; }
[[ "$container" =~ ^[a-z0-9]([-a-z0-9]*[a-z0-9])?$ ]] || { echo "container invalido" >&2; exit 2; }
[[ "$repo" =~ ^[a-zA-Z0-9._:/-]+$ ]] || { echo "image-repo invalido" >&2; exit 2; }
[[ "$tag" =~ ^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$ ]] || { echo "tag invalida" >&2; exit 2; }

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT

# O nome do container entra por -v (nunca interpolado no programa awk).
awk -v name="$container" -v img="$repo:$tag" '
  $0 ~ /^[[:space:]]*-[[:space:]]*name:[[:space:]]*/ {
    n = $0; sub(/^[[:space:]]*-[[:space:]]*name:[[:space:]]*/, "", n); sub(/[[:space:]]*(#.*)?$/, "", n)
    in_target = (n == name)
  }
  in_target && /^[[:space:]]*image:[[:space:]]/ {
    sub(/image:[[:space:]]*[^[:space:]]+/, "image: " img); in_target = 0; found = 1
  }
  { print }
  END { if (!found) exit 3 }
' "$manifest" >"$tmp" || { echo "linha image do container $container nao encontrada em $manifest" >&2; exit 1; }

if cmp -s "$manifest" "$tmp"; then
  echo "tag ja atualizada ($repo:$tag); nada a fazer"
else
  cat "$tmp" >"$manifest"
  echo "imagem atualizada para $repo:$tag"
fi
