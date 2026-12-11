import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Runs the tests inside the real Workers runtime, reading cloudflare.config.ts,
// with Better Auth's D1 migrations applied by test/setup.ts.
export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        config: true,
        miniflare: { bindings: { TEST_MIGRATIONS: migrations, BETTER_AUTH_SECRET: "test-only-secret-not-used-anywhere-else-000" } },
      }),
    ],
    test: { setupFiles: ["./test/setup.ts"] },
  };
});
