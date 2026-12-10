/**
 * Notes storage in Workers KV.
 *
 * Why KV and not memory: Cloudflare runs many copies (isolates) of the Worker
 * and can start or stop them at any time. A note kept in a JavaScript variable
 * would exist only in the copy that created it, so the next call, answered by
 * another copy, would not find it. KV is shared by every copy.
 */

export const NOTE_CATEGORIES = ["call", "meeting", "follow_up", "general"] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];

export interface Note {
  id: string;
  title: string;
  body: string;
  category: NoteCategory;
  createdAt: string; // ISO 8601, UTC
}

/** Small summary kept in KV metadata, so listing never has to read every note. */
export interface NoteSummary {
  id: string;
  title: string;
  category: NoteCategory;
  createdAt: string;
}

const PREFIX = "note:";
const keyFor = (id: string) => `${PREFIX}${id}`;

export async function createNote(
  kv: KVNamespace,
  input: { title: string; body: string; category: NoteCategory },
): Promise<Note> {
  const note: Note = {
    id: crypto.randomUUID(),
    title: input.title,
    body: input.body,
    category: input.category,
    createdAt: new Date().toISOString(),
  };
  const summary: NoteSummary = {
    id: note.id,
    title: note.title,
    category: note.category,
    createdAt: note.createdAt,
  };
  await kv.put(keyFor(note.id), JSON.stringify(note), { metadata: summary });
  return note;
}

export async function getNote(kv: KVNamespace, id: string): Promise<Note | null> {
  return kv.get<Note>(keyFor(id), "json");
}

export async function deleteNote(kv: KVNamespace, id: string): Promise<boolean> {
  const exists = await kv.get(keyFor(id));
  if (exists === null) return false;
  await kv.delete(keyFor(id));
  return true;
}

export async function listNotes(
  kv: KVNamespace,
  opts: { limit: number; cursor?: string; category?: NoteCategory },
): Promise<{ notes: NoteSummary[]; nextCursor: string | null }> {
  const page = await kv.list<NoteSummary>({ prefix: PREFIX, limit: opts.limit, cursor: opts.cursor });
  let notes = page.keys
    .map((k) => k.metadata)
    .filter((m): m is NoteSummary => m !== undefined && m !== null);
  if (opts.category) notes = notes.filter((n) => n.category === opts.category);
  return { notes, nextCursor: page.list_complete ? null : page.cursor };
}
