# Step 04: Auth — Notes

**Live MCP URL:** https://learn-mcp-step-04.syedagulzarbano.workers.dev/mcp

**Project defence video:** https://drive.google.com/file/d/1m5bNHZtd6jF31T0wufRjBXckQbXqRrb8/view?usp=sharing

## What I built

The step 3 notes server (own Worker `learn-mcp-step-04`, own KV namespace for notes, own D1 database for sign-in), now behind **sign-in**, with every note belonging to one user in one company:

| Part | What it does |
| --- | --- |
| **Better Auth + D1** | Users, sessions, companies, members, OAuth clients and tokens live in D1 (auth data only) |
| **OAuth for MCP** | `/mcp` without a token answers **401** with a `WWW-Authenticate` header pointing to `/.well-known/oauth-protected-resource/mcp`, so Claude and ChatGPT start the sign-in by themselves |
| **Client ID Metadata Documents** | Claude and ChatGPT identify themselves with a URL (the 2026-07-28 spec's preferred way); Dynamic Client Registration stays only as a fallback |
| **Companies and roles** | Better Auth's organization plugin. On first sign-up each user gets a personal company and is its `admin` |
| **Per-user notes** | KV keys are `org:<orgId>:user:<userId>:note:<noteId>`, built from the verified token, never from tool input |
| **Admin-only tool** | `list_company_members` lists the people in the caller's company. The handler checks the role on every call; a member gets a clear 403 error |
| **Secret** | `BETTER_AUTH_SECRET` is a Worker secret on Cloudflare and in a git-ignored `.dev.vars` locally; only `.dev.vars.example` is committed |

The tools, the `note://{id}` resources and the `summarize_notes` prompt from step 3 all still work, now only on the signed-in user's own notes.

## How I did it

1. Created a new KV namespace for the notes and a new D1 database for sign-in.
2. Applied the Better Auth migrations to D1, first locally, then on Cloudflare.
3. Put a local secret in `.dev.vars`, ran the server locally and checked it worked.
4. Ran `npm test`: all 37 tests passed.
5. Deployed. The first deploy needed the secret, so I deployed with `--secrets-file` (the file is git-ignored).
6. Fixed a bug (see Reflection) and deployed again.
7. Added the connector in Claude and ChatGPT, signed in, created and read a note, and took screenshots.

## Where the company and user come from

1. The client sends a bearer token. `requireMcpAuth` verifies it (signature, expiry, audience = this server's `/mcp`).
2. The user (`sub`) and the company (`org_id`) come from the token. `org_id` is the company chosen when connecting, added to the token as a custom claim.
3. The role is read from the D1 `member` table **on every request**, so removing someone or changing their role takes effect on their next call, not when their token expires.
4. The server builds an `Identity { userId, orgId, role }` and passes it to a fresh `McpServer`. No tool, resource or prompt takes a user or company ID as input, so the model can't pick someone else's data.

## Files

| File | Purpose |
| --- | --- |
| `src/index.ts` | Routes: Better Auth endpoints, sign-in and consent pages, and `/mcp` behind `requireMcpAuth` |
| `src/auth.ts` | Better Auth config: `jwt`, `organization`, `mcp` and `cimd` plugins; a fresh instance per request |
| `src/cimd-fetch.ts` | Fetches a client's metadata document safely: no redirects, no plain HTTP, no IP addresses or local hosts |
| `src/tenant.ts` | `Identity`, current role from the membership table, company members, the notes key prefix |
| `src/pages.ts` | The sign-in and consent pages |
| `src/server.ts` | `buildServer()`: one `McpServer` per request for one signed-in user |
| `src/tools.ts` | The four notes tools plus the admin-only `list_company_members` |
| `src/resources.ts`, `src/prompts.ts`, `src/normalize-prompt-args.ts` | From step 3, now scoped to the user |
| `src/notes-store.ts` | KV storage under the user's own prefix |
| `migrations/0001_better_auth.sql` | Better Auth's tables in D1 |
| `cloudflare.config.ts` | The Worker config for the Cloudflare CLI (`cf` 1.0) |

## How to run, test and deploy

```powershell
cd "D:\syeda Gulzar Bano\learn-mcp\learn-mcp\step-04-auth"
npm install
npm test               # 37 Vitest tests
npm run typecheck
npm run dev            # http://localhost:5173/mcp
npx cf workers secrets update BETTER_AUTH_SECRET   # run yourself, paste the value
npm run deploy
```

## Tests

37 tests in 4 files, all passing:
- `test/notes.test.ts` (9) and `test/resources-prompts.test.ts` (11): the step 3 tools, resources and prompt, now as a signed-in user.
- `test/tenancy.test.ts` (9):
  - another user in the **same** company can't list, read, delete or read as a resource my note;
  - a user in **another** company can't reach it either;
  - notes are stored under `org:<orgId>:user:<userId>:note:<noteId>`;
  - an admin lists only their own company's members, and a member gets a clear 403-style error;
  - the role is read from the membership table, so a change applies on the next call;
  - `/mcp` without a token answers 401 with the right `WWW-Authenticate` header, and a made-up token is rejected;
  - the protected resource metadata names `/mcp` and the authorization server.
- `test/cimd-fetch.test.ts` (8): redirects refused (except 304), plain HTTP, IP addresses and local host names refused.

Checked against the live URL on 11 December 2026: `POST /mcp` without a token returns **401** with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"`.

## Claude and ChatGPT

| Client | Result |
| --- | --- |
| **Claude** | Connected and signed in (`claude-connected.png`). Asked to "make note, meeting on Monday at 10:00 a.m, then summarize me note", Claude used the step 04 connector, saved the note in the `meeting` category and summarized it (`claude.png`) |
| **ChatGPT** | Connected and signed in (`chatgpt-connected.png`). ChatGPT created a meeting note with `create_note` and showed it back with `get_note` (`chatgpt.png`, `chatgpt-2.png`) |

## Screenshots

- `claude-connected.png`: the step 04 connector signed in to Claude
- `claude.png`: Claude creating and summarizing a note as the signed-in user
- `chatgpt-connected.png`: the connector signed in to ChatGPT
- `chatgpt.png`, `chatgpt-2.png`: ChatGPT using `create_note` and `get_note`

## Practice questions

Practice: 1 B, 2 C, 3 D, 4 A, 5 B, 6 C, 7 A, 8 D, 9 C, 10 A, 11 B, 12 D, 13 C, 14 B, 15 A

## Reflection

- **What I learned:** I learned how to add login to my MCP server. Better Auth saves the users and their companies in D1. Every time Claude or ChatGPT calls my server, it checks the token first. My notes are saved with my company and my user ID, so another person can't see them.
- **What was hard and how I got past it:** When I clicked "Allow", I got a 500 error. The reason was that my new account's session had no company yet. We changed `src/auth.ts` so it looks for my company in the members table. After I deployed again, "Allow" worked and I could connect from Claude and ChatGPT.
- **What I will learn next on my own:** Before step 05, I will learn SQL and database design on my own.
