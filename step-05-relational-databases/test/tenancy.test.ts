import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { withDb } from "../src/db";
import { currentRole } from "../src/tenant";
import { ALI, BILAL, SARA, callTool, textOf } from "./helpers";

async function seedCompanies() {
  const now = new Date().toISOString();
  const db = env.AUTH_DB;
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)").bind("user-ali", "Ali", "ali@karachi.test", now, now),
    db.prepare("INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)").bind("user-bilal", "Bilal", "bilal@karachi.test", now, now),
    db.prepare("INSERT OR IGNORE INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)").bind("user-sara", "Sara", "sara@lahore.test", now, now),
    db.prepare("INSERT OR IGNORE INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)").bind("org-karachi", "Karachi Foods", "karachi", now),
    db.prepare("INSERT OR IGNORE INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)").bind("org-lahore", "Lahore Traders", "lahore", now),
    db.prepare("INSERT OR IGNORE INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)").bind("m1", "org-karachi", "user-ali", "admin", now),
    db.prepare("INSERT OR IGNORE INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)").bind("m2", "org-karachi", "user-bilal", "member", now),
    db.prepare("INSERT OR IGNORE INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)").bind("m3", "org-lahore", "user-sara", "admin", now),
  ]);
}

describe("tenant isolation: each company sees only its own sales", () => {
  it("a user in ANOTHER company sees only that company's sales", async () => {
    const sara = await callTool("answer_business_question", { question: "average_order_value" }, SARA);
    expect(sara.result.structuredContent.rows[0]).toMatchObject({ orders: 1, revenue: 9000 });
    const customers = await callTool("answer_business_question", { question: "best_customers" }, SARA);
    expect(customers.result.structuredContent.rows.map((r: any) => r.customer)).toEqual(["Lahore Only Cloth House"]);
  });

  it("two users in the SAME company see the same company data", async () => {
    const ali = await callTool("answer_business_question", { question: "average_order_value" }, ALI);
    const bilal = await callTool("answer_business_question", { question: "average_order_value" }, BILAL);
    expect(ali.result.structuredContent.rows).toEqual(bilal.result.structuredContent.rows);
    expect(ali.result.structuredContent.rows[0].revenue).toBe(752400);
  });

  it("describe_schema counts only the caller's own rows", async () => {
    const tables = (await callTool("describe_schema", {}, SARA)).result.structuredContent.tables;
    expect(tables.find((t: any) => t.table === "customers").rowsInYourCompany).toBe(1);
  });

  it("compare_designs finds no old spreadsheet for a company that never imported one", async () => {
    const res = await callTool("compare_designs", { question: "customer_cities" }, SARA);
    expect(res.result.structuredContent.flat).toEqual([]);
    expect(res.result.structuredContent.differences.join(" ")).toContain("nothing to compare");
  });

  it("the database itself refuses a row that points at another company's row", async () => {
    // order_items' foreign key includes org_id, so a Lahore line can't use a Karachi order.
    const karachiOrder = await withDb((db) => db.query("SELECT order_id FROM orders WHERE org_id = 'org-karachi' LIMIT 1"));
    const lahoreProduct = await withDb((db) => db.query("SELECT product_id FROM products WHERE org_id = 'org-lahore' LIMIT 1"));
    await expect(
      withDb((db) =>
        db.query("INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price) VALUES ('org-lahore', $1, $2, 1, 1)", [
          karachiOrder.rows[0].order_id,
          lahoreProduct.rows[0].product_id,
        ]),
      ),
    ).rejects.toThrow(/foreign key/);
  });
});

describe("roles", () => {
  beforeAll(seedCompanies);

  it("an admin can list the people in their own company only", async () => {
    const res = await callTool("list_company_members", {}, ALI);
    expect(res.result.isError).toBeFalsy();
    const emails = res.result.structuredContent.members.map((m: any) => m.email).sort();
    expect(emails).toEqual(["ali@karachi.test", "bilal@karachi.test"]);
  });

  it("a member gets a clear 403-style error from the admin tool", async () => {
    const res = await callTool("list_company_members", {}, BILAL);
    expect(res.result.isError).toBe(true);
    expect(textOf(res)).toContain("403 Forbidden");
  });

  it("reads the current role from the membership table, so a change applies on the next call", async () => {
    expect(await currentRole(env.AUTH_DB, "user-bilal", "org-karachi")).toBe("member");
    await env.AUTH_DB.prepare("UPDATE member SET role = 'admin' WHERE id = 'm2'").run();
    expect(await currentRole(env.AUTH_DB, "user-bilal", "org-karachi")).toBe("admin");
    await env.AUTH_DB.prepare("DELETE FROM member WHERE id = 'm2'").run();
    expect(await currentRole(env.AUTH_DB, "user-bilal", "org-karachi")).toBeNull();
    // Bilal was never a member of Lahore Traders.
    expect(await currentRole(env.AUTH_DB, "user-bilal", "org-lahore")).toBeNull();
  });
});

describe("the /mcp endpoint requires sign-in", () => {
  it("answers 401 with a WWW-Authenticate header that points to the protected resource metadata", async () => {
    const res = await exports.default!.fetch("http://localhost:5173/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("resource_metadata=");
  });

  it("rejects a made-up bearer token", async () => {
    const res = await exports.default!.fetch("http://localhost:5173/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer not-a-real-token" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(401);
  });

  it("publishes protected resource metadata naming /mcp and the authorization server", async () => {
    const res = await exports.default!.fetch("http://localhost:5173/.well-known/oauth-protected-resource");
    const meta = (await res.json()) as any;
    expect(meta.resource).toBe("http://localhost:5173/mcp");
    expect(meta.authorization_servers[0]).toBe("http://localhost:5173/api/auth");
  });
});
