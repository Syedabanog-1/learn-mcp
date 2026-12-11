import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { NOTE_CATEGORIES, createNote, deleteNote, getNote, listNotes } from "./notes-store";
import { companyMembers, notesPrefix, type Identity } from "./tenant";

// ---------- Shared schemas ----------

const NoteId = z
  .uuid()
  .describe("The note's id, exactly as returned by list_notes or create_note (a UUID).");

export const Category = z
  .enum(NOTE_CATEGORIES)
  .describe('Kind of note: "call", "meeting", "follow_up" or "general".');

const NoteShape = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  category: Category,
  createdAt: z.string().describe("When the note was created, ISO 8601 in UTC."),
});

const SummaryShape = z.object({
  id: z.string(),
  title: z.string(),
  category: Category,
  createdAt: z.string(),
});

// ---------- Helpers ----------

/** A recoverable tool error: the model reads the message and can fix its next call. */
function toolError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

// ---------- Tools ----------

/**
 * Registers the four notes tools. `onNotesChanged` is called after a note is
 * created or deleted, so the resource list can tell clients it changed.
 */
export function registerNoteTools(
  server: McpServer,
  kv: KVNamespace,
  identity: Identity,
  onNotesChanged: () => void,
): void {
  // The caller's own key space. It comes from the verified token, never from tool input.
  const prefix = notesPrefix(identity);


  server.registerTool(
    "list_notes",
    {
      title: "List account notes",
      description:
        "List your saved account notes (newest first is not guaranteed), showing each note's id, title, category and date. " +
        "Use this to see what notes exist, to find a note's id before reading or deleting it, or to filter notes by category. " +
        "Returns titles only; call get_note for the full text.",
      inputSchema: z.object({
        category: Category.optional().describe("Only return notes of this kind. Leave out to list every kind."),
        limit: z.number().int().min(1).max(50).default(20).describe("How many notes to return, 1 to 50. Default 20."),
        cursor: z
          .string()
          .max(512)
          .optional()
          .describe("Pass nextCursor from a previous list_notes result to get the next page."),
      }),
      outputSchema: z.object({
        notes: z.array(SummaryShape),
        count: z.number().int(),
        nextCursor: z.string().nullable().describe("Pass to list_notes to get more; null when there are no more."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ category, limit, cursor }) => {
      const { notes, nextCursor } = await listNotes(kv, prefix, { limit, cursor, category });
      const lines = notes.map((n) => `- ${n.title} [${n.category}] (id: ${n.id})`);
      const text =
        notes.length === 0
          ? category
            ? `No "${category}" notes found.`
            : "No notes saved yet. Use create_note to add one."
          : `${notes.length} note(s):\n${lines.join("\n")}${nextCursor ? "\nMore notes exist: call list_notes again with the nextCursor." : ""}`;
      return {
        content: [{ type: "text", text }],
        structuredContent: { notes, count: notes.length, nextCursor },
      };
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Read an account note",
      description:
        "Read the full text of one account note by its id. Use this when the user wants the details of a specific note. " +
        "If you don't know the id, call list_notes first.",
      inputSchema: z.object({ id: NoteId }),
      outputSchema: NoteShape,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      const note = await getNote(kv, prefix, id);
      if (!note) {
        return toolError(`No note has the id "${id}". Call list_notes to see the existing notes and their ids.`);
      }
      return {
        content: [{ type: "text", text: `${note.title} [${note.category}], ${note.createdAt}\n\n${note.body}` }],
        structuredContent: { ...note },
      };
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Save a new account note",
      description:
        "Save a new account note, for example after a call or meeting with a customer " +
        '("called Ali at Karachi Foods, wants a price list on Friday"). ' +
        "Use this when the user asks you to note, record, write down or remember something. Returns the new note with its id.",
      inputSchema: z.object({
        title: z.string().trim().min(1).max(120).describe('Short title, e.g. "Karachi Foods: price list by Friday". 1 to 120 characters.'),
        body: z.string().trim().min(1).max(4000).describe("The full note text. 1 to 4000 characters."),
        category: Category.default("general"),
      }),
      outputSchema: NoteShape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ title, body, category }) => {
      const note = await createNote(kv, prefix, { title, body, category });
      onNotesChanged();
      return {
        content: [{ type: "text", text: `Saved note "${note.title}" [${note.category}] with id ${note.id}.` }],
        structuredContent: { ...note },
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete an account note",
      description:
        "Permanently delete one account note by its id. This cannot be undone. " +
        "Use this only when the user clearly asks to delete or remove a note; if you don't know the id, call list_notes first.",
      inputSchema: z.object({ id: NoteId }),
      outputSchema: z.object({ deleted: z.boolean(), id: z.string() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ id }) => {
      const deleted = await deleteNote(kv, prefix, id);
      if (!deleted) {
        return toolError(
          `No note has the id "${id}", so nothing was deleted. Call list_notes to check the ids of the existing notes.`,
        );
      }
      onNotesChanged();
      return {
        content: [{ type: "text", text: `Deleted note ${id}.` }],
        structuredContent: { deleted: true, id },
      };
    },
  );
}

/**
 * Admin-only: lists the people in the caller's company. The role is checked
 * here, on every call, from the membership table (not from the token).
 */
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
