import type { Client } from "pg";

/**
 * The ten business questions the model may ask, each a FIXED, parameterized
 * query. The model only picks a name and fills in a period and a limit; it
 * never writes SQL, so it can't read another company's rows or run something
 * expensive (book lesson 19.3).
 *
 * Every query takes the same parameters:
 *   $1 = org_id (the caller's company, from the verified token, never from input)
 *   $2 = from date or NULL, $3 = to date or NULL (inclusive), $4 = limit (top-N questions only)
 */

// Orders of this company inside the period. Every question filters through it.
const PERIOD = `o.org_id = $1
  AND ($2::date IS NULL OR o.order_date >= $2::date)
  AND ($3::date IS NULL OR o.order_date <= $3::date)`;

export const QUESTIONS = {
  monthly_revenue: {
    description: "Revenue and number of orders for each month, oldest first.",
    sql: `SELECT to_char(o.order_date, 'YYYY-MM') AS month,
                 count(DISTINCT o.order_id)::int AS orders,
                 sum(oi.quantity * oi.unit_price)::float8 AS revenue
            FROM orders o
            JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
           WHERE ${PERIOD}
           GROUP BY 1 ORDER BY 1`,
  },
  top_products: {
    description: "Best-selling products by revenue, with units sold.",
    sql: `SELECT p.name AS product, c.name AS category,
                 sum(oi.quantity)::int AS units,
                 sum(oi.quantity * oi.unit_price)::float8 AS revenue
            FROM orders o
            JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
            JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
            JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
           WHERE ${PERIOD}
           GROUP BY p.name, c.name ORDER BY revenue DESC, product LIMIT $4`,
  },
  best_customers: {
    description: "Customers who spent the most, with their number of orders.",
    sql: `SELECT cu.name AS customer, cu.city,
                 count(DISTINCT o.order_id)::int AS orders,
                 sum(oi.quantity * oi.unit_price)::float8 AS revenue
            FROM orders o
            JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
            JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
           WHERE ${PERIOD}
           GROUP BY cu.name, cu.city ORDER BY revenue DESC, customer LIMIT $4`,
  },
  revenue_by_category: {
    description: "Revenue and units for each product category.",
    sql: `SELECT c.name AS category,
                 sum(oi.quantity)::int AS units,
                 sum(oi.quantity * oi.unit_price)::float8 AS revenue
            FROM orders o
            JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
            JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
            JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
           WHERE ${PERIOD}
           GROUP BY c.name ORDER BY revenue DESC`,
  },
  revenue_by_city: {
    description: "Revenue for each city, using each customer's current city.",
    sql: `SELECT coalesce(cu.city, '(unknown)') AS city,
                 count(DISTINCT cu.customer_id)::int AS customers,
                 sum(oi.quantity * oi.unit_price)::float8 AS revenue
            FROM orders o
            JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
            JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
           WHERE ${PERIOD}
           GROUP BY 1 ORDER BY revenue DESC`,
  },
  average_order_value: {
    description: "Number of orders, total revenue and average order value for the period.",
    sql: `SELECT count(*)::int AS orders,
                 coalesce(sum(t.total), 0)::float8 AS revenue,
                 round(coalesce(avg(t.total), 0), 2)::float8 AS average_order_value
            FROM (SELECT o.order_id, sum(oi.quantity * oi.unit_price) AS total
                    FROM orders o
                    JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                   WHERE ${PERIOD}
                   GROUP BY o.order_id) AS t`,
  },
  orders_per_customer: {
    description: "How often each customer orders: number of orders and first and last order date.",
    sql: `SELECT cu.name AS customer,
                 count(*)::int AS orders,
                 min(o.order_date) AS first_order,
                 max(o.order_date) AS last_order
            FROM orders o
            JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
           WHERE ${PERIOD}
           GROUP BY cu.name ORDER BY orders DESC, customer LIMIT $4`,
  },
  price_changes: {
    description: "Products sold at more than one price, with the lowest, highest and current list price.",
    sql: `SELECT p.name AS product,
                 min(oi.unit_price)::float8 AS lowest_sale_price,
                 max(oi.unit_price)::float8 AS highest_sale_price,
                 p.list_price::float8 AS current_list_price
            FROM orders o
            JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
            JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
           WHERE ${PERIOD}
           GROUP BY p.name, p.list_price
          HAVING min(oi.unit_price) <> max(oi.unit_price)
           ORDER BY product`,
  },
  products_not_sold: {
    description: "Catalog products with no sales in the period.",
    sql: `SELECT p.name AS product, c.name AS category, p.list_price::float8 AS list_price
            FROM products p
            JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
           WHERE p.org_id = $1
             AND NOT EXISTS (
                   SELECT 1 FROM orders o
                     JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
                    WHERE oi.org_id = p.org_id AND oi.product_id = p.product_id AND ${PERIOD})
           ORDER BY product LIMIT $4`,
  },
  inactive_customers: {
    description: "Customers with no orders in the period, with the date of their last order ever.",
    sql: `SELECT cu.name AS customer, cu.city, cu.phone,
                 (SELECT max(x.order_date) FROM orders x
                   WHERE x.org_id = cu.org_id AND x.customer_id = cu.customer_id) AS last_order_ever
            FROM customers cu
           WHERE cu.org_id = $1
             AND NOT EXISTS (
                   SELECT 1 FROM orders o
                    WHERE o.customer_id = cu.customer_id AND ${PERIOD})
           ORDER BY customer LIMIT $4`,
  },
} as const;

export type QuestionName = keyof typeof QUESTIONS;
export const QUESTION_NAMES = Object.keys(QUESTIONS) as [QuestionName, ...QuestionName[]];

export type Row = Record<string, string | number | null>;

export interface Period {
  from?: string | undefined;
  to?: string | undefined;
}

export async function answerQuestion(db: Client, orgId: string, name: QuestionName, period: Period, limit: number) {
  const sql = QUESTIONS[name].sql;
  const params: unknown[] = [orgId, period.from ?? null, period.to ?? null];
  // Only top-N questions use $4. Postgres rejects a parameter the query never uses
  // ("could not determine data type of parameter $4"), so send it only when needed.
  if (sql.includes("$4")) params.push(limit);
  const { rows } = await db.query<Row>(sql, params);
  return rows;
}

// ---------- describe_schema ----------

/** What each business table is for, so the model can explain the design. */
const TABLE_PURPOSE: Record<string, string> = {
  customers: "The shops that buy from the company. One row per customer, so a move is one update.",
  categories: "Product categories, stored once so a name can't be mistyped on some rows.",
  products: "The catalog. list_price is today's price.",
  orders: "One row per order: who ordered and when.",
  order_items: "One row per product per order, with the quantity and the price at the time of sale (a deliberate copy).",
};
export const BUSINESS_TABLES = Object.keys(TABLE_PURPOSE);

export async function describeSchema(db: Client, orgId: string) {
  const columns = await db.query<{ table_name: string; column_name: string; data_type: string; is_nullable: string }>(
    `SELECT table_name, column_name, data_type, is_nullable
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ANY($1)
      ORDER BY table_name, ordinal_position`,
    [BUSINESS_TABLES],
  );
  // Primary, unique and foreign keys, with their columns in key order.
  const keys = await db.query<{ table_name: string; kind: string; columns: string[]; ref_table: string | null; ref_columns: string[] | null }>(
    `SELECT con.conrelid::regclass::text AS table_name,
            CASE con.contype WHEN 'p' THEN 'primary' WHEN 'u' THEN 'unique' ELSE 'foreign' END AS kind,
            ARRAY(SELECT a.attname::text FROM unnest(con.conkey) WITH ORDINALITY AS k(num, ord)
                    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.num ORDER BY k.ord) AS columns,
            con.confrelid::regclass::text AS ref_table,
            ARRAY(SELECT a.attname::text FROM unnest(con.confkey) WITH ORDINALITY AS k(num, ord)
                    JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.num ORDER BY k.ord) AS ref_columns
       FROM pg_constraint con
      WHERE con.contype IN ('p', 'u', 'f')
        AND con.conrelid = ANY(ARRAY(SELECT ('public.' || t)::regclass FROM unnest($1::text[]) AS t))
      ORDER BY 1, 2`,
    [BUSINESS_TABLES],
  );
  const counts = await db.query<Record<string, number>>(
    `SELECT ${BUSINESS_TABLES.map((t) => `(SELECT count(*) FROM ${t} WHERE org_id = $1)::int AS ${t}`).join(", ")}`,
    [orgId],
  );

  return BUSINESS_TABLES.map((table) => ({
    table,
    purpose: TABLE_PURPOSE[table]!,
    rowsInYourCompany: counts.rows[0]?.[table] ?? 0,
    columns: columns.rows
      .filter((c) => c.table_name === table)
      .map((c) => ({ name: c.column_name, type: c.data_type, nullable: c.is_nullable === "YES" })),
    primaryKey: keys.rows.find((k) => k.table_name === table && k.kind === "primary")?.columns ?? [],
    unique: keys.rows.filter((k) => k.table_name === table && k.kind === "unique").map((k) => k.columns),
    foreignKeys: keys.rows
      .filter((k) => k.table_name === table && k.kind === "foreign")
      .map((k) => ({ columns: k.columns, references: { table: k.ref_table ?? "", columns: k.ref_columns ?? [] } })),
  }));
}

// ---------- compare_designs ----------

/**
 * Questions that can be asked of BOTH designs: the flat spreadsheet
 * (staging.flat_sales) and the normalized tables. Each returns rows with the
 * same columns from both, so the differences show what the flat design gets wrong.
 */
export const COMPARISONS = {
  customer_cities: {
    description: "Each customer's city. The flat sheet can give one customer several cities.",
    flat: `SELECT customer_name AS customer, string_agg(DISTINCT customer_city, ' / ' ORDER BY customer_city) AS city,
                  count(DISTINCT customer_city)::int AS cities
             FROM staging.flat_sales WHERE org_id = $1
            GROUP BY customer_name ORDER BY customer`,
    normalized: `SELECT name AS customer, city, 1 AS cities FROM customers WHERE org_id = $1 ORDER BY customer`,
  },
  revenue_by_category: {
    description: "Revenue per category. The flat sheet splits typos into extra categories and can't add up cells that hold lists.",
    flat: `SELECT category,
                  sum(CASE WHEN unit_price ~ '^\\s*[0-9.]+\\s*$' AND quantity ~ '^\\s*[0-9]+\\s*$'
                           THEN unit_price::numeric * quantity::int END)::float8 AS revenue,
                  count(*) FILTER (WHERE NOT (unit_price ~ '^\\s*[0-9.]+\\s*$' AND quantity ~ '^\\s*[0-9]+\\s*$'))::int
                    AS rows_that_could_not_be_added
             FROM staging.flat_sales WHERE org_id = $1
            GROUP BY category ORDER BY category`,
    normalized: `SELECT c.name AS category, sum(oi.quantity * oi.unit_price)::float8 AS revenue, 0 AS rows_that_could_not_be_added
                   FROM order_items oi
                   JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
                   JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
                  WHERE oi.org_id = $1
                  GROUP BY c.name ORDER BY category`,
  },
  total_revenue: {
    description: "Total revenue. Summing the flat sheet misses the rows that hold several products in one cell.",
    flat: `SELECT sum(CASE WHEN unit_price ~ '^\\s*[0-9.]+\\s*$' AND quantity ~ '^\\s*[0-9]+\\s*$'
                           THEN unit_price::numeric * quantity::int END)::float8 AS revenue,
                  count(*)::int AS rows,
                  count(*) FILTER (WHERE NOT (unit_price ~ '^\\s*[0-9.]+\\s*$' AND quantity ~ '^\\s*[0-9]+\\s*$'))::int
                    AS rows_that_could_not_be_added
             FROM staging.flat_sales WHERE org_id = $1`,
    normalized: `SELECT sum(quantity * unit_price)::float8 AS revenue, count(*)::int AS rows, 0 AS rows_that_could_not_be_added
                   FROM order_items WHERE org_id = $1`,
  },
} as const;

export type ComparisonName = keyof typeof COMPARISONS;
export const COMPARISON_NAMES = Object.keys(COMPARISONS) as [ComparisonName, ...ComparisonName[]];

export async function compareDesigns(db: Client, orgId: string, name: ComparisonName) {
  const q = COMPARISONS[name];
  const flat = (await db.query<Row>(q.flat, [orgId])).rows;
  const normalized = (await db.query<Row>(q.normalized, [orgId])).rows;
  return { flat, normalized, differences: explainDifferences(name, flat, normalized) };
}

/** Plain-language list of what the flat design got wrong for this question. */
function explainDifferences(name: ComparisonName, flat: Row[], normalized: Row[]): string[] {
  const out: string[] = [];
  if (name === "customer_cities") {
    for (const r of flat.filter((r) => Number(r.cities) > 1)) {
      const now = normalized.find((n) => n.customer === r.customer)?.city;
      out.push(`Update anomaly: ${r.customer} has ${r.cities} cities in the flat sheet (${r.city}); the customers table stores one: ${now}.`);
    }
  }
  if (name === "revenue_by_category") {
    const clean = new Set(normalized.map((r) => r.category));
    for (const r of flat.filter((r) => !clean.has(r.category))) {
      out.push(`The flat sheet has a category "${r.category}" that isn't a real category (a typo or a cell holding a list).`);
    }
  }
  const skipped = flat.reduce((n, r) => n + Number(r.rows_that_could_not_be_added ?? 0), 0);
  if (skipped) out.push(`${skipped} flat row(s) hold several products in one cell, so their revenue couldn't be added up (1NF broken).`);
  if (name === "total_revenue") {
    const diff = Number(normalized[0]?.revenue ?? 0) - Number(flat[0]?.revenue ?? 0);
    if (diff) out.push(`The flat total is short by ${diff.toFixed(2)} compared with the normalized tables.`);
  }
  if (!flat.length) out.push("Your company has no rows in the old flat spreadsheet, so there is nothing to compare.");
  if (!out.length) out.push("No differences for this question.");
  return out;
}
