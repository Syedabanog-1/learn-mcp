import { describe, expect, it } from "vitest";
import { callMcp, callTool, textOf } from "./helpers";

const MISSING_ID = "00000000-0000-4000-8000-000000000000";

describe("tool definitions", () => {
  it("lists the four notes tools and the admin tool", async () => {
    const { body } = await callMcp("tools/list");
    const names = body.result.tools.map((t: any) => t.name).sort();
    expect(names).toEqual(["create_note", "delete_note", "get_note", "list_company_members", "list_notes"]);
  });

  it("marks read tools read-only and delete_note destructive", async () => {
    const { body } = await callMcp("tools/list");
    const byName = Object.fromEntries(body.result.tools.map((t: any) => [t.name, t]));
    expect(byName.list_notes.annotations.readOnlyHint).toBe(true);
    expect(byName.get_note.annotations.readOnlyHint).toBe(true);
    expect(byName.create_note.annotations.readOnlyHint).toBe(false);
    expect(byName.delete_note.annotations.destructiveHint).toBe(true);
  });

  it("gives every tool a description, an input schema and an output schema", async () => {
    const { body } = await callMcp("tools/list");
    for (const tool of body.result.tools) {
      expect(tool.description.length).toBeGreaterThan(40);
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.outputSchema.type).toBe("object");
    }
  });
});

describe("notes lifecycle (stored in KV)", () => {
  it("creates, lists, reads and deletes a note, with structured content each time", async () => {
    const created = await callTool("create_note", {
      title: "Karachi Foods: price list by Friday",
      body: "Called Ali at Karachi Foods. He wants the new price list by Friday.",
      category: "call",
    });
    expect(created.result.isError).toBeFalsy();
    const id = created.result.structuredContent.id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(textOf(created)).toContain(id);

    const listed = await callTool("list_notes", {});
    expect(listed.result.structuredContent.notes.map((n: any) => n.id)).toContain(id);

    const onlyCalls = await callTool("list_notes", { category: "meeting" });
    expect(onlyCalls.result.structuredContent.notes.map((n: any) => n.id)).not.toContain(id);

    const read = await callTool("get_note", { id });
    expect(read.result.structuredContent.body).toContain("Called Ali");
    expect(read.result.structuredContent.category).toBe("call");

    const deleted = await callTool("delete_note", { id });
    expect(deleted.result.structuredContent).toEqual({ deleted: true, id });

    const afterDelete = await callTool("get_note", { id });
    expect(afterDelete.result.isError).toBe(true);
  });

  it("defaults the category to general", async () => {
    const created = await callTool("create_note", { title: "Reminder", body: "Check stock levels." });
    expect(created.result.structuredContent.category).toBe("general");
  });
});

describe("useful, recoverable errors", () => {
  it("get_note on a missing id tells the model to call list_notes", async () => {
    const res = await callTool("get_note", { id: MISSING_ID });
    expect(res.result.isError).toBe(true);
    expect(textOf(res)).toContain("list_notes");
  });

  it("delete_note on a missing id says nothing was deleted", async () => {
    const res = await callTool("delete_note", { id: MISSING_ID });
    expect(res.result.isError).toBe(true);
    expect(textOf(res)).toContain("nothing was deleted");
  });

  it("rejects bad input before the tool runs", async () => {
    const badId = await callTool("get_note", { id: "abc" });
    const emptyTitle = await callTool("create_note", { title: "", body: "x" });
    const badCategory = await callTool("create_note", { title: "t", body: "b", category: "gossip" });
    const tooMany = await callTool("list_notes", { limit: 500 });
    for (const res of [badId, emptyTitle, badCategory, tooMany]) {
      const failed = res.error !== undefined || res.result?.isError === true;
      expect(failed).toBe(true);
    }
  });
});

describe("stateless server", () => {
  it("20 concurrent creates each get back their own note", async () => {
    const titles = Array.from({ length: 20 }, (_, i) => `Concurrent note ${i + 1}`);
    const results = await Promise.all(titles.map((title) => callTool("create_note", { title, body: title })));
    results.forEach((res, i) => expect(res.result.structuredContent.title).toBe(titles[i]));
  });
});
