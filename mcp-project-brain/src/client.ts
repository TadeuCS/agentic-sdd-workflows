import { z } from "zod";
import type { BrainConfig } from "./config.js";

export const MAX_RESPONSE_BYTES = 1024 * 1024;

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Erro com mensagem curta em pt-BR, segura para devolver ao agente (sem URL, query ou stack). */
export class BrainError extends Error {}

const searchSchema = z.object({
  query: z.string(),
  results: z.array(
    z.object({
      doc_id: z.string(),
      feature_id: z.string(),
      title: z.string(),
      snippet: z.string(),
      score: z.number(),
      citation: z.object({ text: z.string() }),
    }),
  ),
});

const graphSchema = z.object({
  nodes: z.array(z.record(z.string(), z.unknown())),
  edges: z.array(z.record(z.string(), z.unknown())),
});

export interface SearchResult {
  docId: string;
  featureId: string;
  title: string;
  snippet: string;
  score: number;
  citation: string;
}
export interface SearchOutput {
  query: string;
  results: SearchResult[];
}
export type GraphOutput = z.infer<typeof graphSchema>;

export class ProjectBrainClient {
  constructor(
    private readonly config: BrainConfig,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async search(query: string, topK: number): Promise<SearchOutput> {
    const body = await this.get("/search", { q: query, top_k: String(topK) });
    const parsed = searchSchema.safeParse(body);
    if (!parsed.success) throw new BrainError("Resposta inválida do Project Brain.");
    return {
      query: parsed.data.query,
      results: parsed.data.results.map((r) => ({
        docId: r.doc_id,
        featureId: r.feature_id,
        title: r.title,
        snippet: r.snippet,
        score: r.score,
        citation: r.citation.text,
      })),
    };
  }

  async subgraph(node: string, depth: number): Promise<GraphOutput> {
    const body = await this.get(
      "/graph/subgraph",
      { node, depth: String(depth) },
      "Nó não encontrado.",
    );
    const parsed = graphSchema.safeParse(body);
    if (!parsed.success) throw new BrainError("Resposta inválida do Project Brain.");
    return parsed.data;
  }

  private async get(path: string, params: Record<string, string>, notFound?: string): Promise<unknown> {
    const url = new URL(path, this.config.baseUrl);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    // Defesa em profundidade: o host efetivo continua na allowlist mesmo apos montar a URL.
    if (!this.config.allowedHosts.includes(url.hostname.toLowerCase())) {
      throw new BrainError("Host fora da allowlist.");
    }
    let res: Response;
    try {
      res = await this.fetchImpl(url.toString(), {
        method: "GET",
        headers: { accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new BrainError(
        timedOut
          ? "Tempo esgotado ao consultar o Project Brain."
          : "Falha de rede ao consultar o Project Brain.",
      );
    }
    if (res.status === 404 && notFound) throw new BrainError(notFound);
    if (res.status >= 500) {
      throw new BrainError(`Project Brain indisponível (HTTP ${res.status}).`);
    }
    if (!res.ok) {
      throw new BrainError(`Consulta rejeitada pelo Project Brain (HTTP ${res.status}).`);
    }
    const text = await readLimited(res);
    try {
      return JSON.parse(text);
    } catch {
      throw new BrainError("Resposta inválida do Project Brain.");
    }
  }
}

async function readLimited(res: Response): Promise<string> {
  const tooBig = new BrainError("Resposta do Project Brain excede 1 MB.");
  if (Number(res.headers.get("content-length")) > MAX_RESPONSE_BYTES) throw tooBig;
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw tooBig;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
