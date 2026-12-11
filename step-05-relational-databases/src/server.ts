import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { registerSalesTools } from "./sales-tools";
import type { Identity } from "./tenant";
import { registerAdminTools } from "./tools";

export interface BuildOptions {
  /** Who is calling, resolved from the verified token and the membership table. */
  identity: Identity;
}

/**
 * Builds a brand-new MCP server for ONE request, for ONE signed-in user.
 * Nothing about a request is kept in module scope.
 */
export function buildServer({ identity }: BuildOptions): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-05", version: "0.5.0" });
  registerSalesTools(server, identity);
  registerAdminTools(server, env.AUTH_DB, identity);
  return server;
}
