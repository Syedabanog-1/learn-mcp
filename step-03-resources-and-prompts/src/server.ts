import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { registerPrompts } from "./prompts";
import { registerNoteResources } from "./resources";
import { registerNoteTools } from "./tools";

export interface BuildOptions {
  /** Called after a note is created or deleted. */
  onNotesChanged: () => void;
}

/**
 * Builds a brand-new MCP server for ONE request, with all three primitives:
 * tools (the model picks), resources (the app or user picks) and a prompt
 * (the user picks). Nothing about a request is kept in module scope.
 */
export function buildServer(options: BuildOptions): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-03", version: "0.3.0" });
  const kv = env.NOTES;
  registerNoteTools(server, kv, options.onNotesChanged);
  registerNoteResources(server, kv);
  registerPrompts(server);
  return server;
}
