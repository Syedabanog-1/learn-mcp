import { describe, expect, it } from "vitest";
import { ALI, callMcp, callTool, textOf } from "./helpers";

// ALI's company (org-karachi) holds a copy of the demo data: 62 orders in 2026,
// 112 order lines, 752,400 in revenue. These tests run real SQL on a real
// Postgres database made for this test run (see test/global-setup.ts).

const ask = async (args: Record<string, unknown>) => (await callTool("answer_business_question", args, ALI)).result;

describe("the tool list", () => {
  it("has the three sales tools and the admin tool, all read-only, and no notes tools", async () => {
    const tools = (await callMcp("tools/list", {}, ALI)).body.result.tools;
    expect(tools.map((t: any) => t.name).sort()).toEqual(
      ["answer_business_question", "compare_designs", "describe_schema", "list_company_members"].sort(),
    );
    for (const t of tools) expect(t.annotations.readOnlyHint).toBe(true);
  });

  it("never accepts SQL: answer_business_question only takes a question name, dates and a limit", async () => {
    const tools = (await callMcp("tools/list", {}, ALI)).body.result.tools;
    const schema = tools.find((t: any) => t.name === "answer_business_question").inputSchema;
    expect(Object.keys(schema.properties).sort()).toEqual(["from", "limit", "question", "to"]);
    expect(schema.properties.question.enum).toHaveLength(10);
  });
});

describe("describe_schema", () => {
  it("lists the five tables with org_id in every primary and foreign key", async () => {
    const tables = (await callTool("describe_schema", {}, ALI)).result.structuredContent.tables;
    expect(tables.map((t: any) => t.table).sort()).toEqual(["categories", "customers", "order_items", "orders", "products"]);
    const items = tables.find((t: any) => t.table === "order_items");
    expect(items.primaryKey).toEqual(["org_id", "order_id", "product_id"]);
    for (const t of tables) {
      expect(t.primaryKey[0]).toBe("org_id");
      for (const fk of t.foreignKeys) expect(fk.columns[0]).toBe("org_id");
    }
    expect(tables.find((t: any) => t.table === "customers").rowsInYourCompany).toBe(8);
  });
});

describe("answer_business_question", () => {
  it("monthly_revenue: twelve months that add up to the whole year", async () => {
    const rows = (await ask({ question: "monthly_revenue" })).structuredContent.rows;
    expect(rows).toHaveLength(12);
    expect(rows[0].month).toBe("2026-01");
    expect(rows.reduce((sum: number, r: any) => sum + r.revenue, 0)).toBe(752400);
  });

  it("a date range narrows the answer to that period", async () => {
    const rows = (await ask({ question: "monthly_revenue", from: "2026-07-01", to: "2026-07-31" })).structuredContent.rows;
    expect(rows.map((r: any) => r.month)).toEqual(["2026-07"]);
  });

  it("best_customers respects the limit and sorts by revenue", async () => {
    const rows = (await ask({ question: "best_customers", limit: 3 })).structuredContent.rows;
    expect(rows).toHaveLength(3);
    expect(rows[0].revenue).toBeGreaterThanOrEqual(rows[1].revenue);
  });

  it("price_changes: Cooking Oil sold at 2600 and 2750, list price 2750", async () => {
    const rows = (await ask({ question: "price_changes" })).structuredContent.rows;
    expect(rows.find((r: any) => r.product === "Cooking Oil 5L")).toMatchObject({
      lowest_sale_price: 2600,
      highest_sale_price: 2750,
      current_list_price: 2750,
    });
  });

  it("revenue_by_category has the four clean categories (no 'Beverage' typo)", async () => {
    const rows = (await ask({ question: "revenue_by_category" })).structuredContent.rows;
    expect(rows.map((r: any) => r.category).sort()).toEqual(["Beverages", "Grocery", "Household", "Personal Care"]);
  });

  it("every one of the ten questions runs", async () => {
    const tools = (await callMcp("tools/list", {}, ALI)).body.result.tools;
    const names: string[] = tools.find((t: any) => t.name === "answer_business_question").inputSchema.properties.question.enum;
    for (const question of names) {
      const res = await ask({ question, from: "2026-12-01", to: "2026-12-31" });
      expect(res.isError, question).toBeFalsy();
    }
  });

  it("explains a from date after the to date instead of failing", async () => {
    const res = await ask({ question: "monthly_revenue", from: "2026-12-31", to: "2026-01-01" });
    expect(res.isError).toBe(true);
    expect(textOf({ result: res })).toContain("Swap them");
  });

  it("rejects a question that isn't on the list", async () => {
    const res = await ask({ question: "drop_all_tables" });
    expect(res?.isError ?? true).toBe(true);
  });
});

describe("compare_designs", () => {
  it("customer_cities: the flat sheet gives Bismillah Store two cities, the customers table one", async () => {
    const out = (await callTool("compare_designs", { question: "customer_cities" }, ALI)).result.structuredContent;
    expect(out.flat.find((r: any) => r.customer === "Bismillah Store").cities).toBe(2);
    expect(out.normalized.find((r: any) => r.customer === "Bismillah Store").city).toBe("Islamabad");
    expect(out.differences.join(" ")).toContain("Bismillah Store has 2 cities");
  });

  it("total_revenue: the flat sum misses the rows that hold several products", async () => {
    const out = (await callTool("compare_designs", { question: "total_revenue" }, ALI)).result.structuredContent;
    expect(out.normalized[0].revenue).toBe(752400);
    expect(out.flat[0].revenue).toBeLessThan(752400);
    expect(out.flat[0].rows_that_could_not_be_added).toBe(3);
  });

  it("revenue_by_category: points out the categories that aren't real", async () => {
    const out = (await callTool("compare_designs", { question: "revenue_by_category" }, ALI)).result.structuredContent;
    expect(out.differences.join(" ")).toContain('"Beverage"');
  });
});
