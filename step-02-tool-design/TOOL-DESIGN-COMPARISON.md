# Tool design: bad vs. good

The bad version is in [`src/bad-design/notes-tool-bad.ts`](src/bad-design/notes-tool-bad.ts) (never deployed). The good version is the four tools in [`src/tools.ts`](src/tools.ts).

| | Bad: `do_note` | Good: `list_notes`, `get_note`, `create_note`, `delete_note` |
| --- | --- | --- |
| **Name** | `do_note`: no user ever says "do". Clients that search tools by the user's words (claude.ai loads connector tools on demand) may never show it to the model. | Verb + noun in the user's own words: list, get (read), create (save), delete. |
| **Description** | None. The model must guess what it does and when. | Says what it does, **when to use it**, and what to call first ("if you don't know the id, call list_notes first"). |
| **Granularity** | One tool, four jobs, picked by a free-text `action` string the model has to invent (`"add"`? `"create"`? `"new"`?). | One tool per job, so choosing the tool *is* choosing the action. |
| **Input schema** | Every field optional, `data: any`, no limits. Invalid calls run and fail somewhere deep, or worse, succeed with junk. | Required fields, string limits (title 1–120, body 1–4000), `id` must be a UUID, `category` is an enum, `limit` 1–50. Bad calls fail early with a clear message. |
| **Output** | Plain text like `ok 1765370000`. | Short text summary **plus** `structuredContent` that matches a declared `outputSchema`, so the model and later UIs (step 9) can use the fields. |
| **Annotations** | None. The host can't tell a read from a delete, so it either asks for approval every time or never. | `readOnlyHint` on list/get (no approval needed), `destructiveHint` on delete (hosts ask the user to confirm). |
| **Errors** | `throw new Error("not found")`: the model sees a generic failure and can't recover. | `isError: true` with a next step: *"No note has the id … Call list_notes to see the existing notes and their ids."* |
| **Storage keys** | Bare `Date.now()` keys: two notes created in the same millisecond overwrite each other. | `note:<uuid>` keys, with a summary in KV metadata so listing never reads every note. |

## Why the good version gets called correctly more often

The model never sees our code. It sees only each tool's **name, description and input schema**, and it chooses from those. A name in the user's words gets the tool found; a description that says *when* to use it gets it chosen over its neighbours; a tight schema stops a wrong call before it does damage; and an error that names the next step turns a failure into a second, correct call instead of a dead end.
