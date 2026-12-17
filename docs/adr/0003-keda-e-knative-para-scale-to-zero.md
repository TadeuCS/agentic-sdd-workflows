# ADR 0003: KEDA e Knative para scale-to-zero

- **Status**: Aceito
- **Data**: 2026-12-17
- **Autores**: TadeuCS

---

## Contexto

O worker só trabalha quando há mensagens e o console só quando há visitantes. Pods ociosos custam memória e dinheiro; o projeto quer demonstrar escala de 0 a N.

## Decisão

O worker é um Deployment com `replicas: 0` controlado por um KEDA `ScaledObject` (trigger `aws-sqs-queue`, `minReplicaCount: 0`, `maxReplicaCount: 10`, `queueLength: "5"`, `cooldownPeriod: 300`, `pollingInterval: 15`) autenticado por `TriggerAuthentication` com `podIdentity` (sem chave estática). O console é um Knative `Service` com `min-scale: "0"`. O orquestrador fica sempre ligado (1 réplica, estado em memória). O worker trata SIGTERM terminando a mensagem em curso, e `terminationGracePeriodSeconds: 30` (> 10 s do timeout HTTP) evita perder trabalho ao reduzir réplicas. As probes separam liveness (`/healthz`) de readiness (`/readyz`): fila fora do ar não reinicia o pod. Os manifestos são validados com kubeconform e schemas de CRD; nenhum cluster é criado.

## Alternativas Consideradas

1. **HPA por CPU**: não escala por fila e não chega a zero; descartado.
2. **KEDA também para o console**: KEDA escala por métrica de evento, não por tráfego HTTP sem o add-on; Knative resolve o scale-to-zero HTTP.
3. **Knative também para o worker**: o worker consome fila, não recebe requisições; descartado.

## Consequências

### Positivas
- Custo zero em ociosidade e escala proporcional à fila.
- O mesmo SIGTERM gracioso serve ao KEDA e ao rolling update.

### Negativas / Riscos e Mitigações
- Cold start do console e do worker -> aceitável para a demo; `cooldownPeriod` de 300 s reduz o vaivém.
- Exige KEDA >= 2.15 e Knative Serving no cluster -> documentado; não verificado em cluster real.
- ArgoCD brigaria com o KEDA pelo `spec.replicas` -> `ignoreDifferences` na Application, com `RespectIgnoreDifferences=true` em `syncOptions` para que o sync (e não só o diff) também ignore o campo.
