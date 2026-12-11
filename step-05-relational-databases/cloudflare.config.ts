import { bindings, defineConfig } from "cf/config";

// Where the server is reachable. Better Auth uses it as its issuer, and the
// MCP resource is `${BETTER_AUTH_URL}/mcp`.
const PRODUCTION_URL = "https://learn-mcp-step-05.syedagulzarbano.workers.dev";
const LOCAL_URL = "http://localhost:5173";

export default defineConfig(({ mode }) => ({
  worker: {
    // One Worker per step, so earlier steps keep running while they are graded.
    name: "learn-mcp-step-05",
    // Today's date in UTC. Node.js compatibility is on by default from 2026-08-04.
    compatibilityDate: "2026-12-11",
    entrypoint: "src/index.ts",
    observability: { enabled: true },
    env: {
      // Better Auth's database: users, sessions, companies, members, OAuth clients and tokens.
      AUTH_DB: bindings.d1({ id: "25ef116d-96fe-4722-bd84-2fa1eb3119d0" }),
      BETTER_AUTH_URL: bindings.text(mode === "production" ? PRODUCTION_URL : LOCAL_URL),
      // Set with `npx cf workers secrets update BETTER_AUTH_SECRET` (you, in your own terminal),
      // and locally in .dev.vars (git-ignored).
      BETTER_AUTH_SECRET: bindings.secret(),
      // Neon connection string for this step's branch (step-05). The business database.
      // Set with `npx cf workers secrets update DATABASE_URL --type secret_text` (you, in your
      // own terminal), and locally in .dev.vars (pointing at the step-05-dev branch).
      DATABASE_URL: bindings.secret(),
    },
  },
}));
