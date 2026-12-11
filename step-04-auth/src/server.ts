import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { registerPrompts } from "./prompts";
import { registerNoteResources } from "./resources";
import type { Identity } from "./tenant";
import { registerAdminTools, registerNoteTools } from "./tools";

export interface BuildOptions {
  /** Who is calling, resolved from the verified token and the membership table. */
  identity: Identity;
  /** Called after a note is created or deleted. */
  onNotesChanged: () => void;
}

/**
 * Builds a brand-new MCP server for ONE request, for ONE signed-in user.
 * Nothing about a request is kept in module scope.
 */
export function buildServer({ identity, onNotesChanged }: BuildOptions): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-04", version: "0.4.0" });
  registerNoteTools(server, env.NOTES, identity, onNotesChanged);
  registerAdminTools(server, env.AUTH_DB, identity);
  registerNoteResources(server, env.NOTES, identity);
  registerPrompts(server);
  return server;
}
