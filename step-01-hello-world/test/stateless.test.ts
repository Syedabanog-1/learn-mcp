import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// Every MCP request is plain JSON-RPC over HTTP POST to /mcp.
async function callMcp(
  method: string,
  params: Record<string, unknown>,
  id: number,
  extraHeaders: Record<string, string> = {},
) {
  const res = await exports.default.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...extraHeaders,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await res.text();
  // The handler may answer as plain JSON or as one Server-Sent Event.
  const json = text.trimStart().startsWith("{")
    ? text
    : text.split("\n").find((line) => line.startsWith("data:"))!.slice(5);
  return { status: res.status, body: JSON.parse(json) };
}

function textOf(body: any): string {
  return body.result.content[0].text as string;
}

// A 2026-07-28 request carries its protocol version and client details in _meta,
// because the spec has no initialize handshake and no sessions.
const MODERN_META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

describe("step-01 MCP server", () => {
  it("answers server/discover on the 2026-07-28 protocol, with no handshake", async () => {
    const { status, body } = await callMcp("server/discover", { _meta: MODERN_META }, 0, {
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "server/discover",
    });
    expect(status).toBe(200);
    expect(body.result.supportedVersions).toContain("2026-07-28");
    expect(body.result.capabilities.tools).toBeDefined();
  });

  it("lists exactly the greet and get_time tools", async () => {
    const { status, body } = await callMcp("tools/list", {}, 1);
    expect(status).toBe(200);
    const names = body.result.tools.map((t: { name: string }) => t.name).sort();
    expect(names).toEqual(["get_time", "greet"]);
  });

  it("keeps no state between requests: 20 concurrent greets each get their own name", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `User-${i + 1}`);
    const results = await Promise.all(
      names.map((name, i) => callMcp("tools/call", { name: "greet", arguments: { name } }, 100 + i)),
    );
    results.forEach(({ status, body }, i) => {
      expect(status).toBe(200);
      expect(body.id).toBe(100 + i);
      expect(textOf(body)).toBe(`Hello, ${names[i]}! Welcome to Stockroom.`);
    });
  });

  it("get_time answers in the requested timezone", async () => {
    const { body } = await callMcp("tools/call", { name: "get_time", arguments: { timezone: "Asia/Karachi" } }, 2);
    expect(body.result.isError).toBeFalsy();
    expect(textOf(body)).toContain("(Asia/Karachi)");
  });

  it("get_time returns a recoverable error for an unknown timezone", async () => {
    const { body } = await callMcp("tools/call", { name: "get_time", arguments: { timezone: "Mars/Olympus" } }, 3);
    expect(body.result.isError).toBe(true);
    expect(textOf(body)).toContain("Unknown timezone");
  });

  it("rejects a greet call with an empty name", async () => {
    const { body } = await callMcp("tools/call", { name: "greet", arguments: { name: "" } }, 4);
    // Either a JSON-RPC error or a tool error result; never a greeting.
    const failed = body.error !== undefined || body.result?.isError === true;
    expect(failed).toBe(true);
  });
});
