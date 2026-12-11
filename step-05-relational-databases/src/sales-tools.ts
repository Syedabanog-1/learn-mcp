import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { withDb } from "./db";
import {
  COMPARISONS,
  COMPARISON_NAMES,
  QUESTIONS,
  QUESTION_NAMES,
  answerQuestion,
  compareDesigns,
  describeSchema,
  type Row,
} from "./sales";
import type { Identity } from "./tenant";
import { toolError } from "./tools";

// ---------- Shared schemas ----------

const IsoDate = z.iso.date();
const Cell = z.union([z.string(), z.number(), z.null()]);
const RowShape = z.record(z.string(), Cell);

/** Every tool here only reads: the model can call them freely, they change nothing. */
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** A short plain-text table, so the model (and a person reading the transcript) sees the answer. */
function textTable(rows: Row[], max = 15): string {
  if (!rows.length) return "(no rows)";
  const cols = Object.keys(rows[0]!);
  const lines = rows.slice(0, max).map((r) => cols.map((c) => `${c}: ${r[c] ?? "—"}`).join(" | "));
  if (rows.length > max) lines.push(`… and ${rows.length - max} more row(s) in structuredContent`);
  return lines.join("\n");
}

/** Database errors become a recoverable message instead of an opaque failure. */
async function safely<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (err) {
    console.error("sales tool failed:", (err as Error).message);
    return toolError("The sales database couldn't answer right now. Try again in a moment; if it keeps failing, tell the user.");
  }
}

const questionList = QUESTION_NAMES.map((n) => `${n} (${QUESTIONS[n].description})`).join("; ");
const comparisonList = COMPARISON_NAMES.map((n) => `${n} (${COMPARISONS[n].description})`).join("; ");

// ---------- Tools ----------

/**
 * Three read-only tools over the company's sales data in Neon. The company
 * (identity.orgId) comes from the verified token and goes into every query
 * as a parameter; no tool takes a company, a table name or SQL as input.
 */
export function registerSalesTools(server: McpServer, identity: Identity): void {
  server.registerTool(
    "describe_schema",
    {
      title: "Describe the sales database",
      description:
        "Describe the sales database's tables: what each is for, its columns and types, its primary, unique and foreign keys, " +
        "and how many rows your company has in it. Use this when the user asks how the data is organized, what a table holds, " +
        "how tables connect, or why the design is normalized. It returns the design, not sales figures: for figures use answer_business_question.",
      inputSchema: z.object({}),
      outputSchema: z.object({
        tables: z.array(
          z.object({
            table: z.string(),
            purpose: z.string(),
            rowsInYourCompany: z.number().int(),
            columns: z.array(z.object({ name: z.string(), type: z.string(), nullable: z.boolean() })),
            primaryKey: z.array(z.string()),
            unique: z.array(z.array(z.string())),
            foreignKeys: z.array(z.object({ columns: z.array(z.string()), references: z.object({ table: z.string(), columns: z.array(z.string()) }) })),
          }),
        ),
      }),
      annotations: READ_ONLY,
    },
    async () =>
      safely(async () => {
        const tables = await withDb((db) => describeSchema(db, identity.orgId));
        const text = tables
          .map(
            (t) =>
              `${t.table} (${t.rowsInYourCompany} rows): ${t.purpose}\n` +
              `  columns: ${t.columns.map((c) => c.name).join(", ")}\n` +
              `  primary key: (${t.primaryKey.join(", ")})` +
              t.foreignKeys.map((f) => `\n  (${f.columns.join(", ")}) -> ${f.references.table}(${f.references.columns.join(", ")})`).join(""),
          )
          .join("\n");
        return { content: [{ type: "text" as const, text }], structuredContent: { tables } };
      }),
  );

  server.registerTool(
    "answer_business_question",
    {
      title: "Answer a sales question",
      description:
        "Answer one of ten fixed business questions about your company's sales, optionally for a date range. " +
        `Pick the question that matches what the user asked: ${questionList}. ` +
        "For 'last month' or 'this year', work out the dates and pass from and to. " +
        "You can't send SQL or ask anything outside this list; if no question fits, tell the user which ones are available.",
      inputSchema: z.object({
        question: z.enum(QUESTION_NAMES).describe("Which question to answer."),
        from: IsoDate.optional().describe("First day to include, YYYY-MM-DD. Leave out for no start limit."),
        to: IsoDate.optional().describe("Last day to include, YYYY-MM-DD. Leave out for no end limit."),
        limit: z.number().int().min(1).max(50).default(10).describe("Most rows to return for top-N style questions (1-50)."),
      }),
      outputSchema: z.object({
        question: z.string(),
        description: z.string(),
        period: z.object({ from: z.string().nullable(), to: z.string().nullable() }),
        rows: z.array(RowShape),
        rowCount: z.number().int(),
      }),
      annotations: READ_ONLY,
    },
    async ({ question, from, to, limit }) => {
      if (from && to && from > to) return toolError(`"from" (${from}) is after "to" (${to}). Swap them and try again.`);
      return safely(async () => {
        const rows = await withDb((db) => answerQuestion(db, identity.orgId, question, { from, to }, limit));
        const period = { from: from ?? null, to: to ?? null };
        const heading = `${question}${from || to ? ` (${from ?? "start"} to ${to ?? "today"})` : ""}: ${rows.length} row(s)`;
        return {
          content: [{ type: "text" as const, text: `${heading}\n${textTable(rows)}` }],
          structuredContent: { question, description: QUESTIONS[question].description, period, rows, rowCount: rows.length },
        };
      });
    },
  );

  server.registerTool(
    "compare_designs",
    {
      title: "Compare the old spreadsheet with the normalized tables",
      description:
        "Run the same question on the company's old flat spreadsheet (staging.flat_sales) and on the normalized tables, " +
        "and list the differences and the anomalies the flat design causes. Use this when the user asks why the old " +
        "spreadsheet gave odd answers (for example a customer with two cities), or why normalization matters. " +
        `Questions: ${comparisonList}.`,
      inputSchema: z.object({
        question: z.enum(COMPARISON_NAMES).describe("Which question to run on both designs."),
      }),
      outputSchema: z.object({
        question: z.string(),
        description: z.string(),
        flat: z.array(RowShape),
        normalized: z.array(RowShape),
        differences: z.array(z.string()),
      }),
      annotations: READ_ONLY,
    },
    async ({ question }) =>
      safely(async () => {
        const result = await withDb((db) => compareDesigns(db, identity.orgId, question));
        const text =
          `${question}: ${COMPARISONS[question].description}\n\nDifferences:\n- ${result.differences.join("\n- ")}\n\n` +
          `Flat spreadsheet:\n${textTable(result.flat)}\n\nNormalized tables:\n${textTable(result.normalized)}`;
        return {
          content: [{ type: "text" as const, text }],
          structuredContent: { question, description: COMPARISONS[question].description, ...result },
        };
      }),
  );
}
