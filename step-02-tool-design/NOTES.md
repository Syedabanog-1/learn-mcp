# Step 02: Designing Good Tools — Notes

**Live MCP URL:** https://learn-mcp-step-02.syedagulzarbano.workers.dev/mcp

## What I built

Stockroom's account-notes toolset for sales reps ("called Ali at Karachi Foods, wants a price list on Friday"), replacing step 1's demo tools. The notes are stored in **Workers KV** (binding `NOTES`, namespace `learn-mcp-step-02-notes`).

| Tool | Input | Output (`structuredContent`) | Annotations |
| --- | --- | --- | --- |
| `list_notes` | `category?` (enum), `limit` 1–50 (default 20), `cursor?` | `{ notes[], count, nextCursor }` | `readOnlyHint` |
| `get_note` | `id` (UUID) | the full note | `readOnlyHint` |
| `create_note` | `title` 1–120, `body` 1–4000, `category` (default `general`) | the new note with its `id` | not read-only, not destructive |
| `delete_note` | `id` (UUID) | `{ deleted, id }` | `destructiveHint`, `idempotentHint` |

Categories: `call`, `meeting`, `follow_up`, `general`.

## Choices I made

- **KV, not memory.** Cloudflare runs many copies of the Worker and can stop any of them at any time. A note kept in a variable would live only in the copy that created it, so the next call (answered by another copy) wouldn't find it. KV is shared by every copy. KV is eventually consistent (up to about a minute between regions), which is fine for notes; business data moves to Postgres in step 5.
- **Keys `note:<uuid>`**, with a small summary (`id`, `title`, `category`, `createdAt`) in KV metadata, so `list_notes` reads one list call instead of every note.
- **Names in the user's words** (list, get, create, delete + "note"), because claude.ai searches tools by the user's words before showing them to the model.
- **Descriptions say when to use the tool** and what to call first ("if you don't know the id, call list_notes first").
- **Tight schemas**: required fields, length limits, UUID ids, an enum for category, `limit` 1–50. A bad call fails before the tool runs.
- **Structured output + text**: every tool declares an `outputSchema` and returns `structuredContent` plus a short text summary for the model.
- **Annotations**: read tools are `readOnlyHint` so hosts can run them without asking; `delete_note` is `destructiveHint` so Claude and ChatGPT ask the user to confirm first.
- **Recoverable errors**: a missing note returns `isError: true` with the next step ("Call list_notes to see the existing notes and their ids"), never a thrown exception.
- **Stateless**: the MCP handler is created once at module level; a fresh `McpServer` is built for every request. The KV binding comes from `import { env } from "cloudflare:workers"`.
- **Bad vs. good design**: see [`TOOL-DESIGN-COMPARISON.md`](TOOL-DESIGN-COMPARISON.md) and the never-deployed [`src/bad-design/notes-tool-bad.ts`](src/bad-design/notes-tool-bad.ts).

## How to run, test and deploy

```powershell
cd "D:\syeda Gulzar Bano\learn-mcp\learn-mcp\step-02-tool-design"
npm install
npx wrangler kv namespace create learn-mcp-step-02-notes   # once; put the id in wrangler.jsonc
npm run typecheck
npm test               # 9 Vitest tests in the Workers runtime (local KV)
npm run dev            # http://localhost:8787/mcp
npm run deploy
```

## Tests

`test/notes.test.ts` (9 tests): exactly four tools; correct annotations; every tool has a description, input schema and output schema; full create → list → filter → get → delete lifecycle with structured content; category defaults to `general`; missing-id errors point to `list_notes`; bad input (bad UUID, empty title, unknown category, `limit` 500) is rejected; 20 concurrent creates each get their own note.

## Tool-selection prompts (no tool names)

| Prompt | Expected tool |
| --- | --- |
| "Write down that I called Ali at Karachi Foods and he wants the new price list by Friday." | `create_note` |
| "What notes do I have so far?" | `list_notes` |
| "Show me only my follow-up notes." | `list_notes` with `category: follow_up` |
| "What exactly did I write about Karachi Foods?" | `list_notes`, then `get_note` |
| "Remove the Karachi Foods note, it's done." | `list_notes`, then `delete_note` (asks to confirm) |

Results (10 December 2026):

| Prompt | Claude | ChatGPT |
| --- | --- | --- |
| 1. Write down… Karachi Foods | ✅ `create_note`, chose category `call` itself | ✅ `create_note`, category `call` |
| 2. What notes do I have? | ✅ `list_notes` | ✅ `list_notes` |
| 3. Only follow-up notes | ✅ `list_notes` with `category: follow_up` (empty, correctly) | not run |
| 4. What exactly did I write? | ✅ `list_notes`, then `get_note` | ✅ `list_notes`, then `get_note` |
| 5. Remove the note | ✅ asked to confirm first and noticed there were **two** matching notes; did not delete after "no" | ✅ "Confirm permanent deletion" card; `delete_note` not run after I cancelled |

Every tool was picked correctly, and `delete_note` was never run without my confirmation.

**Honest caveat:** in this run I pasted each prompt together with its expected tool (for example `… → create_note`), so the prompts named the tool. They prove each tool works in both clients and that the delete confirmation works, but not fully that the model picks the tool from the user's words alone. A run without the tool names is the stronger test, so I ran one in Claude:

| Prompt (no tool named) | Claude picked |
| --- | --- |
| "Write down that I need to follow up with Sara at Lahore Traders on Monday." | ✅ `create_note`, and chose `category: follow_up` from my words |
| "Which notes are follow-ups?" | ✅ `list_notes` with `category: follow_up`; returned only the Lahore Traders note and filtered out the two `call` notes |

## Screenshots

- `claude.png`: the clean run with no tool names: Claude picks `create_note` (category `follow_up`) and then `list_notes` with the `follow_up` filter. Also `claude-5-delete-confirm.png` (Claude asks to confirm before `delete_note`), `claude-1-create.png`, `claude-2-list.png`, `claude-3-follow-up.png`, `claude-4-get.png`
- `chatgpt.png`: ChatGPT's "Confirm permanent deletion" card for `delete_note` (prompt 5). Also `chatgpt-1-create.png`, `chatgpt-2-list.png`, `chatgpt-4-get.png`, `chatgpt-5-delete-cancelled.png`

## Practice questions

Practice: 1 B, 2 A, 3 C, 4 D, 5 A, 6 B, 7 D, 8 A, 9 C, 10 D, 11 A, 12 C, 13 D, 14 C, 15 B

## Reflection

- **What I learned:** How to design MCP tools backed by Cloudflare Workers KV (`note:<uuid>` keys with metadata summaries) instead of in-memory state, with tight Zod schemas, `outputSchema` / `structuredContent`, tool annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`) and recoverable `isError: true` errors.
- **What was hard and how I got past it:** My first client prompts included the tool names, which didn't prove natural-language tool selection, and deleting had to stay safe when several notes matched. A clean test in Claude with no tool names proved `create_note` and `list_notes` (`follow_up`) are picked from plain words, and `destructiveHint` made both Claude and ChatGPT ask for confirmation before calling `delete_note`.
- **What I will learn next on my own:** In Step 03 (`step-03-resources-and-prompts`), how to expose notes as MCP resources (a `note://{id}` resource template), add a `summarize_notes` prompt, and when to choose a tool, a resource or a prompt.
