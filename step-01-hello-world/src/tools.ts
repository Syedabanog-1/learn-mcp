import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * Builds a brand-new MCP server with Step 01's two tools.
 * Called once per request by the handler's factory, so nothing is shared
 * between requests (or between users).
 */
export function buildServer(): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-01", version: "0.1.0" });

  server.registerTool(
    "greet",
    {
      title: "Greet someone",
      description:
        "Say hello to a person by name. Use this when the user asks you to greet, welcome or say hi to someone.",
      inputSchema: z.object({
        name: z.string().trim().min(1).max(100).describe("The name of the person to greet, e.g. \"Gulzar\""),
      }),
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ name }) => ({
      content: [{ type: "text", text: `Hello, ${name}! Welcome to Stockroom.` }],
    }),
  );

  server.registerTool(
    "get_time",
    {
      title: "Get the current time",
      description:
        "Get the current date and time. Use this when the user asks what time or date it is, optionally in a specific city's timezone.",
      inputSchema: z.object({
        timezone: z
          .string()
          .trim()
          .optional()
          .describe("Optional IANA timezone such as \"Asia/Karachi\" or \"Europe/London\". Defaults to UTC."),
      }),
      annotations: { readOnlyHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ timezone }) => {
      const zone = timezone || "UTC";
      let formatted: string;
      try {
        formatted = new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          dateStyle: "full",
          timeStyle: "long",
        }).format(new Date());
      } catch {
        // A bad timezone is the caller's mistake, so return a recoverable tool error
        // the model can read and fix, instead of crashing the request.
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Unknown timezone "${zone}". Use an IANA name such as "Asia/Karachi", "Europe/London" or "America/New_York".`,
            },
          ],
        };
      }
      return { content: [{ type: "text", text: `It is ${formatted} (${zone}).` }] };
    },
  );

  return server;
}
