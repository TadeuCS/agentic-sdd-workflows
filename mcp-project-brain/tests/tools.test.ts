import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FetchLike } from "../src/client.js";
import { loadConfig } from "../src/config.js";
import { createServer } from "../src/server.js";
import { getFeatureSubgraph, searchBusinessRules } from "../src/tools.js";
import { ProjectBrainClient } from "../src/client.js";
import { graphFixture, searchResponseFixture } from "./fixtures/brain.js";

const config = loadConfig({});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const textOf = (r: object) => ((r as { content: { text: string }[] }).content)[0]!.text;

describe("handlers diretos", () => {
  it("search_business_rules devolve structuredContent e citacoes legiveis", async () => {
    const client = new ProjectBrainClient(config, async () => json(searchResponseFixture));
    const res = await searchBusinessRules(client, { query: "multa", topK: 5 });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent).toMatchObject({ query: searchResponseFixture.query });
    expect(textOf(res)).toContain("1. Multa por cancelamento enterprise [domain/features/contract-signing/rules.yaml");
    expect(textOf(res).split("\n")).toHaveLength(2);
  });

  it("search_business_rules informa quando nao ha resultados", async () => {
    const client = new ProjectBrainClient(config, async () => json({ query: "x", results: [] }));
    const res = await searchBusinessRules(client, { query: "x", topK: 5 });
    expect(textOf(res)).toBe("Nenhuma regra encontrada.");
  });

  it("get_feature_subgraph devolve nodes e edges identicos", async () => {
    const client = new ProjectBrainClient(config, async () => json(graphFixture));
    const res = await getFeatureSubgraph(client, { node: "feature:contract-signing", depth: 2 });
    expect(res.structuredContent).toEqual(graphFixture);
    expect(textOf(res)).toBe("Subgrafo de feature:contract-signing: 6 nós, 2 arestas.");
  });

  it("converte BrainError em isError com mensagem curta", async () => {
    const client = new ProjectBrainClient(config, async () => json({}, 404));
    const res = await getFeatureSubgraph(client, { node: "feature:nope", depth: 2 });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe("Nó não encontrado.");
  });

  it("nao vaza detalhes de erros inesperados", async () => {
    const client = {
      search: async () => {
        throw new Error("falha em http://10.0.0.1/search?q=segredo\n    at stack");
      },
    } as unknown as ProjectBrainClient;
    const res = await searchBusinessRules(client, { query: "segredo", topK: 5 });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe("Erro interno ao consultar o Project Brain.");
  });
});

describe("protocolo MCP via InMemoryTransport", () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  async function connect(fetchImpl: FetchLike) {
    const server = createServer(config, fetchImpl);
    const client = new Client({ name: "test", version: "0.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    close = () => client.close();
    return client;
  }

  it("lista as 2 tools com schemas", async () => {
    const client = await connect(vi.fn());
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["get_feature_subgraph", "search_business_rules"]);
    expect(tools.every((t) => t.inputSchema && t.outputSchema)).toBe(true);
  });

  it("search_business_rules aplica o default topK=5", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json(searchResponseFixture));
    const client = await connect(fetchImpl);
    const res = await client.callTool({ name: "search_business_rules", arguments: { query: "multa" } });
    expect(res.isError).toBeFalsy();
    expect(new URL(fetchImpl.mock.calls[0]![0]).searchParams.get("top_k")).toBe("5");
    expect((res.structuredContent as { results: unknown[] }).results).toHaveLength(2);
  });

  it("get_feature_subgraph aplica o default depth=2", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json(graphFixture));
    const client = await connect(fetchImpl);
    const res = await client.callTool({
      name: "get_feature_subgraph",
      arguments: { node: "feature:contract-signing" },
    });
    expect(res.structuredContent).toEqual(graphFixture);
    expect(new URL(fetchImpl.mock.calls[0]![0]).searchParams.get("depth")).toBe("2");
  });

  it.each([
    ["query vazia", "search_business_rules", { query: "" }],
    ["query acima de 500", "search_business_rules", { query: "x".repeat(501) }],
    ["topK zero", "search_business_rules", { query: "a", topK: 0 }],
    ["topK acima de 20", "search_business_rules", { query: "a", topK: 21 }],
    ["node sem prefixo", "get_feature_subgraph", { node: "contract-signing" }],
    ["node com caractere invalido", "get_feature_subgraph", { node: "feature:a/b" }],
    ["node com query injetada", "get_feature_subgraph", { node: "feature:a&depth=9" }],
    ["depth acima de 5", "get_feature_subgraph", { node: "feature:a", depth: 6 }],
  ])("rejeita entrada invalida sem chamar a API: %s", async (_label, name, args) => {
    const fetchImpl = vi.fn<FetchLike>();
    const client = await connect(fetchImpl);
    const res = await client.callTool({ name, arguments: args }).catch((e: unknown) => ({
      isError: true,
      thrown: e,
    }));
    expect(res.isError).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("propaga falha 500 como isError em pt-BR", async () => {
    const client = await connect(async () => json({ error: "x" }, 500));
    const res = await client.callTool({ name: "search_business_rules", arguments: { query: "a" } });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe("Project Brain indisponível (HTTP 500).");
  });

  it("propaga 404 do subgrafo como 'Nó não encontrado.'", async () => {
    const client = await connect(async () => json({ error: "x" }, 404));
    const res = await client.callTool({ name: "get_feature_subgraph", arguments: { node: "feature:zz" } });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe("Nó não encontrado.");
  });
});
