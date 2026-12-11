import { env } from "cloudflare:workers";
import { Client, types } from "pg";

// Keep DATE columns as plain 'YYYY-MM-DD' text instead of a JavaScript Date,
// so an order date never shifts by a day because of a time zone.
types.setTypeParser(types.builtins.DATE, (value) => value);

/**
 * Runs `work` with a brand-new Postgres connection to Neon, then closes it.
 *
 * Why a new Client per call: a Worker must not keep a connection (or any
 * request state) in module scope between requests (book lesson 17.4).
 * Step 6 puts Hyperdrive in front of Neon so these connections are pooled.
 */
export async function withDb<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: env.DATABASE_URL });
  // Without a listener, a connection Neon drops mid-request is thrown as an
  // unhandled 'error' event and crashes the request. With one, it is logged
  // and the query that was waiting on it fails with a normal error instead.
  client.on("error", (err) => console.error("Postgres connection error:", err.message));
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end().catch(() => {});
  }
}
