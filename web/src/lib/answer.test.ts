import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  describeConsensus,
  formatArtifactLabel,
  formatChatTableSummary,
  formatProofTableHero,
  formatVoteAnswerSummary,
  formatVoteGroupRole,
  inferAnswerTypeHint,
  parseAnswer,
} from "./answer.ts";

function assertNoObjectObject(text: string) {
  assert.equal(
    text.includes("[object Object]"),
    false,
    `Unexpected [object Object] in output: ${text}`,
  );
}

describe("parseAnswer & formatters (8 sqlexec.to_answer() types)", () => {
  it("handles table dict { columns, rows } without [object Object]", () => {
    const raw = {
      columns: ["Tháng", "Tổng đơn giá"],
      rows: [
        ["2025-01", 1200000],
        ["2025-02", 2400000],
      ],
    };
    const parsed = parseAnswer(raw, "table", { total_rows_returned: 19 });
    assert.equal(parsed.kind, "table");
    if (parsed.kind !== "table") return;

    assert.equal(parsed.rowCount, 19);
    assert.equal(parsed.colCount, 2);

    const chatSummary = formatChatTableSummary(parsed);
    assert.equal(chatSummary.rowCountText, "19 dòng");
    assert.equal(chatSummary.colCountText, "2 cột");
    assert.equal(chatSummary.colPreview, "Tháng, Tổng đơn giá");

    const artifact = formatArtifactLabel(parsed);
    const hero = formatProofTableHero(parsed);
    const vote = formatVoteAnswerSummary(raw, "table");

    assert.equal(artifact, "Bảng kết quả · 19 dòng × 2 cột");
    assert.equal(hero, "19 dòng · 2 cột");
    assert.equal(vote, "2 dòng × 2 cột");

    for (const s of [
      chatSummary.rowCountText,
      chatSummary.colCountText,
      chatSummary.colPreview,
      artifact,
      hero,
      vote,
    ]) {
      assertNoObjectObject(s);
    }
  });

  it("syncs table columns/rows with winning_proof when alias names differ", () => {
    const raw = {
      columns: ["thang", "tong_don_gia"],
      rows: [
        ["2025-01", 1200000],
        ["2025-02", 2400000],
        ["2025-03", 3100000],
      ],
    };
    const synced = parseAnswer(raw, "table", {
      columns: ["Tháng", "Tổng đơn giá"],
      rows: [
        ["2025-01", 1200000],
        ["2025-02", 2400000],
      ],
      total_rows_returned: 19,
    });
    assert.equal(synced.kind, "table");
    if (synced.kind !== "table") return;
    assert.deepEqual(synced.columns, ["Tháng", "Tổng đơn giá"]);
    assert.equal(synced.rows.length, 2);
    assert.equal(synced.rowCount, 19);
    assert.equal(
      formatChatTableSummary(synced).colPreview,
      "Tháng, Tổng đơn giá",
    );

    // Falls back to raw columns when proof column count mismatches
    const fallback = parseAnswer(raw, "table", {
      columns: ["Chỉ 1 cột"],
      total_rows_returned: 3,
    });
    assert.equal(fallback.kind, "table");
    if (fallback.kind !== "table") return;
    assert.deepEqual(fallback.columns, ["thang", "tong_don_gia"]);
    assert.equal(fallback.rows.length, 3);
    assert.equal(fallback.rowCount, 3);
  });

  it("handles empty table dict safely", () => {
    const parsed = parseAnswer({ columns: ["Tháng", "Tổng"], rows: [] });
    assert.equal(parsed.kind, "table");
    if (parsed.kind !== "table") return;
    assert.equal(parsed.rowCount, 0);
    assert.equal(parsed.colCount, 2);
    assert.equal(formatArtifactLabel(parsed), "Bảng kết quả · 0 dòng × 2 cột");
  });

  it("handles 1D list and empty list", () => {
    const parsed = parseAnswer(["Mì Hảo Hảo", "Coca Cola 330ml"], "list");
    assert.equal(parsed.kind, "list");
    if (parsed.kind !== "list") return;
    assert.equal(parsed.totalItems, 2);
    assert.equal(formatArtifactLabel(parsed), "Danh sách · 2 mục");
    assert.equal(
      formatVoteAnswerSummary(["A", "B", "C"], "list"),
      "Danh sách (3 mục)",
    );

    const empty = parseAnswer([], "list");
    assert.equal(empty.kind, "list");
    assert.equal(formatArtifactLabel(empty), "Danh sách trống");
    assert.equal(
      formatVoteAnswerSummary([], "list"),
      "Danh sách trống (0 mục)",
    );
  });

  it("handles 2D list (<= 3 cols) and wide 2D array (> 3 cols -> table)", () => {
    const shortList = parseAnswer([
      ["Mì Hảo Hảo", 120],
      ["Aquafina", 95],
    ]);
    assert.equal(shortList.kind, "list");
    if (shortList.kind === "list") {
      assert.equal(shortList.items[0], "Mì Hảo Hảo — 120");
    }

    const wide = parseAnswer(
      [
        ["a", 1, 2, 3],
        ["b", 4, 5, 6],
      ],
      null,
      { columns: ["c1", "c2", "c3", "c4"], total_rows_returned: 2 },
    );
    assert.equal(wide.kind, "table");
    if (wide.kind === "table") {
      assert.equal(wide.colCount, 4);
      assert.equal(formatChatTableSummary(wide).colPreview, "c1, c2, c3, …");
    }
  });

  it("handles number and non-finite numbers", () => {
    const parsed = parseAnswer(19773, "number");
    assert.equal(parsed.kind, "number");
    assert.equal(parsed.formatted, "19.773");
    assert.equal(formatArtifactLabel(parsed), "Bằng chứng SQL: 19.773");

    const nan = parseAnswer(Number.NaN, "number");
    assert.equal(nan.kind, "null");
    assert.equal(nan.formatted, "—");
  });

  it("handles percent with % suffix", () => {
    const parsed = parseAnswer(12.5, "percent");
    assert.equal(parsed.kind, "percent");
    assert.equal(parsed.formatted, "12,5%");
    assert.equal(formatArtifactLabel(parsed), "Bằng chứng SQL: 12,5%");
    assert.equal(formatVoteAnswerSummary(-3.2, "percent"), "-3,2%");
  });

  it("handles boolean in Vietnamese", () => {
    const t = parseAnswer(true, "boolean");
    assert.equal(t.kind, "boolean");
    if (t.kind === "boolean") assert.equal(t.formatted, "Có");
    const f = parseAnswer(false, "boolean");
    assert.equal(f.kind, "boolean");
    if (f.kind === "boolean") assert.equal(f.formatted, "Không");
    assert.equal(formatVoteAnswerSummary(true, "boolean"), "Có");
  });

  it("handles date and string", () => {
    const d = parseAnswer("2026-07-08", "date");
    assert.equal(d.kind, "date");
    assert.equal(formatArtifactLabel(d), "Bằng chứng SQL: 2026-07-08");

    const inferredDate = parseAnswer("2025-09");
    assert.equal(inferredDate.kind, "date");

    const str = parseAnswer("Hoàn thành", "string");
    assert.equal(str.kind, "string");
    assert.equal(formatArtifactLabel(str), "Bằng chứng SQL: Hoàn thành");

    const longStr = parseAnswer("A".repeat(40), "string");
    assert.equal(formatArtifactLabel(longStr), "Bằng chứng SQL");
  });

  it("handles null, undefined, and unanswerable", () => {
    assert.equal(parseAnswer(null).kind, "null");
    assert.equal(parseAnswer(undefined).kind, "null");
    assert.equal(parseAnswer("something", "unanswerable").kind, "null");
    assert.equal(formatVoteAnswerSummary(null), "—");
  });

  it("handles unknown objects cleanly without [object Object]", () => {
    const weird = { foo: 1, nested: { bar: 2 } };
    const parsed = parseAnswer(weird);
    assert.equal(parsed.kind, "string");
    assertNoObjectObject(parsed.formatted);
    assert.equal(parsed.formatted.includes("foo: 1"), true);
    assertNoObjectObject(formatArtifactLabel(parsed));
    assertNoObjectObject(formatVoteAnswerSummary(weird));
  });

  it("infers type hint from vote_groups", () => {
    assert.equal(
      inferAnswerTypeHint({ vote_groups: [{ type: "percent" }] }),
      "percent",
    );
    assert.equal(inferAnswerTypeHint({ vote_groups: [] }), null);
  });
});

describe("describeConsensus & formatVoteGroupRole (abstain reasons + total_samples)", () => {
  it("reports empty_result cleanly without contradicting 4/4 consensus", () => {
    const resp = {
      status: "abstain" as const,
      abstain_reason: "empty_result" as const,
      total_samples: 4,
      confidence: 1.0,
      vote_groups: [
        {
          key: "k",
          type: "list",
          answer: [],
          count: 4,
          sample_indices: [0, 1, 2, 3],
        },
      ],
      alternative_proofs: [],
      trap_warnings: [],
    };
    const s = describeConsensus(resp);
    assert.equal(s.timelineFragment, "4/4 luồng trả rỗng");
    assert.equal(s.bannerTitle, "Không có dữ liệu khớp điều kiện");
    assert.equal(formatVoteGroupRole(resp, 0), "Kết quả rỗng");
  });

  it("reports insufficient_samples with true denominator (never 1/1)", () => {
    const resp = {
      status: "abstain" as const,
      abstain_reason: "insufficient_samples" as const,
      total_samples: 3,
      confidence: 0.3333,
      vote_groups: [
        {
          key: "k",
          type: "string",
          answer: "Lương Hoàng Trung",
          count: 1,
          sample_indices: [0],
        },
      ],
      alternative_proofs: [],
      trap_warnings: [],
    };
    const s = describeConsensus(resp);
    assert.equal(s.timelineFragment, "1/3 luồng thành công");
    assert.equal(formatVoteGroupRole(resp, 0), "Luồng hợp lệ duy nhất");
    assert.equal(s.altProofsHeading, "Luồng SQL tham khảo (1)");
  });

  it("infers legacy history turns without abstain_reason or total_samples", () => {
    const legacy = {
      status: "abstain" as const,
      confidence: 0.3333,
      vote_groups: [
        {
          key: "k",
          type: "string",
          answer: "Lương Hoàng Trung",
          count: 1,
          sample_indices: [0],
        },
      ],
      alternative_proofs: [],
      trap_warnings: [],
    };
    const s = describeConsensus(legacy);
    assert.equal(s.abstainReason, "insufficient_samples");
    assert.equal(s.totalSamples, 3);
    assert.equal(s.timelineFragment, "1/3 luồng thành công");
  });

  it("reports conflicting and timeout accurately", () => {
    const conf = {
      status: "abstain" as const,
      abstain_reason: "conflicting" as const,
      total_samples: 4,
      confidence: 0.5,
      vote_groups: [
        {
          key: "a",
          type: "number",
          answer: 10,
          count: 2,
          sample_indices: [0, 1],
        },
        {
          key: "b",
          type: "number",
          answer: 20,
          count: 2,
          sample_indices: [2, 3],
        },
      ],
      alternative_proofs: [],
      trap_warnings: [],
    };
    assert.equal(describeConsensus(conf).bannerTitle, "Chưa đủ đồng thuận");
    assert.equal(formatVoteGroupRole(conf, 0), "Phương án #1");
    assert.equal(formatVoteGroupRole(conf, 1), "Phương án #2");

    const to = {
      status: "abstain" as const,
      abstain_reason: "timeout" as const,
      total_samples: 2,
      confidence: 0.5,
      vote_groups: [
        {
          key: "a",
          type: "number",
          answer: 10,
          count: 1,
          sample_indices: [0],
        },
      ],
      alternative_proofs: [],
      trap_warnings: [],
    };
    assert.equal(describeConsensus(to).abstainReason, "timeout");
    assert.equal(
      describeConsensus(to).bannerTitle,
      "Chưa đủ luồng do quá thời gian chờ",
    );
  });
});
