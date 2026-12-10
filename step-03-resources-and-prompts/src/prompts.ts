import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { NOTE_CATEGORIES } from "./notes-store";

/**
 * One prompt: a ready-made message a PERSON picks (for example from a slash
 * menu) to start a task. It does no work itself; it tells the model how to use
 * the notes tools and resources.
 */
export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize my account notes",
      description:
        "Summarize the saved account notes, optionally only one kind (tag): call, meeting, follow_up or general.",
      argsSchema: z.object({
        // Clients send prompt arguments as text, and Claude sends "" when the
        // field is left empty, so an empty string must mean "all notes".
        tag: z
          .union([z.enum(NOTE_CATEGORIES), z.literal("")])
          .optional()
          .describe('Only summarize notes of this kind: "call", "meeting", "follow_up" or "general". Leave empty for all notes.'),
      }),
    },
    ({ tag: rawTag }) => {
      const tag = rawTag === "" ? undefined : rawTag;
      const scope = tag ? `my "${tag}" notes` : "all my account notes";
      const listStep = tag
        ? `Call the list_notes tool with category "${tag}" (follow nextCursor until there are no more pages).`
        : "Call the list_notes tool (follow nextCursor until there are no more pages).";
      return {
        description: `Summary of ${scope}`,
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text: [
                `Please summarize ${scope} for a sales manager.`,
                "",
                `1. ${listStep}`,
                "2. Read each note's full text with get_note, or from its note://{id} resource if it is already attached.",
                "3. Group the notes by customer account. For each account give one or two lines on what happened.",
                "4. Then list every open follow-up or promise with its date, if the note has one.",
                "",
                "Only use what the notes say. If there are no notes, say so and suggest create_note.",
              ].join("\n"),
            },
          },
        ],
      };
    },
  );
}
