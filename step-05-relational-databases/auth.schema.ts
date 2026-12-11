/**
 * Used ONLY by Better Auth's CLI to generate the D1 schema:
 *   npx auth generate --config auth.schema.ts --output migrations/0001_better_auth.sql -y
 * The schema depends only on the plugins, so they must match src/auth.ts.
 * It is never bundled into the Worker.
 */
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { DatabaseSync } from "node:sqlite";

export const auth = betterAuth({
  baseURL: "http://localhost:5173",
  basePath: "/api/auth",
  secret: "schema-generation-only-not-a-real-secret-0000",
  // An empty in-memory SQLite database, so the CLI generates CREATE TABLE statements for D1 (also SQLite).
  database: new DatabaseSync(":memory:"),
  emailAndPassword: { enabled: true },
  plugins: [
    jwt({ disableSettingJwtHeader: true }),
    organization({ creatorRole: "admin" }),
    mcp({ loginPage: "/sign-in", consentPage: "/consent", resource: "http://localhost:5173/mcp" }),
    cimd({ fetchClientMetadataResource: fetch, metadataProfile: "mcp-2026-07-28" }),
  ],
});
