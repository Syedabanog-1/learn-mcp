import { createMcpHandler } from "@modelcontextprotocol/server";
import { normalizePromptArgs } from "../src/normalize-prompt-args";
import { buildServer } from "../src/server";
import type { Identity } from "../src/tenant";

/** Two companies; Ali and Bilal share one, Sara is in another. */
export const ALI: Identity = { userId: "user-ali", orgId: "org-karachi", role: "admin" };
export const BILAL: Identity = { userId: "user-bilal", orgId: "org-karachi", role: "member" };
export const SARA: Identity = { userId: "user-sara", orgId: "org-lahore", role: "admin" };

let nextId = 1;

/**
 * Sends one JSON-RPC request to a fresh MCP server built for `identity`,
 * exactly as src/index.ts does after the token is verified (prompt arguments
 * are normalised the same way too).
 */
export async function callMcp(method: string, params: Record<string, unknown> = {}, identity: Identity = ALI) {
  const handler = createMcpHandler(() => buildServer({ identity, onNotesChanged: () => {} }));
  const request = new Request("https://example.com/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
  const res = await handler.fetch(await normalizePromptArgs(request));
  const text = await res.text();
  const json = text.trimStart().startsWith("{")
    ? text
    : text.split("\n").find((line) => line.startsWith("data:"))!.slice(5);
  return { status: res.status, body: JSON.parse(json) as any };
}

export async function callTool(name: string, args: Record<string, unknown>, identity: Identity = ALI) {
  const { body } = await callMcp("tools/call", { name, arguments: args }, identity);
  return body;
}

export const textOf = (body: any): string => body.result.content[0].text;
