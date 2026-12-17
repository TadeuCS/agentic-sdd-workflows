# console

SPA React 18 + TypeScript estrito (Vite, Vitest, Testing Library) que consome **somente** o contrato
`contracts/orchestrator-api.yaml` (C1). Sem biblioteca de grafo: o pipeline é um SVG próprio, com
tabela equivalente acessível.

## Telas

1. **Runs** (`#/`): lista com filtro por status.
2. **Detalhe** (`#/runs/<id>`): pipeline de 6 etapas, estado e tentativa por etapa, regras de negócio
   citadas e log de eventos com polling incremental (`after=<seq>`, `AbortController`, sem sobreposição).
3. **Aprovação** (no detalhe): Aprovar/Rejeitar só com etapa em `AWAITING_APPROVAL`; comentário
   obrigatório para rejeitar; 409 recarrega o run.
4. **Workers** (`#/workers`): réplicas atuais/desejadas (0 a N), fila e lista de workers.

Temas escuro (`#0F172A`/`#1E293B`, acentos `#38BDF8`/`#10B981`) e claro, com contraste >= 4,5:1
verificado por teste (`tests/theme.test.ts`). Sem overflow horizontal em 390 px.

## Como rodar (Node >= 22.22, ver `.nvmrc`)

```bash
npm ci
npm run mock      # mock do orquestrador em 127.0.0.1:8080 (MOCK_PORT/MOCK_HOST)
npm run dev       # Vite; proxy /api para API_TARGET (padrão http://127.0.0.1:8080)
npm run lint && npm run typecheck && npm run build && npm run test:coverage
```

Via Docker one-shot (host com pouca RAM):

```bash
docker run --rm -m 1500m -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/r -w /r/console node:22-alpine \
  sh -c "npm ci && npm run lint && npm run typecheck && npm run test:coverage"
```

## Contrato e mock

`mock/` (Node `http`) serve dados plausíveis (4 runs em estados diferentes, eventos, workers 0 a N em ciclo
de 5 s). `tests/contract.test.ts` valida as respostas do mock contra o YAML do contrato (enums, `required`,
tipos, formatos) com um validador próprio (`tests/openapi.ts`); mutações no mock ou nos dados fazem o teste
falhar. Mudar o contrato é decisão fora desta pasta.

## Limitações

- Sem autenticação de usuários (backlog).

## Capturas

`docs/detalhe-escuro.png`, `docs/detalhe-claro.png`, `docs/detalhe-mobile-390.png`.
