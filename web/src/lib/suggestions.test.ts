import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectLatestIsoDate, formatShortIsoDate } from "./suggestions.ts";
import type { WorkspaceDetail } from "./types.ts";

function makeWs(tables: WorkspaceDetail["meta"]["tables"]): WorkspaceDetail {
  return {
    workspace_id: "banggia",
    meta: {
      workspace_id: "banggia",
      tables,
      readme: "",
      has_rulebook: false,
      rulebook_sha256: null,
    },
    traps: [],
    rulebook: "",
    semantic_layer: { has_views: false, has_debts: false },
    opened_ms: 1,
  };
}

describe("detectLatestIsoDate & formatShortIsoDate", () => {
  it("ignores calendar, __excluded, and Ngày phải trả to pick sales date", () => {
    const ws = makeWs([
      {
        name: "sobanhang_all",
        source: "excel",
        rows: 32869,
        columns: [
          [
            "Thời gian",
            "TIMESTAMP_NS",
            null,
            ["2025-01-01 00:00:00", "2026-06-10 00:00:00"],
          ],
        ],
      },
      {
        name: "sohanno",
        source: "excel",
        rows: 2568,
        columns: [
          [
            "Ngày phải trả",
            "TIMESTAMP_NS",
            null,
            ["2025-01-31 00:00:00", "2026-08-09 00:00:00"],
          ],
        ],
      },
      {
        name: "sobanhang_all__excluded",
        source: "excluded",
        rows: 99999,
        columns: [
          ["Thời gian", "TIMESTAMP_NS", null, ["2020-01-01", "2029-12-31"]],
        ],
      },
      {
        name: "calendar",
        source: "calendar.csv",
        rows: 1461,
        columns: [["date", "DATE", null, ["2024-01-01", "2027-12-31"]]],
      },
    ]);
    assert.equal(detectLatestIsoDate(ws), "2026-06-10");
    assert.equal(formatShortIsoDate("2026-06-10"), "10/06/2026");
  });

  it("falls back to calendar only when no other table has valid dates", () => {
    const ws = makeWs([
      {
        name: "tonkho",
        source: "excel",
        rows: 60,
        columns: [["Tên hàng", "VARCHAR", 60, ["Xi măng"]]],
      },
      {
        name: "calendar",
        source: "calendar.csv",
        rows: 1461,
        columns: [["date", "DATE", null, ["2024-01-01", "2027-12-31"]]],
      },
    ]);
    assert.equal(detectLatestIsoDate(ws), "2027-12-31");
  });
});
