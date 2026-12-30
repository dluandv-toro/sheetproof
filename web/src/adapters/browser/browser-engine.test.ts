import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AskStreamEvent, WorkspaceMeta } from "../../lib/types.ts";
import {
  buildBrowserQuestionHints,
  buildBrowserSystemPrompt,
  buildOpenAiChatPayload,
  extractSqlAndType,
  isGeminiOpenAiBaseUrl,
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

    // Spoofed URL containing Gemini hostname in path must NOT match Gemini endpoint
    assert.equal(
      isGeminiOpenAiBaseUrl(
        "https://evil.example/generativelanguage.googleapis.com/v1",
      ),
      false,
    );
    assert.equal(
      isGeminiOpenAiBaseUrl(
        "https://generativelanguage.googleapis.com/v1beta/openai",
      ),
      true,
    );
    const spoofed = buildOpenAiChatPayload(
      "m",
      "https://evil.example/generativelanguage.googleapis.com/v1",
      [{ role: "user", content: "hi" }],
      100,
    );
    assert.equal(spoofed.seed, 100);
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

  it("rewrites follow-up questions using prior history and counts rewrite in Guard 1 budget", async () => {
    const events: AskStreamEvent[] = [];
    const seenPrompts: string[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as {
        messages: Array<{ role: string; content: string }>;
      };
      const userMsg =
        parsed.messages[parsed.messages.length - 1]?.content ?? "";
      seenPrompts.push(userMsg);
      const isRewrite =
        parsed.messages[0]?.content.includes("rewrite follow-up");
      const reply = isRewrite
        ? "Doanh thu tháng 5 là bao nhiêu?"
        : "TYPE: number\n```sql\nSELECT 500 AS rev\n```";
      return new Response(
        JSON.stringify({ choices: [{ message: { content: reply } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const res = await runBrowserAskStream({
      question: "còn tháng trước?",
      questionId: "q3",
      mode: "fast",
      asOfDate: "2026-06-30",
      meta: sampleMeta,
      traps: [],
      rulebook: "",
      history: [
        {
          question: "Doanh thu tháng 6 là bao nhiêu?",
          sql: "SELECT SUM(amount) FROM sales",
          answerSummary: "1000",
        },
      ],
      llmConfig: {
        baseUrl: "https://api.example.com/v1",
        model: "m",
        apiKey: "k",
      },
      execSql: async (sql) => ({
        blocked: false,
        proof: {
          sql,
          columns: ["rev"],
          rows: [[500]],
          total_rows_returned: 1,
          elapsed_ms: 1,
          error: null,
          missing_filter_values: [],
          sample_index: 0,
        },
      }),
      fetchImpl: mockFetch,
      onEvent: (ev) => events.push(ev),
    });

    assert.ok(res);
    assert.equal(res.resolved_question, "Doanh thu tháng 5 là bao nhiêu?");
    assert.equal(res.llm_calls_used, 3);
    assert.equal(events[0].event, "rewrite");
    assert.ok(seenPrompts.some((p) => p === "Doanh thu tháng 5 là bao nhiêu?"));
  });
});

describe("buildBrowserQuestionHints (Package 3.1 0-LLM hints)", () => {
  it("matches Vietnamese status/sample values and notes excluded tables", () => {
    const metaWithExcluded: WorkspaceMeta = {
      ...sampleMeta,
      excluded_tables: {
        sales__excluded: {
          source_table: "sales",
          rows: 2,
          reasons: { total_row: 2 },
        },
      },
    };
    const hints = buildBrowserQuestionHints(
      "Co bao nhieu don da xong?",
      metaWithExcluded,
      [
        {
          code: "STATUS_FINGERPRINTS",
          severity: "high",
          scope: "workspace",
          title: "Status shift",
          detail: "Status shifted",
          table: "sales",
          column: "Trạng thái",
          affected_rows: 10,
          sample_rows: [{ status: "đã xong" }, { status: "Hoàn thành" }],
        },
      ],
    );
    assert.ok(hints.some((h) => h.includes(`"sales"."Trạng thái": 'đã xong'`)));
    assert.ok(hints.some((h) => h.includes("strip_accents")));
    assert.ok(hints.some((h) => h.includes("__excluded")));

    const prompt = buildBrowserSystemPrompt(
      metaWithExcluded,
      [],
      "",
      null,
      "Co bao nhieu don da xong?",
    );
    assert.ok(prompt.includes("Matched value hints:"));
  });

  it("returns empty array when no values or excluded tables match", () => {
    assert.deepEqual(
      buildBrowserQuestionHints(
        "What is the weather tomorrow?",
        sampleMeta,
        [],
      ),
      [],
    );
  });

  it("includes truncated Workspace notes (README) in system prompt", () => {
    const longReadme = `Ghi chú cửa hàng: ${"x".repeat(4500)}`;
    const prompt = buildBrowserSystemPrompt(
      { ...sampleMeta, readme: longReadme },
      [],
      "",
      null,
      "Total?",
    );
    assert.ok(prompt.includes("Workspace notes (README):"));
    assert.ok(prompt.includes("Ghi chú cửa hàng:"));
    assert.ok(!prompt.includes("x".repeat(4001)));
  });
});
