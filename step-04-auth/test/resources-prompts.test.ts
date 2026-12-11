import { createMcpHandler } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { buildServer } from "../src/server";
import { ALI, callMcp, callTool } from "./helpers";

async function newNote(title: string, category = "meeting") {
  const res = await callTool("create_note", { title, body: `Body of ${title}`, category });
  return res.result.structuredContent.id as string;
}

describe("resources: each note at note://{id}", () => {
  it("advertises the note://{id} resource template", async () => {
    const { body } = await callMcp("resources/templates/list");
    const templates = body.result.resourceTemplates.map((t: any) => t.uriTemplate);
    expect(templates).toContain("note://{id}");
  });

  it("lists a new note as a resource and reads its text back", async () => {
    const id = await newNote("Lahore Traders visit");
    const list = await callMcp("resources/list");
    const entry = list.body.result.resources.find((r: any) => r.uri === `note://${id}`);
    expect(entry).toBeDefined();
    expect(entry.name).toBe("Lahore Traders visit");
    expect(entry.mimeType).toBe("text/markdown");

    const read = await callMcp("resources/read", { uri: `note://${id}` });
    const contents = read.body.result.contents[0];
    expect(contents.uri).toBe(`note://${id}`);
    expect(contents.text).toContain("# Lahore Traders visit");
    expect(contents.text).toContain("Body of Lahore Traders visit");
  });

  it("returns an error, not a crash, for a note that doesn't exist", async () => {
    const read = await callMcp("resources/read", { uri: "note://00000000-0000-4000-8000-000000000000" });
    expect(read.body.error).toBeDefined();
  });
});

describe("prompt: summarize_notes", () => {
  it("is listed with an optional tag argument", async () => {
    const { body } = await callMcp("prompts/list");
    const prompt = body.result.prompts.find((p: any) => p.name === "summarize_notes");
    expect(prompt).toBeDefined();
    const tag = prompt.arguments.find((a: any) => a.name === "tag");
    expect(tag.required).toBeFalsy();
  });

  it("tells the model to use the notes tools, filtered by the tag", async () => {
    const { body } = await callMcp("prompts/get", { name: "summarize_notes", arguments: { tag: "follow_up" } });
    const text = body.result.messages[0].content.text as string;
    expect(text).toContain('list_notes tool with category "follow_up"');
    expect(text).toContain("get_note");
    expect(text).toContain("note://{id}");
  });

  it("treats an empty tag as all notes (Claude sends \"\" when the field is left empty)", async () => {
    const { body } = await callMcp("prompts/get", { name: "summarize_notes", arguments: { tag: "" } });
    expect(body.error).toBeUndefined();
    expect(body.result.messages[0].content.text).toContain("all my account notes");
  });

  it("treats a null or blank tag as all notes (some clients send these for an empty field)", async () => {
    for (const tag of [null, "   "]) {
      const { body } = await callMcp("prompts/get", { name: "summarize_notes", arguments: { tag } });
      expect(body.error).toBeUndefined();
      expect(body.result.messages[0].content.text).toContain("all my account notes");
    }
  });

  it("accepts a tag with spaces around it", async () => {
    const { body } = await callMcp("prompts/get", { name: "summarize_notes", arguments: { tag: " call " } });
    expect(body.result.messages[0].content.text).toContain('"call"');
  });

  it("rejects an unknown tag with a clear message", async () => {
    const { body } = await callMcp("prompts/get", { name: "summarize_notes", arguments: { tag: "gossip" } });
    expect(body.error.message).toContain("tag");
  });

  it("works without a tag", async () => {
    const { body } = await callMcp("prompts/get", { name: "summarize_notes", arguments: {} });
    expect(body.result.messages[0].content.text).toContain("all my account notes");
  });
});

describe("list-changed notification wiring", () => {
  // The real stream is shown with two curl commands against `npm run dev`
  // (see NOTES.md). Inside Vitest, Workers forbid one request from reading a
  // stream written by another request, so here we check the wiring instead:
  // creating or deleting a note must call onNotesChanged, which src/index.ts
  // connects to mcpHandler.notify.resourcesChanged().
  it("calls onNotesChanged once when a note is created and once when it is deleted", async () => {
    let changes = 0;
    const handler = createMcpHandler(() => buildServer({ identity: ALI, onNotesChanged: () => changes++ }));
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await handler.fetch(
        new Request("https://example.com/mcp", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
        }),
      );
      const text = await res.text();
      const json = text.trimStart().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data:"))!.slice(5);
      return JSON.parse(json);
    };

    const created = await call("create_note", { title: "Wiring check", body: "x" });
    expect(changes).toBe(1);
    await call("list_notes", {});
    expect(changes).toBe(1); // reads don't notify
    await call("delete_note", { id: created.result.structuredContent.id });
    expect(changes).toBe(2);
  });
});
