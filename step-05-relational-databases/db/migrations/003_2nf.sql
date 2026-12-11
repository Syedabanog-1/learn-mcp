-- 003_2nf.sql  SECOND NORMAL FORM
--
-- Rule: the table is in 1NF, and every non-key column depends on the WHOLE key,
-- not on just part of it.
--
-- The 1NF key is (org_id, order_no, product_name). What breaks the rule:
--   * order_date and all customer_* columns depend on order_no alone
--     (every line of one order repeats the same date and customer).
--   * category depends on product_name alone (and the "Beverage" typo shows
--     what happens when the same fact is typed again and again).
--   * unit_price and quantity DO depend on the whole key: they describe this
--     product in this order, so they stay on the order line.
--
-- Fix: split by what each column depends on. Orders (one row per order),
-- products (one row per product) and order lines (one row per product per order).

CREATE TABLE staging.orders_2nf (
  org_id         text NOT NULL,
  order_no       text NOT NULL,
  order_date     date NOT NULL,
  customer_name  text NOT NULL,
  customer_email text,
  customer_city  text,
  customer_phone text,
  PRIMARY KEY (org_id, order_no)
);

-- DISTINCT folds an order's lines into one row. If two lines of one order
-- disagreed (two dates, say), the primary key would reject the insert.
INSERT INTO staging.orders_2nf
SELECT DISTINCT org_id, order_no, order_date, customer_name, customer_email, customer_city, customer_phone
  FROM staging.sales_1nf;

CREATE TABLE staging.products_2nf (
  org_id       text NOT NULL,
  product_name text NOT NULL,
  category     text NOT NULL,
  PRIMARY KEY (org_id, product_name)
);

-- A product must have ONE category now, so we have to decide which spelling is
-- right. We keep the one used on the most rows ("Beverages", 7 rows, beats the
-- "Beverage" typo, 2 rows). Normalizing forces this decision; the flat sheet hid it.
INSERT INTO staging.products_2nf
SELECT DISTINCT ON (org_id, product_name) org_id, product_name, category
  FROM (SELECT org_id, product_name, category, count(*) AS uses
          FROM staging.sales_1nf
         GROUP BY org_id, product_name, category) AS counted
 ORDER BY org_id, product_name, uses DESC, category;

CREATE TABLE staging.order_lines_2nf (
  org_id       text          NOT NULL,
  order_no     text          NOT NULL,
  product_name text          NOT NULL,
  unit_price   numeric(10,2) NOT NULL CHECK (unit_price >= 0),
  quantity     integer       NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (org_id, order_no, product_name),
  FOREIGN KEY (org_id, order_no)     REFERENCES staging.orders_2nf (org_id, order_no),
  FOREIGN KEY (org_id, product_name) REFERENCES staging.products_2nf (org_id, product_name)
);

INSERT INTO staging.order_lines_2nf
SELECT org_id, order_no, product_name, unit_price, quantity
  FROM staging.sales_1nf;
