import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AskStreamEvent, WorkspaceMeta } from "../../lib/types.ts";
import {
  buildOpenAiChatPayload,
  extractSqlAndType,
  normalizeAnswerValue,
  runBrowserAskStream,
} from "./browser-engine.ts";

const sampleMeta: WorkspaceMeta = {
  workspace_id: "demo_retail",
  tables: [
    {
      name: "sales",
      source: "demo_retail.parquet",
      rows: 100,
      columns: [["Trạng thái", "VARCHAR", 4, ["đã xong", "Hoàn thành"]]],
    },
  ],
  readme: "",
  has_rulebook: false,
  rulebook_sha256: null,
};

describe("browser-engine helpers", () => {
  it("extracts TYPE and SQL fence cleanly", () => {
    const parsed = extractSqlAndType(
      "TYPE: number\n```sql\nSELECT COUNT(*) FROM sales\n```",
    );
    assert.equal(parsed.answerType, "number");
    assert.equal(parsed.sql, "SELECT COUNT(*) FROM sales");
  });

  it("omits seed for Gemini OpenAI-compat endpoint", () => {
    const gemini = buildOpenAiChatPayload(
      "models/gemini-3.5-flash-lite",
      "https://generativelanguage.googleapis.com/v1beta/openai",
      [{ role: "user", content: "hi" }],
      100,
    );
    assert.equal("seed" in gemini, false);

    const openRouter = buildOpenAiChatPayload(
      "google/gemini-2.5-flash",
      "https://openrouter.ai/api/v1",
      [{ role: "user", content: "hi" }],
      100,
    );
    assert.equal(openRouter.seed, 100);
  });

  it("normalizes scalars, lists, and tables", () => {
    const num = normalizeAnswerValue(
      {
        sql: "SELECT 42",
        columns: ["c"],
        rows: [[42]],
        total_rows_returned: 1,
        elapsed_ms: 1,
        error: null,
        missing_filter_values: [],
        sample_index: 0,
      },
      "number",
    );
    assert.equal(num.type, "number");
    assert.equal(num.value, 42);
  });
});

describe("runBrowserAskStream", () => {
  it("emits helpful error when BYOK API key is missing", async () => {
    const events: AskStreamEvent[] = [];
    const res = await runBrowserAskStream({
      question: "Count orders",
      questionId: "q1",
      mode: "fast",
      asOfDate: null,
      meta: sampleMeta,
      traps: [],
      rulebook: "",
      llmConfig: {
        baseUrl: "https://api.example.com/v1",
        model: "m",
        apiKey: "",
      },
      execSql: async (sql) => ({
        blocked: false,
        proof: {
          sql,
          columns: [],
          rows: [],
          total_rows_returned: 0,
          elapsed_ms: 1,
          error: null,
          missing_filter_values: [],
          sample_index: 0,
        },
      }),
      onEvent: (ev) => events.push(ev),
    });
    assert.equal(res, null);
    assert.equal(events.length, 1);
    assert.equal(events[0].event, "error");
  });

  it("performs fast 2/2 early-stop consensus with mocked fetch", async () => {
    const events: AskStreamEvent[] = [];
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  "TYPE: number\n```sql\nSELECT COUNT(*) AS n FROM sales\n```",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const res = await runBrowserAskStream({
      question: "Total rows?",
      questionId: "q2",
      mode: "fast",
      asOfDate: "2026-06-30",
      meta: sampleMeta,
      traps: [],
      rulebook: "",
      llmConfig: {
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
        model: "models/gemini-3.5-flash-lite",
        apiKey: "test-key",
      },
      execSql: async (sql) => ({
        blocked: false,
        proof: {
          sql,
          columns: ["n"],
          rows: [[3370]],
          total_rows_returned: 1,
          elapsed_ms: 3.1,
          error: null,
          missing_filter_values: [],
          sample_index: 0,
        },
      }),
      fetchImpl: mockFetch,
      onEvent: (ev) => events.push(ev),
    });

    assert.ok(res);
    assert.equal(res.status, "answered");
    assert.equal(res.answer, 3370);
    assert.equal(res.llm_calls_used, 2);
    assert.deepEqual(
      events.map((e) => e.event),
      ["wave_start", "sample_done", "sample_done", "vote_update", "final"],
    );
  });
});
