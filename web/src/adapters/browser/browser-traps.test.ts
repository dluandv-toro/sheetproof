import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPriceSpreadSql,
  buildRepeatedHeaderPredicate,
  buildSafeDateExpr,
  buildStatusFingerprintSql,
  classifyStatusLabel,
  isCustomerColumn,
  isolateAndScanWorkspace,
  isProductColumn,
} from "./browser-traps.ts";

describe("browser-traps heuristics & SQL builders", () => {
  it("classifies Vietnamese status labels and flags mid-year shift labels as ambiguous", () => {
    assert.equal(classifyStatusLabel("Hoàn thành", 0), "completed");
    assert.equal(classifyStatusLabel("Đã hoàn thành", 0), "completed");
    assert.equal(classifyStatusLabel("đã xong", 0), "ambiguous");
    assert.equal(classifyStatusLabel("Đang giao hàng", 0), "ambiguous");
    assert.equal(classifyStatusLabel("Hủy đơn", 0), "cancelled");
    assert.equal(classifyStatusLabel("Trả hàng", 0), "returned");
    assert.equal(classifyStatusLabel("Khác", 0.35), "returned");
  });

  it("never misclassifies customer columns as product columns", () => {
    assert.equal(isCustomerColumn("Khách hàng"), true);
    assert.equal(isProductColumn("Khách hàng"), false);
    assert.equal(isProductColumn("Kênh bán"), false);
    assert.equal(isProductColumn("Mặt hàng"), true);
    assert.equal(isProductColumn("ten_hang"), true);
    assert.equal(isProductColumn("Sản phẩm"), true);
  });

  it("quotes Vietnamese identifiers properly in STATUS_FINGERPRINTS & MIXED_UNIT_PRICE_SPREAD SQL", () => {
    const statusSql = buildStatusFingerprintSql(
      "sales",
      "Trạng thái",
      "Mã đơn",
      "Thành tiền",
      "Ngày",
    );
    assert.ok(statusSql.includes('"Trạng thái"'));
    assert.ok(statusSql.includes('"Mã đơn"'));
    assert.ok(statusSql.includes("negative_amount_share"));
    assert.ok(statusSql.includes("date_span"));
    assert.ok(statusSql.includes("TRY_CAST("));
    assert.ok(statusSql.includes("BETWEEN 19900101 AND 21001231"));
    assert.ok(statusSql.includes("BETWEEN 30000 AND 80000"));
    assert.equal(statusSql.includes("CAST(MIN("), false);
    assert.equal(statusSql.includes("CAST(MAX("), false);

    const safeExpr = buildSafeDateExpr('"ngay_ban"');
    assert.ok(safeExpr.includes('TRIM(CAST("ngay_ban" AS VARCHAR))'));
    assert.ok(safeExpr.includes("DATE '1899-12-30'"));

    const spreadSql = buildPriceSpreadSql(
      "sales",
      "Mặt hàng",
      "Số lượng",
      "Thành tiền",
    );
    assert.ok(spreadSql.includes('"Mặt hàng"'));
    assert.ok(spreadSql.includes("p95_p05_ratio"));
    assert.ok(spreadSql.includes("percentile_cont(0.95)"));
  });

  it("builds repeated_header predicate and emits MALFORMED_CSV_ROWS trap", async () => {
    const pred = buildRepeatedHeaderPredicate(["Mã đơn", "Mặt hàng", "Ngày"]);
    assert.ok(pred.includes("ma đơn".replace("a", "ã")));
    assert.ok(pred.includes(">= 0.6"));
    assert.equal(buildRepeatedHeaderPredicate(["OnlyOne"]), "FALSE");

    const queries: string[] = [];
    const scanned = await isolateAndScanWorkspace(
      {
        async queryRows(sql) {
          queries.push(sql);
          if (sql.startsWith("DESCRIBE")) {
            return {
              columns: ["column_name", "column_type"],
              rows: [
                ["Mã đơn", "VARCHAR"],
                ["Mặt hàng", "VARCHAR"],
                ["__source_row", "BIGINT"],
              ],
            };
          }
          if (sql.includes("GROUP BY 1") && sql.includes("__excluded_reason")) {
            return {
              columns: ["__excluded_reason", "cnt"],
              rows: [["repeated_header", 2]],
            };
          }
          if (sql.startsWith("SELECT * FROM") && sql.includes("__excluded")) {
            return { columns: ["__excluded_reason"], rows: [] };
          }
          if (sql.startsWith("SELECT COUNT(*)")) {
            return { columns: ["cnt"], rows: [[10]] };
          }
          return { columns: ["v"], rows: [[1]] };
        },
        async exec(sql) {
          queries.push(sql);
        },
      },
      ["sales"],
      { sales: "dirty.csv" },
      {
        sales: {
          rejectedCount: 3,
          sampleRows: [
            {
              line: 5,
              error_type: "TOO MANY COLUMNS",
              error_message: "bad",
              csv_line: "a,b,c,d",
            },
          ],
        },
      },
    );
    assert.ok(queries.some((q) => q.includes("'repeated_header'")));
    assert.ok(
      scanned.traps.some(
        (t) =>
          t.code === "MALFORMED_CSV_ROWS" &&
          t.severity === "high" &&
          t.affected_rows === 3,
      ),
    );
    assert.equal(
      scanned.excludedTables.sales__excluded?.reasons.repeated_header,
      2,
    );
  });
});
