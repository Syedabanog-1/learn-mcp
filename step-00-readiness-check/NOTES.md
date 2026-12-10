# Step 00: Readiness Check — Notes

**Author:** Syeda Gulzar Bano
**Date:** 10 December 2026
**Fork:** https://github.com/Syedabanog-1/learn-mcp

## Tool versions

| Tool | Version | Required | Status |
| --- | --- | --- | --- |
| node | v26.15.0 (updated from v24.11.0) | 24.22.1 or later | ✅ |
| npm | 11.6.4 | any | ✅ |
| git | 2.44.0.windows.1 | any | ✅ |
| wrangler (`npx wrangler --version`) | 4.172.1 | any | ✅ |

## Results of the seven checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | ✅ Yes | Nothing extra. Forked and cloned my fork; I read this file's diff, commit, tag `step-00-done` and push myself in GitHub Desktop. |
| 2. The terminal | ✅ Yes | Nothing extra. Node v24.11.0 was older than the required 24.22.1, so I updated it to v26.15.0. |
| 3. Reading TypeScript | ✅ Yes | Nothing extra. |
| 4. HTTP, JSON and APIs | ✅ Yes | Nothing extra. |
| 5. SQL basics | ✅ Yes | Nothing extra. |
| 6. Keeping secrets safe | ✅ Yes | Nothing extra. |
| 7. Working with Claude | ✅ Yes | Nothing extra. Using Claude Desktop with my local folder connected (README fallback). |

## My answers

### 2. The terminal
Ran `node`, `npm`, `git` and `npx wrangler --version` in PowerShell (answered `y` when `npx` asked to download Wrangler).
Set `$env:STOCKROOM_ENV = "dev"` and `echo $env:STOCKROOM_ENV` printed `dev`. In a new PowerShell window it printed nothing, because a variable set this way lives only in that terminal session's memory; a new window is a new session and never had it. That is why secrets go in `.dev.vars` locally and `wrangler secret put` in production.

### 3. Reading TypeScript
1. `checkStock({ sku: "A-1", quantity: 2.5 }, url)` returns `{ ok: false, message: "sku and a positive whole quantity are required" }`. The Zod schema says `quantity` must be `.int().positive()`; 2.5 is not a whole number, so `safeParse` fails and the function returns before `fetch` is called.
2. `fetch` returns a Promise because the network answer comes later. `await` waits for the Response so the next line can read `res.ok` and `res.status`.
3. On a 404 it returns `{ ok: false, message: "Stock service answered 404" }`. `res.ok` is only true for 200–299, so the `if (!res.ok)` branch runs and `res.json()` is never reached. A recoverable error, not a crash.

### 4. HTTP, JSON and APIs
Ran `curl.exe -i https://api.github.com/repos/panaversity/learn-mcp`.
- Status: `HTTP/1.1 200 OK`
- `Content-Type: application/json; charset=utf-8`
- `"default_branch": "main"`
- A repo that doesn't exist returns `404 Not Found`.
- `Authorization: Bearer <token>` sends an access token so the server knows who is calling and what they may do.

### 5. SQL basics
One row: `Karachi Foods | 500`. `WHERE o.total > 100` runs before `GROUP BY`, so order 12 (total 50) is removed and Lahore Traders has no rows left. Karachi Foods: 300 + 200 = 500. `customers.id` is the primary key; `orders.customer_id` is a foreign key pointing to it.

### 6. Keeping secrets safe
`.gitignore` lines 11–16 ignore `.dev.vars`, `.dev.vars.*`, `.env` and `.env.*`, but allow `.dev.vars.example` and `.env.example`.
Locally a Worker reads `NEON_URL` from `.dev.vars`; in production from a secret set with `npx wrangler secret put NEON_URL`.
If I push a real key to my public fork, the first thing I do is **rotate it** (create a new key, revoke the old one). Deleting the commit isn't enough because the key may already have been copied.

### 7. Working with Claude
- I work in Claude Desktop with my local `learn-mcp` folder connected, the README's fallback to a Claude project.
- Rule: Claude never commits or pushes. Claude can read and write files in my connected folder and run commands there, but has no access to my GitHub account. I read every diff, commit, tag and push myself in GitHub Desktop.
- The `build-mcp-server` skill recommends a **remote streamable-HTTP server** for a server that Claude and ChatGPT reach over the internet. Local stdio is only for a personal prototype on one machine.

## Reflection

- **What I learned:** In PowerShell, `$env:...` lives only in that session, which is why secrets go in `.dev.vars` and `wrangler secret put`. In SQL, `WHERE` runs before `GROUP BY`. And if a secret is pushed to GitHub, deleting the commit isn't enough: the key must be rotated and revoked.
- **What was hard and how I got past it:** My Node version (`v24.11.0`) was older than the required `24.22.1`, so I updated it to `v26.15.0` and re-checked all the tool versions in PowerShell. I also learned to use `curl.exe` instead of `curl` in PowerShell.
- **What I will learn next on my own:** In Step 01, building my own remote streamable-HTTP MCP server and tools with TypeScript, Zod schemas and Cloudflare Workers (`wrangler`).
