import { createMcpHandler } from "agents/mcp/server";
import { buildServer } from "./tools";

// Created ONCE, when the Worker starts. It holds no request data.
// For every request it calls the factory, which builds a fresh McpServer,
// so no state is ever kept in module scope between requests.
const mcpHandler = createMcpHandler(() => buildServer(), { route: "/mcp" });

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }
    if (url.pathname === "/") {
      return new Response("learn-mcp-step-01: MCP endpoint is at /mcp\n", {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
