-- 004_3nf.sql  THIRD NORMAL FORM: the tables the server uses
--
-- Rule: the table is in 2NF, and no non-key column depends on ANOTHER non-key
-- column (no "transitive" dependency: key -> A -> B).
--
-- What breaks it in the 2NF tables:
--   * orders_2nf: order_no -> customer_name -> customer_email, city, phone.
--     The customer's details depend on the customer, not on the order, so
--     Bismillah Store's city is still copied onto every one of its orders.
--   * products_2nf: a category is its own thing (it could later have a
--     manager or a tax rate), stored as free text that can be mistyped.
--
-- Fix: customers and categories get their own tables, and orders and products
-- point at them by id. Every fact is now stored exactly once.
--
-- Tenancy (book lesson 19.7): every row belongs to one company (org_id, the
-- company from step 4), and org_id is part of EVERY primary key and EVERY
-- foreign key. A row can therefore only ever point at a row of its own company.
--
-- These tables live in the default `public` schema. The sample data goes into
-- a demo company, 'org_demo'; scripts/seed-company.ts copies it into yours.

CREATE TABLE customers (
  org_id      text    NOT NULL,
  customer_id integer GENERATED ALWAYS AS IDENTITY,
  name        text    NOT NULL CHECK (length(trim(name)) > 0),
  email       text             CHECK (email LIKE '%_@_%'),
  city        text,
  phone       text,
  PRIMARY KEY (org_id, customer_id),
  UNIQUE (org_id, name),
  UNIQUE (org_id, email)
);

CREATE TABLE categories (
  org_id      text    NOT NULL,
  category_id integer GENERATED ALWAYS AS IDENTITY,
  name        text    NOT NULL CHECK (length(trim(name)) > 0),
  PRIMARY KEY (org_id, category_id),
  UNIQUE (org_id, name)
);

CREATE TABLE products (
  org_id      text          NOT NULL,
  product_id  integer       GENERATED ALWAYS AS IDENTITY,
  category_id integer       NOT NULL,
  name        text          NOT NULL CHECK (length(trim(name)) > 0),
  -- Today's catalog price. Past sales keep their own price on order_items.
  list_price  numeric(10,2) NOT NULL CHECK (list_price >= 0),
  PRIMARY KEY (org_id, product_id),
  UNIQUE (org_id, name),
  FOREIGN KEY (org_id, category_id) REFERENCES categories (org_id, category_id)
);

CREATE TABLE orders (
  org_id      text    NOT NULL,
  order_id    integer GENERATED ALWAYS AS IDENTITY,
  order_no    text    NOT NULL,
  customer_id integer NOT NULL,
  order_date  date    NOT NULL CHECK (order_date >= DATE '2000-01-01'),
  PRIMARY KEY (org_id, order_id),
  UNIQUE (org_id, order_no),
  -- RESTRICT: a customer with orders can't be deleted, so order history is never orphaned.
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, customer_id) ON DELETE RESTRICT
);

CREATE TABLE order_items (
  org_id     text          NOT NULL,
  order_id   integer       NOT NULL,
  product_id integer       NOT NULL,
  quantity   integer       NOT NULL CHECK (quantity > 0),
  -- A deliberate COPY of the price at the time of sale (a planned break from 3NF):
  -- when the catalog price changes, last year's invoices must not change with it.
  -- Cooking Oil shows why: 2600 until June, 2750 from July.
  unit_price numeric(10,2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, product_id),
  -- CASCADE: deleting an order deletes its lines (they mean nothing alone).
  FOREIGN KEY (org_id, order_id)   REFERENCES orders (org_id, order_id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, product_id) ON DELETE RESTRICT
);

-- ---------------------------------------------------------------------------
-- Move the demo company's data from the 2NF tables into the 3NF tables.
-- ---------------------------------------------------------------------------

INSERT INTO categories (org_id, name)
SELECT DISTINCT org_id, category FROM staging.products_2nf;

-- One row per customer. Bismillah Store has two cities in the old rows, so we
-- must decide: the city on its MOST RECENT order is the current one.
INSERT INTO customers (org_id, name, email, city, phone)
SELECT DISTINCT ON (org_id, customer_name)
       org_id, customer_name, customer_email, customer_city, customer_phone
  FROM staging.orders_2nf
 ORDER BY org_id, customer_name, order_date DESC, order_no DESC;

-- Today's list price = the price on the product's most recent sale.
INSERT INTO products (org_id, category_id, name, list_price)
SELECT p.org_id, c.category_id, p.product_name, latest.unit_price
  FROM staging.products_2nf AS p
  JOIN categories AS c ON c.org_id = p.org_id AND c.name = p.category
  JOIN LATERAL (
        SELECT l.unit_price
          FROM staging.order_lines_2nf AS l
          JOIN staging.orders_2nf AS o ON o.org_id = l.org_id AND o.order_no = l.order_no
         WHERE l.org_id = p.org_id AND l.product_name = p.product_name
         ORDER BY o.order_date DESC, o.order_no DESC
         LIMIT 1
       ) AS latest ON true;

INSERT INTO orders (org_id, order_no, customer_id, order_date)
SELECT o.org_id, o.order_no, c.customer_id, o.order_date
  FROM staging.orders_2nf AS o
  JOIN customers AS c ON c.org_id = o.org_id AND c.name = o.customer_name;

INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT l.org_id, o.order_id, p.product_id, l.quantity, l.unit_price
  FROM staging.order_lines_2nf AS l
  JOIN orders   AS o ON o.org_id = l.org_id AND o.order_no = l.order_no
  JOIN products AS p ON p.org_id = l.org_id AND p.name = l.product_name;
