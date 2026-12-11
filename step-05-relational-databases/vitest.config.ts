import { existsSync } from "node:fs";
import { builtinModules } from "node:module";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Runs the tests inside the real Workers runtime, reading cloudflare.config.ts,
// with Better Auth's D1 migrations applied by test/setup.ts.
//
// Sales data: test/global-setup.ts creates a throwaway Postgres database for
// this run on the step-05-test Neon branch (its URL is in .dev.vars.test,
// git-ignored), and drops it when the tests finish.
export default defineConfig(async () => {
  if (!process.env.TEST_DATABASE_URL && existsSync(".dev.vars.test")) process.loadEnvFile(".dev.vars.test");
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error("TEST_DATABASE_URL is not set: put the step-05-test branch's connection string in .dev.vars.test");

  // One database per run, so two runs (or a crashed run) never share data.
  const runDb = (process.env.TEST_RUN_DATABASE ??= `test_run_${Date.now()}`);
  const runUrl = new URL(base);
  runUrl.pathname = `/${runDb}`;

  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        config: true,
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            BETTER_AUTH_SECRET: "test-only-secret-not-used-anywhere-else-000",
            DATABASE_URL: runUrl.toString(),
          },
        },
      }),
    ],
    test: {
      globalSetup: ["./test/global-setup.ts"],
      setupFiles: ["./test/setup.ts"],
      testTimeout: 30_000,
      // pg is a CommonJS package with relative require() calls that the Workers
      // test runtime can't resolve on its own, so Vite pre-bundles it first.
      deps: {
        optimizer: {
          ssr: {
            enabled: true,
            include: ["pg"],
            // Node built-ins (util, net, tls, ...) are provided by the Workers runtime.
            rolldownOptions: { external: [/^node:/, /^cloudflare:/, ...builtinModules] },
          },
        },
      },
    },
  };
});
