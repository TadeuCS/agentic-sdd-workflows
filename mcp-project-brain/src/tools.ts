import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { BrainError, type ProjectBrainClient } from "./client.js";

const NODE_PATTERN = /^[a-z_]+:[A-Za-z0-9._-]+$/;

export const searchInput = {
  query: z.string().min(1).max(500).describe("Texto da busca sobre regras de negócio."),
  topK: z.number().int().min(1).max(20).default(5).describe("Quantidade de resultados (1-20)."),
};

export const subgraphInput = {
  node: z.string().regex(NODE_PATTERN).describe('Id do nó, ex.: "feature:contract-signing".'),
  depth: z.number().int().min(1).max(5).default(2).describe("Profundidade do subgrafo (1-5)."),
};

const searchOutput = {
  query: z.string(),
  results: z.array(
    z.object({
      docId: z.string(),
      featureId: z.string(),
      title: z.string(),
      snippet: z.string(),
      score: z.number(),
      citation: z.string(),
    }),
  ),
};

const subgraphOutput = {
  nodes: z.array(z.record(z.string(), z.unknown())),
  edges: z.array(z.record(z.string(), z.unknown())),
};

function failure(err: unknown): CallToolResult {
  // Mensagens nao-BrainError nunca vazam: podem conter URL, query ou stack.
  const text = err instanceof BrainError ? err.message : "Erro interno ao consultar o Project Brain.";
  return { isError: true, content: [{ type: "text", text }] };
}

export async function searchBusinessRules(
  client: ProjectBrainClient,
  input: { query: string; topK: number },
): Promise<CallToolResult> {
  try {
    const out = await client.search(input.query, input.topK);
    const lines = out.results.map((r, i) => `${i + 1}. ${r.title} ${r.citation}`);
    const text = lines.length ? lines.join("\n") : "Nenhuma regra encontrada.";
    return { content: [{ type: "text", text }], structuredContent: out as unknown as Record<string, unknown> };
  } catch (err) {
    return failure(err);
  }
}

export async function getFeatureSubgraph(
  client: ProjectBrainClient,
  input: { node: string; depth: number },
): Promise<CallToolResult> {
  try {
    const out = await client.subgraph(input.node, input.depth);
    const text = `Subgrafo de ${input.node}: ${out.nodes.length} nós, ${out.edges.length} arestas.`;
    return { content: [{ type: "text", text }], structuredContent: out };
  } catch (err) {
    return failure(err);
  }
}

export function registerTools(server: McpServer, client: ProjectBrainClient): void {
  server.registerTool(
    "search_business_rules",
    {
      description: "Busca híbrida de regras de negócio (com citação da fonte) no Project Brain.",
      inputSchema: searchInput,
      outputSchema: searchOutput,
    },
    (input) => searchBusinessRules(client, input),
  );
  server.registerTool(
    "get_feature_subgraph",
    {
      description: "Subgrafo de conhecimento (regras, serviços, tabelas, filas) a partir de um nó.",
      inputSchema: subgraphInput,
      outputSchema: subgraphOutput,
    },
    (input) => getFeatureSubgraph(client, input),
  );
}
