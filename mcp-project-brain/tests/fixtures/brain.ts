// Respostas cruas da API do Projeto 3 (snake_case), validadas contra o snapshot em tests/contract.test.ts.
export const searchResponseFixture = {
  query: "multa contrato enterprise",
  results: [
    {
      doc_id: "rule:CS-PENALTY-ENTERPRISE",
      feature_id: "contract-signing",
      title: "Multa por cancelamento enterprise",
      snippet: "Cancelamento antes de 12 meses gera multa de 20%.",
      score: 0.91,
      bm25_score: 1,
      vector_score: 0.77,
      citation: {
        file: "domain/features/contract-signing/rules.yaml",
        rule_id: "CS-PENALTY-ENTERPRISE",
        version: "1.2.0",
        text: "[domain/features/contract-signing/rules.yaml | rule=CS-PENALTY-ENTERPRISE | v1.2.0]",
      },
    },
    {
      doc_id: "spec:contract-signing",
      feature_id: "contract-signing",
      title: "Assinatura de contrato",
      snippet: "Fluxo de assinatura digital.",
      score: 0.4,
      bm25_score: 0.3,
      vector_score: 0.5,
      citation: {
        file: "domain/features/contract-signing/spec.md",
        rule_id: null,
        version: "1.0.0",
        text: "[domain/features/contract-signing/spec.md | v1.0.0]",
      },
    },
  ],
};

export const graphFixture = {
  nodes: [
    { id: "feature:contract-signing", node_type: "Feature", label: "Assinatura", metadata: {} },
    { id: "rule:CS-PENALTY-ENTERPRISE", node_type: "BusinessRule", label: "Multa", metadata: { version: "1.2.0" } },
    { id: "service:contract-service", node_type: "JavaService", label: "ContractService", metadata: {} },
    { id: "table:contracts", node_type: "PostgresTable", label: "contracts", metadata: {} },
    { id: "queue:contract-events", node_type: "SqsQueue", label: "contract-events", metadata: {} },
    { id: "provider:billing", node_type: "ContractProvider", label: "billing", metadata: {} },
  ],
  edges: [
    { source: "feature:contract-signing", target: "rule:CS-PENALTY-ENTERPRISE", relation: "HAS_RULE" },
    { source: "service:contract-service", target: "table:contracts", relation: "WRITES" },
  ],
};
