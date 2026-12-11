import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { currentRole } from "../src/tenant";
import { ALI, BILAL, SARA, callMcp, callTool, textOf } from "./helpers";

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

describe("tenant isolation: each user sees only their own notes", () => {
  it("another user in the SAME company can't list, read, delete or read as a resource my note", async () => {
    const created = await callTool("create_note", { title: "Ali's private note", body: "secret" }, ALI);
    const id = created.result.structuredContent.id;

    const bilalList = await callTool("list_notes", {}, BILAL);
    expect(bilalList.result.structuredContent.notes.map((n: any) => n.id)).not.toContain(id);
    expect((await callTool("get_note", { id }, BILAL)).result.isError).toBe(true);
    expect((await callTool("delete_note", { id }, BILAL)).result.isError).toBe(true);
    expect((await callMcp("resources/read", { uri: `note://${id}` }, BILAL)).body.error).toBeDefined();
    const bilalResources = (await callMcp("resources/list", {}, BILAL)).body.result.resources;
    expect(bilalResources.map((r: any) => r.uri)).not.toContain(`note://${id}`);

    // Still there for Ali.
    expect((await callTool("get_note", { id }, ALI)).result.structuredContent.body).toBe("secret");
  });

  it("a user in ANOTHER company can't reach my note either", async () => {
    const id = (await callTool("create_note", { title: "Karachi only", body: "x" }, ALI)).result.structuredContent.id;
    expect((await callTool("get_note", { id }, SARA)).result.isError).toBe(true);
    expect((await callTool("list_notes", {}, SARA)).result.structuredContent.notes.map((n: any) => n.id)).not.toContain(id);
  });

  it("stores notes under org:<orgId>:user:<userId>:note:<noteId>", async () => {
    const id = (await callTool("create_note", { title: "Key check", body: "x" }, SARA)).result.structuredContent.id;
    expect(await env.NOTES.get(`org:org-lahore:user:user-sara:note:${id}`)).not.toBeNull();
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
