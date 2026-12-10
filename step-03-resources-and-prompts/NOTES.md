# Step 03: Resources and Prompts — Notes

**Live MCP URL:** https://learn-mcp-step-03.syedagulzarbano.workers.dev/mcp

## What I built

The step 2 notes server (own Worker `learn-mcp-step-03`, own KV namespace `learn-mcp-step-03-notes`), now offering the same notes all three MCP ways:

| Primitive | What | Who picks it |
| --- | --- | --- |
| **Tools** | `list_notes`, `get_note`, `create_note`, `delete_note` (unchanged from step 2) | The **model** |
| **Resources** | Every note at `note://{id}` (a resource template). `resources/list` lists them, `resources/read` returns the note as Markdown | The **app or user** ("attach this note") |
| **Prompt** | `summarize_notes`, with an optional `tag` (`call`, `meeting`, `follow_up`, `general`) | The **user** (for example from a slash menu) |

When a note is created or deleted, the server sends `notifications/resources/list_changed`.

## Files

| File | Purpose |
| --- | --- |
| `src/index.ts` | Handler created once; wires `onNotesChanged` to `mcpHandler.notify.resourcesChanged()` |
| `src/server.ts` | `buildServer()`: a fresh `McpServer` per request with tools, resources and the prompt |
| `src/tools.ts` | The four notes tools; call `onNotesChanged()` after create and delete |
| `src/resources.ts` | The `note://{id}` resource template (list + read) |
| `src/prompts.ts` | The `summarize_notes` prompt |
| `src/notes-store.ts` | KV storage (unchanged) |
| `demo/listen.json`, `demo/create-note.json` | Request bodies for the notification demo below |

## Tool, resource or prompt? (review of every feature)

| Feature | Is a… | Why |
| --- | --- | --- |
| Create / delete a note | **Tool** | It changes data, so the model must call it as an action, and the host can ask for confirmation (`destructiveHint` on delete). A resource is read-only and can't do this. |
| Find notes (`list_notes`, filter by category) | **Tool** | The model needs to search and filter by itself mid-conversation, with arguments. |
| Read one note | **Tool and resource** | `get_note` lets the model fetch a note on its own; `note://{id}` lets the user attach a specific note to the chat without asking the model. Same data, different controller. |
| "Summarize my notes" | **Prompt** | It's a repeatable *request* a person starts, not data and not an action. It just writes good instructions that use the tools. |

**Anything to move?** No. One possible change for later: `summarize_notes` could become a **skill** (step 10), because skills load when the model needs them and work in more clients than prompts do.

## Why the notification only reaches some clients (and why that's fine)

`mcpHandler.notify.resourcesChanged()` sends the notification to clients that are holding a `subscriptions/listen` stream **open on the same handler, in the same Worker isolate**. A Worker runs as many isolates in many places, with no shared memory, so a client listening on isolate A won't hear about a note created through isolate B. That's fine for this step because the notification is only a hint ("the list may have changed, ask again"). The notes themselves are in KV, so any client that calls `resources/list` again always gets the right list. Delivering every notification to every listener needs a shared bus, such as a Durable Object (step 11).

**Watching it arrive (two terminals, against `npm run dev` on port 8787):**

```powershell
# Terminal 1: hold a listen stream open
cd "D:\syeda Gulzar Bano\learn-mcp\learn-mcp\step-03-resources-and-prompts"
curl.exe -N -X POST http://localhost:8787/mcp -H "content-type: application/json" -H "accept: application/json, text/event-stream" -H "MCP-Protocol-Version: 2026-07-28" -H "Mcp-Method: subscriptions/listen" --data "@demo/listen.json"

# Terminal 2: create a note while the stream is open
cd "D:\syeda Gulzar Bano\learn-mcp\learn-mcp\step-03-resources-and-prompts"
curl.exe -X POST http://localhost:8787/mcp -H "content-type: application/json" -H "accept: application/json, text/event-stream" -H "MCP-Protocol-Version: 2026-07-28" -H "Mcp-Method: tools/call" -H "Mcp-Name: create_note" --data "@demo/create-note.json"
```

Terminal 1 first shows `notifications/subscriptions/acknowledged`, then `notifications/resources/list_changed` as soon as terminal 2 creates the note.

## Why MCP prompts are rarely used today, and how a skill differs

Prompts are still in the spec and not deprecated, but few servers ship them. A prompt only helps if the **user** knows it exists and picks it from a menu, and clients show prompts differently (or not at all), so a prompt often goes unused. A **skill served over MCP** (step 10) is know-how the **model** loads by itself **when a task needs it**: the client sees a short description up front and pulls in the full instructions only when they're relevant. Nobody has to remember a slash command, and the same skill works across clients that support skills, so it reaches far more users.

## How to run, test and deploy

```powershell
cd "D:\syeda Gulzar Bano\learn-mcp\learn-mcp\step-03-resources-and-prompts"
npx wrangler kv namespace create learn-mcp-step-03-notes   # once; answer N to "add it on your behalf"
npm install
npm test               # 20 Vitest tests
npm run dev            # http://localhost:8787/mcp
npm run deploy
```

## Tests

20 tests in 2 files. `test/notes.test.ts` (9, from step 2) covers the tools. `test/resources-prompts.test.ts` (11) checks:
- the `note://{id}` template is advertised;
- a new note appears in `resources/list` and `resources/read` returns its Markdown;
- reading a missing note returns an error, not a crash;
- `summarize_notes` is listed with an optional `tag`;
- the prompt text uses `list_notes` (filtered by the tag), `get_note` and `note://{id}`, and works without a tag;
- an empty, null or blank tag means all notes, `" call "` is trimmed, and an unknown tag is rejected with a clear message;
- `onNotesChanged` fires on create and delete but not on reads. The live stream itself is shown with the curl demo above, because inside Vitest one request can't read a stream written by another.

## A bug I found in Claude and fixed

Claude showed `summarize_notes` with an **Enter prompt inputs** form, but **Add prompt** failed ("Failed to attach prompt") when I left the tag empty. I reproduced it: Claude sends `tag: ""` for an empty field, and my schema only accepted `call`, `meeting`, `follow_up` or `general`, so the server answered `-32602 Invalid arguments … tag: Invalid option`. Fix, in two parts:
1. `src/prompts.ts`: the tag also accepts `""`, which means all notes.
2. `src/normalize-prompt-args.ts`: before a `prompts/get` reaches the MCP handler, null or blank arguments are dropped and the rest are trimmed. A `null` was rejected by the SDK (prompt arguments must be strings) before my prompt code even ran. It also logs the prompt name and arguments, so `npx wrangler tail` shows what a client really sent.

Four new tests cover `""`, `null`, spaces and `" call "`. After the fix, **Add prompt** worked in Claude. Lesson: prompt arguments arrive as text from many different clients, so the server must accept an empty optional field in every form.

## How each client shows resources and prompts (tested 10 December 2026)

| Client | Resources (`note://{id}`) | Prompt (`summarize_notes`) |
| --- | --- | --- |
| **MCP Inspector 2.18** (live URL) | ✅ Resources tab lists the note under **URIs (1)** and the **Account note** template under **Templates (1)**; opening it shows the Markdown via `resources/read` | ✅ Prompts tab lists **Summarize my account notes** with its optional `tag`; **Get Prompt** with `tag: call` returns the full message |
| **Claude** | ✅ Claude **listed the resources** ("listed resources") and read the note's text from them | ✅ Claude shows `summarize_notes` with an **Enter prompt inputs** form (tag). After my fix (see above), **Add prompt** worked: with `tag: call` Claude followed the prompt (grouped by account, then open follow-ups with dates). Before that, typing "summarize notes" by hand made Claude use the `list_notes` tool instead |
| **ChatGPT** | ⚠️ ChatGPT answered with the `list_notes` and `get_note` **tools**; it didn't show the note as an attachable resource | ⚠️ Asked to summarize, ChatGPT used the `list_notes` and `get_note` **tools**; it didn't offer the `summarize_notes` prompt |

When I tested in Claude, my Step 02 connector was also switched on, so Claude answered from both servers. For a clean test, only the step 03 connector should be on.

**What this shows:** the server publishes the resource and the prompt correctly (proven in the Inspector against the live URL), but in everyday use both chat clients reach for **tools**. The model picks tools by itself, while a prompt waits for the user to find and pick it. This matches why MCP prompts are rarely used today, and why step 10 moves reusable know-how to skills.

## Screenshots

- `claude.png`: Claude running the `summarize_notes` prompt (`tag: call`): summary by account, then open follow-ups with dates
- `claude-4-resources-listed.png`: Claude listing the step 03 resources and finding the Karachi Foods note. Also `claude-2-note-question.png` and `claude-3-summary-via-tools.png`
- `inspector-resource.png`: MCP Inspector (live URL) reading `note://adedae93-…` as Markdown
- `inspector-prompt.png`: MCP Inspector (live URL) running `summarize_notes` with `tag: call`
- `chatgpt.png`: ChatGPT retrieving the same note (with tools). Also `chatgpt-2-note-question.png`

## Practice questions

Practice: 1 D, 2 A, 3 B, 4 C, 5 D, 6 A, 7 B, 8 C, 9 D, 10 B, 11 C, 12 B, 13 A, 14 D, 15 A

## Reflection

- **What I learned:** An MCP server offers three primitives, and the difference is who controls them: tools are picked by the model, resources (`note://{id}`) are attached by the app or user, and prompts (`summarize_notes`) are picked by the user, so the same notes can be reached all three ways.
- **What was hard and how I got past it:** Claude's "Add prompt" kept failing when I left the tag empty; I reproduced it, saw Claude sends `tag: ""` (and sometimes `null`), and fixed it by accepting an empty tag and trimming or dropping blank arguments before the handler, with tests for each case.
- **What I will learn next on my own:** OAuth for MCP servers before step 04: how a 401 leads a client to protected-resource discovery, how Better Auth's `mcp()` plugin issues tokens, and how D1 stores users, tenants and roles so each company only sees its own notes.
