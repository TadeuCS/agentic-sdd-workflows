# ADR 0001: Fluxo SDD com checkpoints humanos

- **Status**: Aceito
- **Data**: 2026-12-17
- **Autores**: TadeuCS

---

## Contexto

Um run SDD percorre `SPEC → PLAN → TDD → SAST → REVIEW → PR`. Agentes erram, e três dessas etapas definem o que será construído ou publicado. O fluxo precisa ser auditável e interromper-se onde uma decisão humana vale mais que velocidade.

## Decisão

O orquestrador implementa uma máquina de estados com ordem fixa das seis etapas. `SPEC`, `PLAN` e `REVIEW` exigem aprovação humana (`AWAITING_APPROVAL`). `REJECT` reexecuta a mesma etapa com `attempt+1` e o comentário vira entrada do executor; após 3 rejeições o run falha. Um achado `HIGH` no SAST falha o run sem aprovação possível. A etapa `PR` é sempre dry-run: grava `artifacts/<runId>/pr.md` e nunca chama git ou rede. O contrato HTTP (`contracts/orchestrator-api.yaml`) é a fonte da verdade; o store é em memória com log de eventos JSONL.

## Alternativas Consideradas

1. **Fluxo totalmente automático**: mais rápido, mas sem controle sobre especificação, plano e revisão; descartado.
2. **Aprovação em todas as etapas**: seguro, mas gera fadiga e esconde os checkpoints que importam; descartado.
3. **Engine de workflow pronta (Temporal, Argo Workflows)**: robusta, porém pesada para a demo e esconde a máquina de estados que o projeto quer mostrar; descartada.

## Consequências

### Positivas
- Estados e transições testáveis como funções puras.
- O console mostra exatamente onde o run espera uma pessoa.
- Rejeição com comentário dá ao agente o motivo da correção.

### Negativas / Riscos e Mitigações
- Store em memória perde runs ao reiniciar -> JSONL de eventos mitiga a auditoria; Postgres fica no backlog e limita o orquestrador a 1 réplica.
- Sem autenticação de usuários no console -> documentado como limitação; só rodar em rede confiável.
