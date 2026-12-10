import { exports } from "cloudflare:workers";

let nextId = 1;

/** Sends one JSON-RPC request to /mcp and returns the parsed JSON-RPC response. */
export async function callMcp(method: string, params: Record<string, unknown> = {}) {
  const id = nextId++;
  const res = await exports.default.fetch("https://example.com/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await res.text();
  const json = text.trimStart().startsWith("{")
    ? text
    : text.split("\n").find((line) => line.startsWith("data:"))!.slice(5);
  return { status: res.status, body: JSON.parse(json) as any };
}

export async function callTool(name: string, args: Record<string, unknown>) {
  const { body } = await callMcp("tools/call", { name, arguments: args });
  return body;
}

export const textOf = (body: any): string => body.result.content[0].text;
