# Step 05: Relational Databases and Normal Forms with Neon — Notes

**Live MCP URL:** https://learn-mcp-step-05.syedagulzarbano.workers.dev/mcp

## Neon branches

| Branch | Used for | Local file (git-ignored) |
| --- | --- | --- |
| `step-05` | The deployed server's data | `.dev.vars.production` |
| `step-05-dev` | Local development and trying migrations | `.dev.vars` |
| `step-05-test` | The test run's own database | `.dev.vars.test` |

## Migrations

`npm run db:migrate` (step-05-dev) and `npm run db:migrate:prod` (step-05) run `scripts/migrate.ts`, which applies the files in `db/migrations/` in name order, each in its own transaction, and records them in `public.schema_migrations` so none runs twice. A file that has run is never edited: changes go in a new numbered file.

| File | What it does |
| --- | --- |
| `001_flat_sales.sql` | Loads the client's spreadsheet as-is into `staging.flat_sales` (108 rows, 62 orders, 2026) |
| `002_1nf.sql` | First normal form: `staging.sales_1nf` (112 order lines) |
| `003_2nf.sql` | Second normal form: `staging.orders_2nf`, `staging.products_2nf`, `staging.order_lines_2nf` |
| `004_3nf.sql` | Third normal form: `customers`, `categories`, `products`, `orders`, `order_items` for the demo company `org_demo` |

## The flat spreadsheet and its anomalies

`npm run db:anomalies` shows them (the insert and delete demos are rolled back).

| Anomaly | What the query showed |
| --- | --- |
| **Update** | Bismillah Store moved from Lahore to Islamabad in July, but its city is stored on 25 rows and only some were changed: 16 rows say Lahore (the last on 2026-10-07) and 9 say Islamabad. Mango Juice is in "Beverages" on 7 rows and "Beverage" on 2. |
| **Insert** | A new product, Honey 500g, can't be added until someone orders it: `null value in column "order_no" violates not-null constraint`. |
| **Delete** | Rehmat General Store has one order. Deleting it also deleted the only record of the store's phone number and of Toothpaste's price (0 rows left for each). |

All three come from one cause: the same fact is stored on many rows.

## Normalizing, one form at a time

### 1NF: one value per cell

- **Rule:** every cell holds one value of one type, no repeating groups, and every row has a key.
- **What broke it:** `product_name`, `unit_price`, `quantity` and `category` sometimes held a list (`"Sugar 1kg, Black Tea 950g"` with `"160, 1650"` and `"20, 3"`); prices and quantities were text; `line_id` was only a row counter.
- **Fix (`002_1nf.sql`):** split each list into one row per product, with real types (`numeric(10,2)`, `integer`) and `CHECK`s, and the key `(org_id, order_no, product_name)`. 108 rows became 112 order lines.

### 2NF: every column depends on the whole key

- **Rule:** in 1NF, and no column depends on only part of the key.
- **What broke it:** with the key `(org_id, order_no, product_name)`, `order_date` and the `customer_*` columns depend on `order_no` alone, and `category` depends on `product_name` alone. `unit_price` and `quantity` depend on the whole key, so they stay.
- **Fix (`003_2nf.sql`):** `orders_2nf` (one row per order), `products_2nf` (one row per product) and `order_lines_2nf` (one row per product per order). A product can now have only one category, so the "Beverage" typo had to be resolved: the spelling used most ("Beverages") wins.

### 3NF: no column depends on another non-key column

- **Rule:** in 2NF, and no transitive dependency (key → A → B).
- **What broke it:** in `orders_2nf`, `order_no → customer_name → email, city, phone`; the customer's details belong to the customer, not to each order. A category is its own thing, stored as free text.
- **Fix (`004_3nf.sql`):** `customers` and `categories` get their own tables; `orders` and `products` point at them by id. Bismillah Store now has one row, with the city from its most recent order (Islamabad).

### Kept on purpose: `order_items.unit_price`

The price on each order line is a copy of the price at the time of sale, a deliberate break from 3NF. `products.list_price` is today's price. Cooking Oil shows why: it was 2600 until June and 2750 from July. Its 8 earlier lines keep 2600, so last year's invoices don't change when the catalog does.

### Checks

| Check | Result on step-05-dev |
| --- | --- |
| Row counts | 8 customers, 4 categories, 10 products, 62 orders, 112 order items |
| Revenue before and after | 752,400 in `sales_1nf` and 752,400 in `order_items`: no line was lost |
| Seed into another company, twice | 62 orders and 752,400 copied the first time, nothing the second time |

## Tenancy: the company in every key

Every table has `org_id` (the company from step 4), and it is part of every primary key and every foreign key, for example `orders` has the key `(org_id, order_id)` and `order_items` points at `(org_id, order_id)`. So a row can only ever point at a row of its own company. The sample data belongs to the demo company `org_demo`; `npm run db:seed -- <your-org-id>` copies it into your own company.

## The read-only tools

The KV notes tools, the `note://` resources, the `summarize_notes` prompt and the `NOTES` binding are gone. The server now has:

| Tool | What it does |
| --- | --- |
| `describe_schema` | The five tables: purpose, columns, primary, unique and foreign keys, and how many rows the caller's company has |
| `answer_business_question` | One of ten named questions, each a fixed parameterized query: `monthly_revenue`, `top_products`, `best_customers`, `revenue_by_category`, `revenue_by_city`, `average_order_value`, `orders_per_customer`, `price_changes`, `products_not_sold`, `inactive_customers`. Optional `from` and `to` dates and a `limit` |
| `compare_designs` | Runs `customer_cities`, `revenue_by_category` or `total_revenue` on the old flat sheet and on the normalized tables, and lists the differences |
| `list_company_members` | From step 4, admins only |

All are `readOnlyHint: true`. The model never sends SQL: it picks a question name from an enum, and the company (`org_id`) always comes from the verified token as a query parameter.

## Tests

`npm test` runs 33 tests in the Workers runtime against real Postgres: each run creates its own database on the `step-05-test` branch, applies every migration, gives two test companies data, and drops the database afterwards.

- `test/sales.test.ts` (14): the tool list, `describe_schema`, all ten questions, date ranges, limits, bad input, and the three comparisons.
- `test/tenancy.test.ts` (11): another company sees only its own sales; two users in one company see the same data; the database refuses a row that points at another company's row; roles and `/mcp` sign-in from step 4.
- `test/cimd-fetch.test.ts` (8, from step 4): the Client ID Metadata Document fetcher.

## ER diagram

```mermaid
erDiagram
    CUSTOMERS ||--o{ ORDERS : places
    ORDERS ||--|{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : "sold as"
    CATEGORIES ||--o{ PRODUCTS : groups

    CUSTOMERS {
        text org_id PK
        int customer_id PK
        text name UK "unique per company"
        text email UK "unique per company"
        text city
        text phone
    }
    CATEGORIES {
        text org_id PK
        int category_id PK
        text name UK "unique per company"
    }
    PRODUCTS {
        text org_id PK, FK
        int product_id PK
        int category_id FK
        text name UK "unique per company"
        numeric list_price "today's price, >= 0"
    }
    ORDERS {
        text org_id PK, FK
        int order_id PK
        text order_no UK "unique per company"
        int customer_id FK
        date order_date
    }
    ORDER_ITEMS {
        text org_id PK, FK
        int order_id PK, FK
        int product_id PK, FK
        int quantity "> 0"
        numeric unit_price "price at time of sale"
    }
```

## Practice questions

Practice: 1 C, 2 A, 3 D, 4 B, 5 A, 6 C, 7 B, 8 D, 9 A, 10 C, 11 D, 12 C, 13 B, 14 B, 15 A

| # | Answer | Why |
| --- | --- | --- |
| 1 | C | Keep the customer's details in a customers table, one row per customer, and let orders point to it by key. The city is then stored in one place, so when a customer moves, one update is enough. A, B and D don't remove the copies, they only hide the problem. |
| 2 | A | It breaks 2NF. The key is (order_id, product_id), but product_name depends only on product_id, which is part of the key. That is a partial dependency. The fix is to keep the name only in the products table. |
| 3 | D | A thread that is already running keeps the old instructions, because project instructions load when the session starts. So I have to tell the running thread the new rule myself. New threads get the updated instructions automatically. |
| 4 | B | The tool takes only a few named questions and runs a reviewed, parameterized query for each one. This is the same design as my answer_business_question tool. A can still leak data and run heavy queries, a regex check (C) is easy to get around, and D makes the user approve every query, which is tiring. |
| 5 | A | The real problem is that the input is joined straight into the SQL string, which also opens the door to SQL injection. The fix is to send the name as a query parameter (like $1), so the driver handles quotes. |
| 6 | C | Never edit a migration file that has already run. Make a new numbered migration (like 002_...sql), so every database runs it once and in the right order. |
| 7 | B | In production it goes in a Worker secret, and for local work in a .dev.vars file that git ignores. A text binding in the config file (A) is not a secret, C is wrong because .dev.vars is never uploaded with a deploy, and KV (D) is not made for secrets. |
| 8 | D | Use a reviewer subagent with read-only tools. It reads all the files in its own context and gives the main session only a short verdict for each file. A skill (C) and the /review command (B) both fill the main session's context. |
| 9 | A | Return each table's columns, keys and links, and no sample rows. The result stays small and clear, so the model explains the design clearly. My Stockroom describe_schema works the same way. |
| 10 | C | First read the SQL myself, then work out the total for a small sample another way and compare. Two models agreeing (A) is not proof, "the numbers look right" (B) is a weak check, and a snapshot test (D) records a wrong result as the right one. |
| 11 | D | A many-to-many link needs a junction table, product_categories, with the key (product_id, category_id) and a foreign key on each side. A comma list (A) and an array (C) break 1NF and can't have foreign keys, and B duplicates the product's rows. |
| 12 | C | It breaks 1NF, because one cell holds more than one value. The fix is a customer_phones table with one row per number. Columns like phone2 and phone3 (D) are still a repeating group, not a real fix. |
| 13 | B | Save the unit_price on each order line at the time of sale. It is a planned copy, like order_items.unit_price in my database, and it is why the old Cooking Oil sales at 2,600 still show the right price. |
| 14 | B | Add CHECK (quantity > 0) and NOT NULL to the schema. Then the database itself stops every bad row, whichever way the data comes in. Zod only protects my own tools, not scripts or manual inserts. |
| 15 | A | Add a foreign key from orders.customer_id to customers, which restricts deletes by default. A customer with orders can't be deleted, so the order history stays. CASCADE (C) wipes the whole history, and a check only in the tool (B) doesn't stop deletes from other paths. |

## Reflection

- **What I learned:** I created a Neon account and a project called `learn-mcp`. Inside it I made three branches: `step-05` for the live server, `step-05-dev` for local work, and `step-05-test` for the tests. Each branch is its own copy of the database, so tests and experiments never touch the live data. I copied each branch's connection string into its own git-ignored file (`.dev.vars.production`, `.dev.vars` and `.dev.vars.test`).
- **What was hard and how I got past it:** Resetting a branch password and getting the connection string again was hard. When I reset the password on `step-05-test`, the old connection string stopped working. I learned that the password is part of the connection string, so after every reset I must copy the new string from the Neon dashboard and replace it in the right `.dev.vars` file. Then the tests connect again.
- **What I will learn next on my own:** In step 06 I will make the database ready for real customers:
  - **Hyperdrive:** fast, pooled connections from the Worker to Neon.
  - **Two roles:** an owner role that runs migrations, and a limited role for the server that can't change the tables.
  - **List tools with paging:** big results come in pages, so they don't flood the model.
  - **A write tool:** it checks the input and saves inside a transaction, so a write never half-saves.
  - **Row-level security:** Postgres itself shows each company only its own rows, even if my query has a bug.
