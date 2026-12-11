/**
 * Runs once in Node before the tests (and once after). It gives the test run
 * its OWN Postgres database on the step-05-test Neon branch, so the tests run
 * real SQL against real tables (a mock can't catch a wrong SQL statement):
 *
 *   1. CREATE DATABASE <run name>   (the name comes from vitest.config.ts)
 *   2. apply every migration in db/migrations/
 *   3. give two test companies data:
 *        org-karachi: a copy of the demo company (seed script)
 *        org-lahore:  one small order of its own
 *   4. afterwards: DROP DATABASE, so nothing is left behind
 */
import pg from "pg";
import { migrate } from "../scripts/migrate";
import { seedCompany } from "../scripts/seed-company";

function urlFor(base: string, database: string): string {
  const url = new URL(base);
  url.pathname = `/${database}`;
  return url.toString();
}

async function withClient<T>(url: string, work: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  client.on("error", () => {});
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end().catch(() => {});
  }
}

export default async function setup() {
  const base = process.env.TEST_DATABASE_URL!;
  const runDb = process.env.TEST_RUN_DATABASE!;
  const runUrl = urlFor(base, runDb);

  await withClient(base, (c) => c.query(`CREATE DATABASE ${runDb}`));
  await migrate(runUrl, () => {});
  await withClient(runUrl, async (c) => {
    await seedCompany(c, "org-karachi");
    // Lahore Traders: a different company with one small order of its own.
    await c.query(`INSERT INTO categories (org_id, name) VALUES ('org-lahore', 'Textiles')`);
    await c.query(`INSERT INTO customers (org_id, name, city) VALUES ('org-lahore', 'Lahore Only Cloth House', 'Lahore')`);
    await c.query(`INSERT INTO products (org_id, category_id, name, list_price)
                   SELECT 'org-lahore', category_id, 'Lawn Suit', 4500 FROM categories WHERE org_id = 'org-lahore'`);
    await c.query(`INSERT INTO orders (org_id, order_no, customer_id, order_date)
                   SELECT 'org-lahore', 'LHR-1', customer_id, DATE '2026-06-01' FROM customers WHERE org_id = 'org-lahore'`);
    await c.query(`INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
                   SELECT 'org-lahore', o.order_id, p.product_id, 2, 4500
                     FROM orders o, products p WHERE o.org_id = 'org-lahore' AND p.org_id = 'org-lahore'`);
  });

  return async function teardown() {
    await withClient(base, (c) => c.query(`DROP DATABASE IF EXISTS ${runDb} WITH (FORCE)`));
  };
}
