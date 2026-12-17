# mcp-project-brain

Servidor MCP (stdio) que dá aos agentes do fluxo SDD acesso de leitura às regras de negócio do
Projeto 3 (RAG + grafo de conhecimento). Contrato consumido:
[`contracts/project-brain-api.snapshot.yaml`](../contracts/project-brain-api.snapshot.yaml).

## Tools

| Tool | Entrada | Chama | Saída (`structuredContent`) |
| --- | --- | --- | --- |
| `search_business_rules` | `query` (1-500), `topK` (1-20, padrão 5) | `GET /search?q=&top_k=` | `{ query, results: [{ docId, featureId, title, snippet, score, citation }] }` |
| `get_feature_subgraph` | `node` (`^[a-z_]+:[A-Za-z0-9._-]+$`), `depth` (1-5, padrão 2) | `GET /graph/subgraph?node=&depth=` | `{ nodes, edges }` como o Projeto 3 devolve |

`citation` é o `citation.text` do Projeto 3. Erros (4xx, 5xx, timeout, JSON inválido, resposta
acima de 1 MB) voltam como `isError: true` com mensagem curta em pt-BR, sem URL, query ou stack.
Subgrafo inexistente: "Nó não encontrado."

## Configuração (variáveis de ambiente)

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `PROJECT_BRAIN_BASE_URL` | `http://127.0.0.1:8000` | URL base da API do Projeto 3 (`http:` ou `https:`, sem credenciais). |
| `PROJECT_BRAIN_ALLOWED_HOSTS` | `127.0.0.1,localhost,rag-engine` | Allowlist de hosts (anti-SSRF). Host fora da lista derruba a inicialização. |
| `PROJECT_BRAIN_TIMEOUT_MS` | `5000` | Timeout por requisição (1-60000). |

Defesas: allowlist checada na inicialização e de novo sobre a URL final; redirects desligados
(`redirect: "error"`); corpo lido em streaming com teto de 1 MB.

## Registro no Claude Code (`.mcp.json`)

```json
{
  "mcpServers": {
    "project-brain": {
      "command": "node",
      "args": ["mcp-project-brain/dist/index.js"],
      "env": {
        "PROJECT_BRAIN_BASE_URL": "http://127.0.0.1:8000",
        "PROJECT_BRAIN_ALLOWED_HOSTS": "127.0.0.1,localhost,rag-engine"
      }
    }
  }
}
```

Antes: `npm ci && npm run build` dentro de `mcp-project-brain/`.

## Uso pelo agente na etapa PLAN

1. Chamar `search_business_rules` com o tema da spec (ex.: `{ "query": "multa de cancelamento enterprise" }`).
2. Copiar as `citation` das regras relevantes para o plano (viram `businessRules` do run).
3. Para impacto, chamar `get_feature_subgraph` com `{ "node": "feature:contract-signing", "depth": 2 }`
   e listar serviços, tabelas e filas ligados à feature.

## Desenvolvimento

Node apenas via Docker (host com pouca RAM):

```bash
docker run --rm -m 1500m -u "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/npm \
  -v <cache-npm>:/npm -v <raiz-do-repo>:/repo -w /repo/mcp-project-brain node:22-alpine \
  sh -c "npm ci && npm run lint && npm run typecheck && npm run build && npm run test:coverage"
```

O teste de contrato (`tests/contract.test.ts`) lê `../contracts/project-brain-api.snapshot.yaml`
e valida os fixtures (`required`, tipos e enum `node_type`). O limite de cobertura (90%) vale para
`src/`, exceto `src/index.ts` (apenas a ligação stdio).
