# ADR 0002: MCP como ponte para o Projeto 3

- **Status**: Aceito
- **Data**: 2026-12-17
- **Autores**: TadeuCS

---

## Contexto

Os agentes precisam das regras de negócio do Projeto 3 (`rag_graph_engine`) antes de codar. Cada agente (Claude Code, Codex) fala MCP; acoplar cada um à API HTTP duplicaria cliente, validação e tratamento de erro.

## Decisão

O pacote `mcp-project-brain/` expõe um servidor MCP (stdio) com duas tools, `search_business_rules` e `get_feature_subgraph`, que consultam a API do Projeto 3. Há allowlist de hosts (anti-SSRF), timeout, limite de 1 MB de resposta e erros curtos em pt-BR sem URL com query. O orquestrador usa um adaptador HTTP próprio (`BusinessRulesPort`) na etapa `PLAN`; falha da consulta gera evento `WARN` e o run segue. O snapshot da API fica em `contracts/project-brain-api.snapshot.yaml` e um teste de contrato acusa divergência. Em Docker o MCP é uma imagem sem porta (`HEALTHCHECK NONE`), iniciada pelo cliente sob demanda.

## Alternativas Consideradas

1. **Agentes chamam a API HTTP direto**: sem camada extra, porém cada agente reimplementa validação e limites; descartado.
2. **Embutir o RAG no orquestrador**: acopla dois projetos; descartado.
3. **MCP por HTTP/SSE**: serve clientes remotos, mas exige autenticação e porta exposta; stdio basta para agentes locais.

## Consequências

### Positivas
- Uma única implementação das regras de acesso e de segurança, reutilizável por qualquer cliente MCP.
- Projeto 3 continua independente; o contrato versionado protege contra mudanças silenciosas.

### Negativas / Riscos e Mitigações
- O MCP só funciona com a API do Projeto 3 no ar -> o profile `brain` do compose aponta para o repositório dele.
- Mudança de API do Projeto 3 quebra o MCP -> teste de contrato contra o snapshot.
