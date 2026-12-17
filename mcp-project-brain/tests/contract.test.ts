import { describe, expect, it } from "vitest";
import { graphFixture, searchResponseFixture } from "./fixtures/brain.js";
import { loadSchema, validate } from "./support/openapi.js";

const searchResponseSchema = {
  type: "object",
  required: ["query", "results"],
  properties: {
    query: { type: "string" },
    results: { type: "array", items: { $ref: "#/components/schemas/SearchResult" } },
  },
};

describe("contrato da API do Projeto 3 (snapshot)", () => {
  it("fixture de busca respeita SearchResult e Citation", () => {
    expect(validate(searchResponseFixture, searchResponseSchema)).toEqual([]);
  });

  it("fixture de grafo respeita Graph, GraphNode e GraphEdge", () => {
    expect(validate(graphFixture, loadSchema("Graph"))).toEqual([]);
  });

  it("cobre todos os valores do enum node_type nos fixtures", () => {
    const enumValues = loadSchema("GraphNode").properties?.node_type?.enum;
    const used = graphFixture.nodes.map((n) => n.node_type);
    expect([...new Set(used)].sort()).toEqual([...(enumValues ?? [])].sort());
  });

  it("detecta violacao: campo obrigatorio ausente e enum invalido", () => {
    const broken = { nodes: [{ id: "x", node_type: "Alien", label: "x" }], edges: [] };
    const errors = validate(broken, loadSchema("Graph"));
    expect(errors).toContain("$.nodes[0].metadata: campo obrigatorio ausente");
    expect(errors).toContain("$.nodes[0].node_type: valor fora do enum (Alien)");
  });
});
