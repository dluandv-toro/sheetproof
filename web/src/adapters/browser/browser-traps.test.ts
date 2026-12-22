import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPriceSpreadSql,
  buildStatusFingerprintSql,
  classifyStatusLabel,
  isCustomerColumn,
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
});
