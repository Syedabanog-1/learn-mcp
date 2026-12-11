import { bindings, defineConfig } from "cf/config";

// Where the server is reachable. Better Auth uses it as its issuer, and the
// MCP resource is `${BETTER_AUTH_URL}/mcp`.
const PRODUCTION_URL = "https://learn-mcp-step-04.syedagulzarbano.workers.dev";
const LOCAL_URL = "http://localhost:5173";

export default defineConfig(({ mode }) => ({
  worker: {
    // One Worker per step, so earlier steps keep running while they are graded.
    name: "learn-mcp-step-04",
    // Today's date in UTC. Node.js compatibility is on by default from 2026-08-04.
    compatibilityDate: "2026-12-10",
    entrypoint: "src/index.ts",
    observability: { enabled: true },
    env: {
      // Notes live in KV, keyed org:<orgId>:user:<userId>:note:<noteId>.
      NOTES: bindings.kv({ id: "ac4bc175d98841e59162d697e8b64db4" }),
      // Better Auth's database: users, sessions, companies, members, OAuth clients and tokens.
      AUTH_DB: bindings.d1({ id: "42998f1d-da17-4b7e-8fe3-ca622f1bb2ba" }),
      BETTER_AUTH_URL: bindings.text(mode === "production" ? PRODUCTION_URL : LOCAL_URL),
      // Set with `npx cf workers secrets update BETTER_AUTH_SECRET` (you, in your own terminal),
      // and locally in .dev.vars (git-ignored).
      BETTER_AUTH_SECRET: bindings.secret(),
    },
  },
}));
