import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ConversationMessage } from "../../lib/types.ts";
import {
  cleanRewrittenQuestion,
  looksBrowserFollowup,
  sameQuestionText,
  summarizeBrowserHistory,
} from "./browser-context.ts";

describe("browser-context follow-up helpers", () => {
  it("detects true follow-ups and bypasses standalone questions including 'tháng vừa rồi'", () => {
    assert.equal(looksBrowserFollowup("còn tháng trước?"), true);
    assert.equal(looksBrowserFollowup("tách theo từng tháng"), true);
    assert.equal(looksBrowserFollowup("what about last month?"), true);
    assert.equal(looksBrowserFollowup("kết quả vừa rồi là của ai?"), true);
    assert.equal(looksBrowserFollowup("Top 10?"), true);

    assert.equal(
      looksBrowserFollowup("ai là người mua nhiều nhất tháng vừa rồi?"),
      false,
    );
    assert.equal(
      looksBrowserFollowup("Tổng doanh thu theo từng tháng dựa trên Ngày?"),
      false,
    );
  });

  it("summarizes up to 3 turns and skips unanswerable turns without SQL", () => {
    const msgs: ConversationMessage[] = [
      {
        id: "u1",
        conversation_id: "c1",
        workspace_id: "w1",
        seq: 1,
        role: "user",
        content: "Doanh thu tháng 5?",
        proof: null,
        created_at: "2026-06-01T00:00:00Z",
      },
      {
        id: "a1",
        conversation_id: "c1",
        workspace_id: "w1",
        seq: 2,
        role: "assistant",
        content: "",
        proof: {
          question_id: "q1",
          question: "Doanh thu tháng 5?",
          as_of_date: null,
          answer: 120000,
          confidence: 1,
          status: "answered",
          vote_groups: [],
          winning_proof: {
            sql: "SELECT SUM(amount) FROM sales",
            columns: ["s"],
            rows: [[120000]],
            total_rows_returned: 1,
            elapsed_ms: 2,
            error: null,
            missing_filter_values: [],
            sample_index: 0,
          },
          alternative_proofs: [],
          applied_rules: [],
          trap_warnings: [],
          thinking: null,
          elapsed_ms: 100,
          llm_calls_used: 2,
          mode: "fast",
        },
        created_at: "2026-06-01T00:00:01Z",
      },
      {
        id: "u2",
        conversation_id: "c1",
        workspace_id: "w1",
        seq: 3,
        role: "user",
        content: "Thời tiết hôm nay?",
        proof: null,
        created_at: "2026-06-01T00:01:00Z",
      },
      {
        id: "a2",
        conversation_id: "c1",
        workspace_id: "w1",
        seq: 4,
        role: "assistant",
        content: "",
        proof: {
          question_id: "q2",
          question: "Thời tiết hôm nay?",
          as_of_date: null,
          answer: null,
          confidence: 0,
          status: "unanswerable",
          vote_groups: [],
          winning_proof: null,
          alternative_proofs: [],
          applied_rules: [],
          trap_warnings: [],
          thinking: null,
          elapsed_ms: 10,
          llm_calls_used: 1,
          mode: "fast",
        },
        created_at: "2026-06-01T00:01:01Z",
      },
    ];

    const summary = summarizeBrowserHistory(msgs, 3);
    assert.equal(summary.length, 1);
    assert.equal(summary[0].question, "Doanh thu tháng 5?");
    assert.equal(summary[0].sql, "SELECT SUM(amount) FROM sales");
  });

  it("cleans rewritten text and rejects SQL leaks or no-op case changes", () => {
    assert.equal(cleanRewrittenQuestion("SELECT * FROM sales"), null);
    assert.equal(
      cleanRewrittenQuestion(
        '<think>ok</think>Question: "Doanh thu tháng 6 là bao nhiêu?"',
      ),
      "Doanh thu tháng 6 là bao nhiêu?",
    );
    assert.equal(
      sameQuestionText("Doanh thu tháng 6?", "doanh thu tháng 6"),
      true,
    );
  });
});
