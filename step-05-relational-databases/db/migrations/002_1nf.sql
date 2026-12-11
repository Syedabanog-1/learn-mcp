-- 002_1nf.sql  FIRST NORMAL FORM
--
-- Rule: every cell holds ONE value of ONE type, there are no repeating groups,
-- and every row can be told apart by a key.
--
-- What breaks it in staging.flat_sales:
--   * product_name, unit_price, quantity and category sometimes hold a LIST
--     ("Sugar 1kg, Black Tea 950g" with "160, 1650" and "20, 3").
--   * unit_price and quantity are text, so "12" and "twelve" would both fit.
--   * line_id is just a row counter: nothing stops the same product appearing
--     twice in one order.
--
-- Fix: one row per product per order, real types, and a key made of the facts
-- that identify an order line: (org_id, order_no, product_name).

CREATE TABLE staging.sales_1nf (
  org_id         text          NOT NULL,
  order_no       text          NOT NULL,
  order_date     date          NOT NULL,
  customer_name  text          NOT NULL,
  customer_email text,
  customer_city  text,
  customer_phone text,
  product_name   text          NOT NULL,
  category       text          NOT NULL,
  unit_price     numeric(10,2) NOT NULL CHECK (unit_price >= 0),
  quantity       integer       NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (org_id, order_no, product_name)
);

-- unnest() walks the four lists side by side, so the 2nd product gets the 2nd
-- price and the 2nd quantity. When a multi-product row has only ONE category,
-- that list runs out early (NULL), so we fall back to its first category.
INSERT INTO staging.sales_1nf
  (org_id, order_no, order_date, customer_name, customer_email, customer_city, customer_phone,
   product_name, category, unit_price, quantity)
SELECT f.org_id,
       f.order_no,
       f.order_date,
       trim(f.customer_name),
       lower(trim(f.customer_email)),
       trim(f.customer_city),
       trim(f.customer_phone),
       trim(u.product),
       coalesce(nullif(trim(u.cat), ''), trim(split_part(f.category, ',', 1))),
       trim(u.price)::numeric(10,2),
       trim(u.qty)::integer
  FROM staging.flat_sales AS f
  CROSS JOIN LATERAL unnest(
         string_to_array(f.product_name, ','),
         string_to_array(f.unit_price, ','),
         string_to_array(f.quantity, ','),
         string_to_array(coalesce(f.category, ''), ',')
       ) AS u(product, price, qty, cat)
 WHERE u.product IS NOT NULL;
