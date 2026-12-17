# ADR 0006: Multica atrás de TaskDelegator

- **Status**: Aceito
- **Data**: 2026-12-17
- **Autores**: TadeuCS

---

## Contexto

A orquestração prevê delegar tarefas a agentes em paralelo via Multica, mas não há API conhecida dela no repositório, e os testes não podem depender de serviço externo.

## Decisão

A delegação fica atrás da interface `TaskDelegator`. A implementação real é o `LocalParallelDelegator` (execução paralela local). O `MulticaDelegator` existe apenas como esqueleto documentado, desligado por padrão, até a API real ser confirmada. Executores de etapa também ficam atrás de `StepExecutor` com implementação fake determinística; o executor real (`ClaudeCodeStepExecutor` via CLI) é só um esqueleto.

## Alternativas Consideradas

1. **Integrar a Multica agora**: exigiria inventar uma API; descartado.
2. **Sem abstração**: acopla o motor a um fornecedor; descartado.

## Consequências

### Positivas
- Motor testável sem rede; troca de fornecedor sem mexer na máquina de estados.

### Negativas / Riscos e Mitigações
- O esqueleto pode divergir da API real -> confirmar a API com o usuário antes de implementar.
