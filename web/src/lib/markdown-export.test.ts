import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMarkdownExportFilename,
  formatConversationMarkdown,
} from "./markdown-export.ts";
import type { ConversationMessage, ConversationSummary } from "./types.ts";

const baseConv: ConversationSummary = {
  id: "conv_123",
  workspace_id: "banggia",
  title: "Doanh thu tháng 6 theo trạng thái",
  is_default: false,
  message_count: 2,
  created_at: "2026-12-22T01:00:00Z",
  updated_at: "2026-12-22T01:05:00Z",
};

describe("buildMarkdownExportFilename", () => {
  it("normalizes Vietnamese diacritics and special characters safely", () => {
    assert.equal(
      buildMarkdownExportFilename("banggia", "Đơn hàng đã xong / T6?"),
      "banggia-don-hang-da-xong-t6.md",
    );
    assert.equal(
      buildMarkdownExportFilename("shop_test", ""),
      "shop-test-thread.md",
    );
  });
});

describe("formatConversationMarkdown", () => {
  it("exports scalar, SQL lineage, applied rules, and Vietnamese content cleanly", () => {
    const messages: ConversationMessage[] = [
      {
        id: "m1",
        conversation_id: "conv_123",
        workspace_id: "banggia",
        seq: 1,
        role: "user",
        content: "Còn trạng thái đã xong?",
        mode: "fast",
        as_of_date: "2026-06-10",
        proof: null,
        created_at: "2026-12-22T01:00:00Z",
      },
      {
        id: "m2",
        conversation_id: "conv_123",
        workspace_id: "banggia",
        seq: 2,
        role: "assistant",
        content: "",
        mode: "fast",
        as_of_date: "2026-06-10",
        proof: {
          question_id: "q1",
          question: "Còn trạng thái đã xong?",
          resolved_question: "Có bao nhiêu đơn hàng đã xong?",
          as_of_date: "2026-06-10",
          answer: 19773,
          confidence: 1,
          status: "answered",
          vote_groups: [
            {
              key: "k",
              type: "number",
              answer: 19773,
              count: 2,
              sample_indices: [0, 1],
            },
          ],
          winning_proof: {
            sql: "SELECT COUNT(*) FROM orders WHERE status = 'đã xong'",
            columns: ["cnt"],
            rows: [[19773]],
            total_rows_returned: 1,
            elapsed_ms: 5.2,
            error: null,
            missing_filter_values: [],
            sample_index: 0,
            lineage: { tables: ["orders"], columns: ["status"] },
          },
          alternative_proofs: [],
          applied_rules: ["Exclude cancelled orders"],
          trap_warnings: [],
          thinking: null,
          elapsed_ms: 1420,
          llm_calls_used: 2,
          mode: "fast",
        },
        created_at: "2026-12-22T01:00:02Z",
      },
    ];

    const md = formatConversationMarkdown({
      workspaceId: "banggia",
      workspaceLabel: "Bang Gia",
      conversation: baseConv,
      messages,
      exportedAt: "2026-12-22T12:00:00Z",
    });

    assert.equal(md.includes("[object Object]"), false);
    assert.ok(md.includes("# Doanh thu tháng 6 theo trạng thái"));
    assert.ok(md.includes("Bang Gia (`banggia`)"));
    assert.ok(
      md.includes("Interpreted in context: *Có bao nhiêu đơn hàng đã xong?*"),
    );
    assert.ok(md.includes("**19,773**"));
    assert.ok(
      md.includes(
        "```sql\nSELECT COUNT(*) FROM orders WHERE status = 'đã xong'\n```",
      ),
    );
    assert.ok(md.includes("Lineage — tables: `orders` · columns: `status`"));
    assert.ok(md.includes("- Exclude cancelled orders"));
  });

  it("formats tables with pipe escaping and truncates past 50 rows", () => {
    const rows = Array.from({ length: 55 }, (_, i) => [
      `Item | ${i + 1}`,
      (i + 1) * 1000,
    ]);
    const messages: ConversationMessage[] = [
      {
        id: "m1",
        conversation_id: "conv_123",
        workspace_id: "banggia",
        seq: 1,
        role: "user",
        content: "List items",
        proof: null,
        created_at: "2026-12-22T01:00:00Z",
      },
      {
        id: "m2",
        conversation_id: "conv_123",
        workspace_id: "banggia",
        seq: 2,
        role: "assistant",
        content: "",
        proof: {
          question_id: "q2",
          question: "List items",
          as_of_date: null,
          answer: { columns: ["Item", "Total"], rows },
          confidence: 1,
          status: "answered",
          vote_groups: [],
          winning_proof: {
            sql: "SELECT item, total FROM sales",
            columns: ["Item", "Total"],
            rows,
            total_rows_returned: 55,
            elapsed_ms: 8.1,
            error: null,
            missing_filter_values: [],
            sample_index: 0,
          },
          alternative_proofs: [],
          applied_rules: [],
          trap_warnings: [],
          thinking: null,
          elapsed_ms: 900,
          llm_calls_used: 2,
          mode: "fast",
        },
        created_at: "2026-12-22T01:00:01Z",
      },
    ];

    const md = formatConversationMarkdown({
      workspaceId: "banggia",
      conversation: baseConv,
      messages,
      exportedAt: "2026-12-22T12:00:00Z",
    });

    assert.equal(md.includes("[object Object]"), false);
    assert.ok(md.includes("| Item \\| 1 | 1,000 |"));
    assert.ok(md.includes("_Showing 50 of 55 rows._"));
  });

  it("formats list answers and abstain candidate SQL proofs", () => {
    const messages: ConversationMessage[] = [
      {
        id: "m1",
        conversation_id: "conv_123",
        workspace_id: "banggia",
        seq: 1,
        role: "user",
        content: "Top items?",
        proof: null,
        created_at: "2026-12-22T01:00:00Z",
      },
      {
        id: "m2",
        conversation_id: "conv_123",
        workspace_id: "banggia",
        seq: 2,
        role: "assistant",
        content: "",
        proof: {
          question_id: "q3",
          question: "Top items?",
          as_of_date: null,
          answer: ["Mì Hảo Hảo", "Coca Cola"],
          confidence: 0.5,
          status: "abstain",
          abstain_reason: "conflicting",
          total_samples: 2,
          vote_groups: [
            {
              key: "a",
              type: "list",
              answer: ["Mì Hảo Hảo", "Coca Cola"],
              count: 1,
              sample_indices: [0],
            },
            {
              key: "b",
              type: "list",
              answer: ["Pepsi"],
              count: 1,
              sample_indices: [1],
            },
          ],
          winning_proof: null,
          alternative_proofs: [
            {
              sql: "SELECT name FROM items LIMIT 2",
              columns: ["name"],
              rows: [["Mì Hảo Hảo"], ["Coca Cola"]],
              total_rows_returned: 2,
              elapsed_ms: 3.4,
              error: null,
              missing_filter_values: [],
              sample_index: 0,
            },
          ],
          applied_rules: [],
          trap_warnings: [],
          thinking: null,
          elapsed_ms: 2100,
          llm_calls_used: 2,
          mode: "fast",
        },
        created_at: "2026-12-22T01:00:02Z",
      },
    ];

    const md = formatConversationMarkdown({
      workspaceId: "banggia",
      conversation: baseConv,
      messages,
      exportedAt: "2026-12-22T12:00:00Z",
    });

    assert.ok(md.includes("1. Mì Hảo Hảo"));
    assert.ok(md.includes("2. Coca Cola"));
    assert.ok(md.includes("### Candidate SQL Proofs"));
    assert.ok(md.includes("SELECT name FROM items LIMIT 2"));
  });
});
