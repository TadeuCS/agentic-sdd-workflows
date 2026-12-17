# ADR 0005: GitOps dual: GitLab CI + ArgoCD e GitHub Actions

- **Status**: Aceito
- **Data**: 2026-12-17
- **Autores**: TadeuCS

---

## Contexto

O portfólio precisa mostrar dois caminhos de entrega: GitOps em Kubernetes (GitLab, ArgoCD, Rancher) e AWS (GitHub Actions, Lambda). O CI não deve guardar credenciais de cluster nem publicar nada por engano.

## Decisão

GitLab CI (`build → test → sast → package → gitops`) constrói e publica as três imagens no registry do GitLab apenas na branch default ou em tags, depois atualiza a tag de cada imagem no repositório GitOps com `scripts/gitops-bump-tag.sh` (casa a linha `image:` do container nomeado; testado contra os manifestos reais). Os jobs `package` e `gitops` usam `interruptible: false` e `resource_group`. O ArgoCD (`Application` com `prune` e `selfHeal`) sincroniza no Rancher. O GitHub Actions faz lint, testes, SAST e o deploy emulado da Lambda no LocalStack; nenhum job publica ou faz push, as actions são pinadas por SHA, as permissões são mínimas e o job `deploy-rancher` fica desligado por padrão (`vars.RANCHER_DEPLOY_ENABLED`).

## Alternativas Consideradas

1. **Um só CI**: simples, mas esconde metade da proposta do portfólio; descartado.
2. **CI aplica no cluster (kubectl)**: exige credencial do cluster no CI; descartado em favor do GitOps.
3. **Flux em vez de ArgoCD**: equivalente; ArgoCD tem UI melhor para a demo.

## Consequências

### Positivas
- Rollback por `git revert` no repositório GitOps; auditoria pelo histórico.
- CI sem credencial de cluster; só um token de escrita no repo GitOps (masked e protected).

### Negativas / Riscos e Mitigações
- Duas pipelines para manter -> o conteúdo comum fica em scripts testados, não em YAML.
- Tags de imagem do Docker Hub usadas nos jobs do GitLab não puderam ser conferidas (HTTP 429) -> confirmar no primeiro pipeline.
- Nada disso foi executado em GitLab/GitHub reais -> validado com actionlint, zizmor, yq e kubeconform.
