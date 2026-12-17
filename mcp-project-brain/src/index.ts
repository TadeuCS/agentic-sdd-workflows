#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { createServer } from "./server.js";

try {
  const server = createServer(loadConfig());
  await server.connect(new StdioServerTransport());
} catch (err) {
  // stdout e o canal do protocolo; diagnostico vai para stderr, sem stack.
  console.error(`mcp-project-brain: ${err instanceof Error ? err.message : "falha ao iniciar"}`);
  process.exit(1);
}
