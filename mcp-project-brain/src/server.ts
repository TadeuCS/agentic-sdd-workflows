import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ProjectBrainClient, type FetchLike } from "./client.js";
import type { BrainConfig } from "./config.js";
import { registerTools } from "./tools.js";

export function createServer(config: BrainConfig, fetchImpl?: FetchLike): McpServer {
  const server = new McpServer({ name: "mcp-project-brain", version: "1.0.0" });
  registerTools(server, new ProjectBrainClient(config, fetchImpl));
  return server;
}
