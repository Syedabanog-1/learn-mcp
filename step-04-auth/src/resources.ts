import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/server";
import { getNote, listNotes, type Note } from "./notes-store";
import { notesPrefix, type Identity } from "./tenant";

const MAX_LISTED = 100;

/** The note as Markdown: what the host attaches to the conversation. */
function noteAsMarkdown(note: Note): string {
  return `# ${note.title}\n\n- Category: ${note.category}\n- Created: ${note.createdAt}\n- Id: ${note.id}\n\n${note.body}\n`;
}

/**
 * Publishes every note as a resource at note://{id}.
 * Resources are read-only and are picked by the user or the host app (for
 * example "attach this note"), not by the model.
 */
export function registerNoteResources(server: McpServer, kv: KVNamespace, identity: Identity): void {
  const prefix = notesPrefix(identity);
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      // resources/list: one entry per saved note.
      list: async () => {
        const { notes } = await listNotes(kv, prefix, { limit: MAX_LISTED });
        return {
          resources: notes.map((n) => ({
            uri: `note://${n.id}`,
            name: n.title,
            title: n.title,
            description: `${n.category} note from ${n.createdAt}`,
            mimeType: "text/markdown",
          })),
        };
      },
    }),
    {
      title: "Account note",
      description: "One saved account note (title, category, date and full text) as Markdown.",
      mimeType: "text/markdown",
    },
    // resources/read: the note's text.
    async (uri, variables) => {
      const id = String(variables.id ?? "");
      const note = await getNote(kv, prefix, id);
      if (!note) {
        throw new Error(`No note exists at ${uri.href}. List the resources again to see the current notes.`);
      }
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: noteAsMarkdown(note) }] };
    },
  );
}
