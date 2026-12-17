# Diretrizes

- Código, nomes de função, variáveis e commits em en-US; documentação e descrições de teste (`describe`/`it`) em pt-BR.
- TDD: o teste vem antes da implementação, com a falha (RED) observada. Cobertura mínima de 90% (linhas e branches) no código novo de cada pacote.
- BDD: métodos de teste em en-US (`test_should_...`), descrições em pt-BR.
- Commits pequenos, Conventional Commits, com os trailers `Co-Authored-By` e `Claude-Session`.
- O contrato em `contracts/` é a fonte da verdade; nenhuma sub-fase o edita. Mudança de contrato = parar e reportar.
- Mudança de arquitetura exige um ADR em `docs/adr/` (use `_template-adr.md`).
- Sem segredos no repositório: valores de exemplo só em `.env.example`, marcados como dev; `gitleaks` roda no CI.
- Infra: imagens com tag fixa (nunca `:latest` em serviço), containers não-root com `readOnlyRootFilesystem` e `drop: [ALL]`, `mem_limit`, portas só em `127.0.0.1`, `${VAR:?}` para variáveis obrigatórias, healthchecks que existam na imagem (`wget` em Alpine, não `curl`/`bash`).
- Probes honestas: liveness diz se o processo responde; readiness diz se as dependências estão utilizáveis.
- Nenhum job de CI publica imagem ou faz push no GitHub Actions; no GitLab, só `package` e `gitops` publicam e usam `interruptible: false`.
- Ferramentas rodam em containers one-shot (`docker run --rm -m 1500m`), nunca no host; `docker compose up` não faz parte da validação (só `config -q`).
