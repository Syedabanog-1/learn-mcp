/**
 * Shows the three anomalies of the flat staging.flat_sales table.
 *
 *   npm run db:anomalies      (runs against the branch in .dev.vars: step-05-dev)
 *
 * The insert and delete demos run inside a transaction that is ROLLED BACK,
 * so this script never changes the data.
 */
import pg from "pg";

// Keep DATE columns as plain 'YYYY-MM-DD' text. By default pg turns them into a
// JavaScript Date at local midnight, which prints as the previous day in UTC.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
client.on("error", (err) => console.error("Postgres connection error:", err.message));

async function show(title: string, sql: string, params: unknown[] = []) {
  console.log(`\n=== ${title} ===\n${sql.trim()}\n`);
  try {
    const res = await client.query(sql, params);
    if (res.rows.length) console.table(res.rows);
    else console.log(`(${res.command}: ${res.rowCount ?? 0} row(s))`);
  } catch (err) {
    console.log(`ERROR: ${(err as Error).message}`);
  }
}

await client.connect();
try {
  // 1. UPDATE ANOMALY: the same fact is stored on many rows, and the rows disagree.
  await show(
    "1a. Update anomaly: how many cities does Bismillah Store have?",
    `SELECT customer_city, count(*) AS rows, min(order_date) AS first_order, max(order_date) AS last_order
       FROM staging.flat_sales
      WHERE customer_name = 'Bismillah Store'
      GROUP BY customer_city
      ORDER BY first_order`,
  );
  await show(
    "1b. Update anomaly: which category is Mango Juice in?",
    `SELECT category, count(*) AS rows
       FROM staging.flat_sales
      WHERE product_name = 'Mango Juice 1L'
      GROUP BY category`,
  );

  // 2. INSERT ANOMALY: a new product can't be recorded until someone orders it.
  await client.query("BEGIN");
  await show(
    "2. Insert anomaly: add the new product 'Honey 500g' (Grocery, 1200) before anyone orders it",
    `INSERT INTO staging.flat_sales (product_name, category, unit_price, quantity)
     VALUES ('Honey 500g', 'Grocery', '1200', '0')`,
  );
  await client.query("ROLLBACK");

  // 3. DELETE ANOMALY: deleting an order also deletes the only record of a customer and a product.
  await client.query("BEGIN");
  await show(
    "3a. Delete anomaly: before. What do we know about Rehmat General Store and Toothpaste?",
    `SELECT order_no, customer_name, customer_city, customer_phone, product_name, unit_price
       FROM staging.flat_sales
      WHERE customer_name = 'Rehmat General Store' OR product_name = 'Toothpaste 150g'`,
  );
  await show(
    "3b. Delete anomaly: the customer cancels their only order, so we delete it",
    `DELETE FROM staging.flat_sales WHERE customer_name = 'Rehmat General Store'`,
  );
  await show(
    "3c. Delete anomaly: after. Do we still know the customer's phone, or Toothpaste's price?",
    `SELECT count(*) FILTER (WHERE customer_name = 'Rehmat General Store') AS rehmat_rows,
            count(*) FILTER (WHERE product_name = 'Toothpaste 150g')      AS toothpaste_rows
       FROM staging.flat_sales`,
  );
  await client.query("ROLLBACK");
  console.log("\n(The insert and delete demos were rolled back: the data is unchanged.)");
} finally {
  await client.end().catch(() => {});
}
