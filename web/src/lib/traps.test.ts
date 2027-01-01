import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildTrapInspectSql,
  EXCLUDED_REASON_EN,
  formatTrapCopy,
  GROUP_TITLE_EN,
  quoteSqlIdent,
  SAMPLE_HEADER_EN,
} from "./traps.ts";
import type { TrapWarning } from "./types.ts";

const ALL_21_CODES = [
  "EXCLUDED_SUMMARY_ROWS",
  "DUPLICATE_EXPORT_ROWS",
  "MALFORMED_CSV_ROWS",
  "CONTINUATION_BLANK_FILL",
  "ORDER_LEVEL_REPEAT",
  "NON_ITEM_ADJUST_LINES",
  "MIXED_UNIT_PRICE_SPREAD",
  "INLINE_ADDON_OR_COMBO",
  "STATUS_FINGERPRINTS",
  "VIEW_MISSING_ORDER_TIME",
  "VIEW_STATUS_MISMATCH",
  "VIEW_WALKIN_LEAK",
  "VIEW_MISSING_DIMENSION",
  "VIEW_FUTURE_DATE_ROWS",
  "VIEW_UNIT_PRICE_SPREAD",
  "VIEW_NEGATIVE_OR_ZERO_ITEMS",
  "MISSING_FILTER_VALUES",
  "LLM_TIMEOUT",
  "ANSWER_DECIMAL_VND",
  "ANSWER_ZERO_VALUE",
  "ANSWER_EMPTY_RESULT",
] as const;

const VI_LEAK_RE =
  /\b(Đã tách|Phát hiện|Cột tiền|Nhãn trạng thái|Bảng gốc|Không có|đã loại bỏ|Dòng tổng)\b/i;

function makeTrap(code: string, overrides?: Partial<TrapWarning>): TrapWarning {
  return {
    code,
    severity: "warning",
    scope: "workspace",
    table: "sales_orders",
    column: "status",
    title: "Tiêu đề tiếng Việt từ backend",
    detail: "Mô tả tiếng Việt từ backend cần được thay thế ở frontend.",
    affected_rows: 42,
    sample_rows: [],
    ...overrides,
  };
}

describe("formatTrapCopy (all 21 TrapWarning codes)", () => {
  it("renders clean English copy with zero Vietnamese backend leakage for all 21 codes", () => {
    for (const code of ALL_21_CODES) {
      const sampleRows =
        code === "STATUS_FINGERPRINTS"
          ? [
              { label: "đã xong", classification: "ambiguous", rows: 100 },
              { label: "Hoàn thành", classification: "completed", rows: 200 },
            ]
          : code === "MIXED_UNIT_PRICE_SPREAD"
            ? [{ product: "Coca Cola 330ml", lines: 20, p95_p05_ratio: 4.5 }]
            : code === "VIEW_UNIT_PRICE_SPREAD"
              ? [{ product_name: "Mì Hảo Hảo", total_lines: 30 }]
              : [];
      const out = formatTrapCopy(makeTrap(code, { sample_rows: sampleRows }));
      assert.equal(out.title.length > 0, true, `Empty title for ${code}`);
      assert.equal(out.detail.length > 0, true, `Empty detail for ${code}`);
      assert.equal(
        out.title.includes("undefined"),
        false,
        `Undefined in title for ${code}`,
      );
      assert.equal(
        out.detail.includes("undefined"),
        false,
        `Undefined in detail for ${code}`,
      );
      assert.equal(
        VI_LEAK_RE.test(out.title),
        false,
        `Vietnamese leaked in title for ${code}: ${out.title}`,
      );
      assert.equal(
        VI_LEAK_RE.test(out.detail),
        false,
        `Vietnamese leaked in detail for ${code}: ${out.detail}`,
      );
    }
  });

  it("preserves original Vietnamese status labels verbatim inside STATUS_FINGERPRINTS detail", () => {
    const out = formatTrapCopy(
      makeTrap("STATUS_FINGERPRINTS", {
        column: "Trạng thái",
        sample_rows: [
          { label: "đã xong", classification: "ambiguous", rows: 36173 },
          { label: "Đang giao hàng", classification: "ambiguous", rows: 47 },
        ],
      }),
    );
    assert.equal(out.title, "Inconsistent status labels (2 need review)");
    assert.equal(out.detail.includes('"đã xong"'), true);
    assert.equal(out.detail.includes('"Đang giao hàng"'), true);
    assert.equal(out.detail.includes('"Trạng thái"'), true);
  });

  it("falls back safely for unknown trap codes with Vietnamese backend detail", () => {
    const out = formatTrapCopy(makeTrap("CUSTOM_NEW_TRAP"));
    assert.equal(out.title, "Custom new trap");
    assert.equal(
      out.detail,
      'Data quality signal flagged on table "sales_orders".',
    );
  });

  it("exports English header, reason, and group title dictionaries", () => {
    assert.equal(EXCLUDED_REASON_EN.total_row, "Total row");
    assert.equal(SAMPLE_HEADER_EN.p95_p05_ratio, "P95/P05 ratio");
    assert.equal(
      GROUP_TITLE_EN.EXCLUDED_SUMMARY_ROWS,
      "Summary & footer rows excluded",
    );
  });
});

describe("buildTrapInspectSql", () => {
  it("double-quotes Vietnamese identifiers and embedded double-quotes", () => {
    assert.equal(quoteSqlIdent('Trạng "thái"'), '"Trạng ""thái"""');
    const sql = buildTrapInspectSql(
      makeTrap("STATUS_FINGERPRINTS", {
        table: "bán hàng 2026",
        column: 'Trạng "thái"',
      }),
    );
    assert.equal(
      sql,
      'SELECT "Trạng ""thái""", COUNT(*) AS rows\nFROM "bán hàng 2026"\nGROUP BY 1\nORDER BY 2 DESC;',
    );
  });

  it("handles __excluded idempotency for duplicate/summary traps and unit price spread", () => {
    assert.equal(
      buildTrapInspectSql(
        makeTrap("DUPLICATE_EXPORT_ROWS", { table: "sales_orders" }),
      ),
      'SELECT *\nFROM "sales_orders__excluded"\nLIMIT 50;',
    );
    assert.equal(
      buildTrapInspectSql(
        makeTrap("EXCLUDED_SUMMARY_ROWS", { table: "sales_orders__excluded" }),
      ),
      'SELECT *\nFROM "sales_orders__excluded"\nLIMIT 50;',
    );
    assert.equal(
      buildTrapInspectSql(
        makeTrap("MIXED_UNIT_PRICE_SPREAD", { table: "sobanhang_all" }),
      ),
      'SELECT *\nFROM "sobanhang_all"\nLIMIT 50;',
    );
    assert.equal(
      buildTrapInspectSql(makeTrap("ANSWER_ZERO_VALUE", { table: "sales" })),
      null,
    );
  });
});
