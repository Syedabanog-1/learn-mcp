import { createMcpHandler } from "agents/mcp/server";
import { normalizePromptArgs } from "./normalize-prompt-args";
import { buildServer } from "./server";

// Created ONCE, when the Worker starts. It holds no request data.
// For every request it calls the factory, which builds a fresh McpServer.
// When a note is created or deleted, the server tells the handler, and the
// handler sends notifications/resources/list_changed to every client holding
// a subscriptions/listen stream open on THIS handler (in this isolate).
const mcpHandler = createMcpHandler(
  () => buildServer({ onNotesChanged: () => mcpHandler.notify.resourcesChanged() }),
  { route: "/mcp" },
);

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      return mcpHandler(await normalizePromptArgs(request), env, ctx);
    }
    if (url.pathname === "/") {
      return new Response("learn-mcp-step-03: MCP endpoint is at /mcp\n", {
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
