import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BrainError, MAX_RESPONSE_BYTES, ProjectBrainClient, type FetchLike } from "../src/client.js";
import { loadConfig } from "../src/config.js";
import { graphFixture, searchResponseFixture } from "./fixtures/brain.js";

const config = loadConfig({});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function clientWith(fetchImpl: FetchLike) {
  return new ProjectBrainClient(config, fetchImpl);
}
async function messageOf(promise: Promise<unknown>): Promise<string> {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(BrainError);
  return (err as BrainError).message;
}

describe("ProjectBrainClient.search", () => {
  it("chama GET /search com q e top_k e mapeia snake_case para camelCase", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json(searchResponseFixture));
    const out = await clientWith(fetchImpl).search("multa enterprise", 3);
    const calledUrl = new URL(fetchImpl.mock.calls[0]![0]);
    expect(calledUrl.pathname).toBe("/search");
    expect(calledUrl.searchParams.get("q")).toBe("multa enterprise");
    expect(calledUrl.searchParams.get("top_k")).toBe("3");
    expect(out.results[0]).toEqual({
      docId: "rule:CS-PENALTY-ENTERPRISE",
      featureId: "contract-signing",
      title: "Multa por cancelamento enterprise",
      snippet: "Cancelamento antes de 12 meses gera multa de 20%.",
      score: 0.91,
      citation:
        "[domain/features/contract-signing/rules.yaml | rule=CS-PENALTY-ENTERPRISE | v1.2.0]",
    });
  });

  it("recusa resposta com formato inesperado", async () => {
    const msg = await messageOf(clientWith(async () => json({ query: "x" })).search("x", 5));
    expect(msg).toBe("Resposta inválida do Project Brain.");
  });
});

describe("ProjectBrainClient.subgraph", () => {
  it("repassa nodes e edges exatamente como o Projeto 3 devolve", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json(graphFixture));
    const out = await clientWith(fetchImpl).subgraph("feature:contract-signing", 2);
    expect(out).toEqual(graphFixture);
    const calledUrl = new URL(fetchImpl.mock.calls[0]![0]);
    expect(calledUrl.pathname).toBe("/graph/subgraph");
    expect(calledUrl.searchParams.get("node")).toBe("feature:contract-signing");
    expect(calledUrl.searchParams.get("depth")).toBe("2");
  });

  it("traduz 404 para 'Nó não encontrado.'", async () => {
    const msg = await messageOf(
      clientWith(async () => json({ error: "x" }, 404)).subgraph("feature:nope", 2),
    );
    expect(msg).toBe("Nó não encontrado.");
  });

  it("recusa grafo sem edges", async () => {
    const msg = await messageOf(clientWith(async () => json({ nodes: [] })).subgraph("a:b", 1));
    expect(msg).toBe("Resposta inválida do Project Brain.");
  });
});

describe("ProjectBrainClient falhas", () => {
  it("mapeia 500 para indisponivel, sem expor URL nem query", async () => {
    const msg = await messageOf(
      clientWith(async () => json({ error: "boom" }, 500)).search("segredo-na-query", 5),
    );
    expect(msg).toBe("Project Brain indisponível (HTTP 500).");
    expect(msg).not.toContain("segredo");
    expect(msg).not.toContain("127.0.0.1");
  });

  it("mapeia 400 para consulta rejeitada", async () => {
    const msg = await messageOf(clientWith(async () => json({ error: "bad" }, 400)).search("x", 5));
    expect(msg).toBe("Consulta rejeitada pelo Project Brain (HTTP 400).");
  });

  it("404 em /search nao vira 'nó não encontrado'", async () => {
    const msg = await messageOf(clientWith(async () => json({}, 404)).search("x", 5));
    expect(msg).toBe("Consulta rejeitada pelo Project Brain (HTTP 404).");
  });

  it("mapeia TimeoutError para tempo esgotado", async () => {
    const timeout = Object.assign(new Error("t"), { name: "TimeoutError" });
    const msg = await messageOf(
      clientWith(async () => Promise.reject(timeout)).search("x", 5),
    );
    expect(msg).toBe("Tempo esgotado ao consultar o Project Brain.");
  });

  it("mapeia erro de rede generico sem vazar a causa", async () => {
    const msg = await messageOf(
      clientWith(async () => Promise.reject(new Error("ECONNREFUSED 10.0.0.1"))).search("x", 5),
    );
    expect(msg).toBe("Falha de rede ao consultar o Project Brain.");
  });

  it("mapeia rejeicao nao-Error para falha de rede", async () => {
    const msg = await messageOf(clientWith(async () => Promise.reject("str")).search("x", 5));
    expect(msg).toBe("Falha de rede ao consultar o Project Brain.");
  });

  it("recusa JSON invalido", async () => {
    const msg = await messageOf(clientWith(async () => new Response("<html>")).search("x", 5));
    expect(msg).toBe("Resposta inválida do Project Brain.");
  });

  it("recusa corpo vazio como JSON invalido", async () => {
    const msg = await messageOf(
      clientWith(async () => new Response(null, { status: 200 })).search("x", 5),
    );
    expect(msg).toBe("Resposta inválida do Project Brain.");
  });

  it("recusa resposta grande declarada em content-length", async () => {
    const res = new Response("{}", { headers: { "content-length": String(MAX_RESPONSE_BYTES + 1) } });
    const msg = await messageOf(clientWith(async () => res).search("x", 5));
    expect(msg).toBe("Resposta do Project Brain excede 1 MB.");
  });

  it("recusa resposta grande em streaming sem content-length", async () => {
    const chunk = new Uint8Array(MAX_RESPONSE_BYTES / 2 + 1);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(chunk);
      },
    });
    const msg = await messageOf(clientWith(async () => new Response(stream)).search("x", 5));
    expect(msg).toBe("Resposta do Project Brain excede 1 MB.");
  });

  it("revalida a allowlist sobre a URL final (config adulterada)", async () => {
    const tampered = {
      ...config,
      baseUrl: new URL("http://evil.example/"),
    };
    const fetchImpl = vi.fn<FetchLike>();
    const msg = await messageOf(new ProjectBrainClient(tampered, fetchImpl).search("x", 5));
    expect(msg).toBe("Host fora da allowlist.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("desliga redirects e define timeout no fetch", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => json(searchResponseFixture));
    await clientWith(fetchImpl).search("x", 5);
    const init = fetchImpl.mock.calls[0]![1]!;
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("ProjectBrainClient com servidor HTTP real efemero", () => {
  let server: Server;
  let base: URL;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url?.startsWith("/search")) {
        res.writeHead(302, { location: "http://169.254.169.254/latest" }).end();
      } else {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(graphFixture));
      }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("busca o subgrafo via fetch real", async () => {
    const client = new ProjectBrainClient({ ...config, baseUrl: base });
    expect(await client.subgraph("feature:x", 1)).toEqual(graphFixture);
  });

  it("nao segue redirect para fora da allowlist (SSRF)", async () => {
    const client = new ProjectBrainClient({ ...config, baseUrl: base });
    const msg = await messageOf(client.search("x", 5));
    expect(msg).toBe("Falha de rede ao consultar o Project Brain.");
  });
});
