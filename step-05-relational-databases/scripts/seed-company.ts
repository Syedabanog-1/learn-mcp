/**
 * Copies the demo company's sample data ('org_demo') into YOUR company, so your
 * signed-in account sees sales data in Claude and ChatGPT.
 *
 *   npm run db:seed      -- <your-org-id>    (branch in .dev.vars: step-05-dev)
 *   npm run db:seed:prod -- <your-org-id>    (branch in .dev.vars.production: step-05)
 *
 * Your org id is your company's id in the step's D1 auth database (the
 * `organization` table); it is created when you first sign in.
 *
 * Safe to run twice: it does nothing if your company already has data.
 * New rows get new ids; rows are matched by their names, which are unique per company.
 */
import pg from "pg";

const DEMO = "org_demo";

export async function seedCompany(db: pg.Client, orgId: string): Promise<boolean> {
  const existing = await db.query("SELECT 1 FROM customers WHERE org_id = $1 LIMIT 1", [orgId]);
  if (existing.rowCount) return false;

  await db.query("BEGIN");
  try {
    await db.query(
      `INSERT INTO categories (org_id, name)
       SELECT $1, name FROM categories WHERE org_id = $2`,
      [orgId, DEMO],
    );
    await db.query(
      `INSERT INTO customers (org_id, name, email, city, phone)
       SELECT $1, name, email, city, phone FROM customers WHERE org_id = $2`,
      [orgId, DEMO],
    );
    await db.query(
      `INSERT INTO products (org_id, category_id, name, list_price)
       SELECT $1, mine.category_id, p.name, p.list_price
         FROM products p
         JOIN categories demo ON demo.org_id = p.org_id AND demo.category_id = p.category_id
         JOIN categories mine ON mine.org_id = $1 AND mine.name = demo.name
        WHERE p.org_id = $2`,
      [orgId, DEMO],
    );
    await db.query(
      `INSERT INTO orders (org_id, order_no, customer_id, order_date)
       SELECT $1, o.order_no, mine.customer_id, o.order_date
         FROM orders o
         JOIN customers demo ON demo.org_id = o.org_id AND demo.customer_id = o.customer_id
         JOIN customers mine ON mine.org_id = $1 AND mine.name = demo.name
        WHERE o.org_id = $2`,
      [orgId, DEMO],
    );
    await db.query(
      `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
       SELECT $1, mo.order_id, mp.product_id, oi.quantity, oi.unit_price
         FROM order_items oi
         JOIN orders   o  ON o.org_id = oi.org_id AND o.order_id = oi.order_id
         JOIN products p  ON p.org_id = oi.org_id AND p.product_id = oi.product_id
         JOIN orders   mo ON mo.org_id = $1 AND mo.order_no = o.order_no
         JOIN products mp ON mp.org_id = $1 AND mp.name = p.name
        WHERE oi.org_id = $2`,
      [orgId, DEMO],
    );
    // The old spreadsheet too, so compare_designs can show your company the difference.
    await db.query(
      `INSERT INTO staging.flat_sales
         (org_id, order_no, order_date, customer_name, customer_email, customer_city, customer_phone,
          product_name, category, unit_price, quantity)
       SELECT $1, order_no, order_date, customer_name, customer_email, customer_city, customer_phone,
              product_name, category, unit_price, quantity
         FROM staging.flat_sales WHERE org_id = $2`,
      [orgId, DEMO],
    );
    await db.query("COMMIT");
    return true;
  } catch (err) {
    await db.query("ROLLBACK");
    throw err;
  }
}

if (import.meta.main) {
  const orgId = process.argv[2];
  const url = process.env.DATABASE_URL;
  if (!url || !orgId || orgId === DEMO) {
    console.error("Usage: npm run db:seed -- <your-org-id>   (DATABASE_URL must be set in .dev.vars)");
    process.exit(1);
  }
  const db = new pg.Client({ connectionString: url });
  db.on("error", (err) => console.error("Postgres connection error:", err.message));
  await db.connect();
  try {
    const copied = await seedCompany(db, orgId);
    console.log(copied ? `Copied the demo data into ${orgId}.` : `${orgId} already has data: nothing copied.`);
  } finally {
    await db.end().catch(() => {});
  }
}
