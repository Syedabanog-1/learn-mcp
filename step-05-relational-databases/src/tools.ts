import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { companyMembers, type Identity } from "./tenant";

// ---------- Helpers ----------

/** A recoverable tool error: the model reads the message and can fix its next call. */
export function toolError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

// ---------- Admin tools ----------

export function registerAdminTools(server: McpServer, db: D1Database, identity: Identity): void {
  server.registerTool(
    "list_company_members",
    {
      title: "List the people in my company",
      description:
        "List everyone in your company with their role (admin or member). Only company admins may use this; " +
        "use it when an admin asks who is in the company or who has which role.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        members: z.array(z.object({ name: z.string(), email: z.string(), role: z.string(), joinedAt: z.string() })),
        count: z.number().int(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      if (identity.role !== "admin") {
        return toolError(
          "403 Forbidden: only company admins can list members. Your role is member. Ask an admin of your company if you need this list.",
        );
      }
      const members = await companyMembers(db, identity.orgId);
      const lines = members.map((m) => `- ${m.name} <${m.email}> (${m.role})`);
      return {
        content: [{ type: "text", text: `${members.length} member(s):\n${lines.join("\n")}` }],
        structuredContent: { members, count: members.length },
      };
    },
  );
}
