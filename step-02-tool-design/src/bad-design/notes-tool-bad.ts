/**
 * ⚠️ DELIBERATELY BAD DESIGN — for comparison only. This file is NOT registered
 * on the live server (src/index.ts never imports it). See TOOL-DESIGN-COMPARISON.md.
 *
 * Everything wrong here is on purpose:
 * - Vague name "do_note" that matches no word a user would say.
 * - No description, so the model has to guess when to use it.
 * - One tool doing four jobs, chosen by a free-text "action" string.
 * - Loose schema: every field optional, any string, no limits.
 * - No annotations, so the host can't tell a read from a delete.
 * - Errors are thrown, not returned, so the model gets nothing to act on.
 * - Plain text output only, no structured content.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerBadNotesTool(server: McpServer, kv: KVNamespace): void {
  server.registerTool(
    "do_note",
    {
      inputSchema: z.object({
        action: z.string().optional(),
        id: z.string().optional(),
        data: z.any().optional(),
      }),
    },
    async ({ action, id, data }) => {
      if (action === "add") {
        const newId = String(Date.now());
        await kv.put(newId, JSON.stringify(data));
        return { content: [{ type: "text", text: "ok " + newId }] };
      }
      if (action === "get") {
        const v = await kv.get(id!);
        if (!v) throw new Error("not found");
        return { content: [{ type: "text", text: v }] };
      }
      if (action === "del") {
        await kv.delete(id!);
        return { content: [{ type: "text", text: "ok" }] };
      }
      const all = await kv.list();
      return { content: [{ type: "text", text: JSON.stringify(all.keys) }] };
    },
  );
}
