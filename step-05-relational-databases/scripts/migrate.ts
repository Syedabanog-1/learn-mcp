/**
 * Applies the numbered SQL files in db/migrations/ to Neon, in order, once each.
 *
 *   npm run db:migrate          -> the branch in .dev.vars            (step-05-dev)
 *   npm run db:migrate:prod     -> the branch in .dev.vars.production (step-05)
 *
 * Rules this runner keeps:
 * - Files run in name order (001_..., 002_...), so name new files with the next number.
 * - Each file runs inside its own transaction: it applies completely or not at all.
 * - public.schema_migrations records which files ran, so a file never runs twice.
 * - Never edit a file that has already run anywhere: add a new file instead.
 *
 * Runs in Node (not the Worker). Node 26 runs TypeScript files directly.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

const MIGRATIONS_DIR = join(import.meta.dirname, "..", "db", "migrations");

export async function migrate(connectionString: string, log: (line: string) => void = console.log): Promise<string[]> {
  const client = new pg.Client({ connectionString });
  client.on("error", (err) => log(`Postgres connection error: ${err.message}`));
  await client.connect();
  const applied: string[] = [];
  try {
    // One runner at a time: a second run waits here instead of applying the same file twice.
    await client.query("SELECT pg_advisory_lock(5050505)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        name       text        PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    const done = new Set(
      (await client.query<{ name: string }>("SELECT name FROM public.schema_migrations")).rows.map((r) => r.name),
    );
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();

    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(join(MIGRATIONS_DIR, file), "utf8");
      log(`Applying ${file} ...`);
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query("INSERT INTO public.schema_migrations (name) VALUES ($1)", [file]);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`${file} failed and was rolled back: ${(err as Error).message}`);
      }
      applied.push(file);
    }
    log(applied.length ? `Applied ${applied.length} migration(s).` : "Nothing to apply: the database is up to date.");
    return applied;
  } finally {
    await client.end().catch(() => {});
  }
}

// Run from the command line (npm run db:migrate), not when imported by the tests.
if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set. Put it in .dev.vars (or .dev.vars.production) first.");
    process.exit(1);
  }
  console.log(`Database host: ${new URL(url).host}`);
  migrate(url).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
