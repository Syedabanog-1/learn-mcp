import { applyD1Migrations, env } from "cloudflare:test";

// Apply Better Auth's schema to the test D1 database before the tests run.
await applyD1Migrations(env.AUTH_DB, env.TEST_MIGRATIONS);
