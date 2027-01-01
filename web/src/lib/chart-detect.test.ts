import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeColumnQuickStats, detectResultChart } from "./chart-detect.ts";

describe("detectResultChart", () => {
  it("detects a bar chart for categorical Vietnamese status counts", () => {
    const cfg = detectResultChart(
      ["Trạng thái", "rows"],
      [
        ["Hoàn thành", 1670],
        ["đã xong", 1360],
        ["Hủy đơn", 185],
      ],
    );
    assert.ok(cfg);
    assert.equal(cfg.defaultKind, "bar");
    assert.equal(cfg.xKey, "Trạng thái");
    assert.deepEqual(cfg.yKeys, [{ name: "rows", index: 1 }]);
    assert.equal(cfg.data[0].__fullLabel, "Hoàn thành");
    assert.equal(cfg.data[0].m_1, 1670);
  });

  it("detects a line chart for ISO date/month series with multiple metrics", () => {
    const cfg = detectResultChart(
      ["month", "revenue", "orders", "returns", "ignored"],
      [
        ["2026-01", 100000, 12, 1, 5],
        ["2026-02", 140000, 18, 2, 7],
      ],
    );
    assert.ok(cfg);
    assert.equal(cfg.defaultKind, "line");
    assert.equal(cfg.xKey, "month");
    assert.equal(cfg.yKeys.length, 3);
    assert.equal(cfg.data[1].m_1, 140000);
  });

  it("returns null for scalars, empty sets, text-only results, or >60 rows", () => {
    assert.equal(detectResultChart(["total"], [[42]]), null);
    assert.equal(detectResultChart(["label", "n"], []), null);
    assert.equal(detectResultChart(["label", "n"], [["Only one", 10]]), null);
    assert.equal(
      detectResultChart(
        ["a", "b"],
        [
          ["foo", "bar"],
          ["baz", "qux"],
        ],
      ),
      null,
    );
    const bigRows = Array.from({ length: 61 }, (_, i) => [`Item ${i}`, i]);
    assert.equal(detectResultChart(["item", "n"], bigRows), null);
  });
});

describe("computeColumnQuickStats", () => {
  it("computes type, null%, distinct count, and min/max ranges cleanly", () => {
    const stats = computeColumnQuickStats(
      ["Trạng thái", "amount", "ngay"],
      [
        ["Hoàn thành", 1000, "2026-01-05"],
        ["Hoàn thành", 2500.5, "2026-03-10"],
        [null, 500, null],
      ],
    );
    assert.equal(stats.length, 3);
    assert.equal(stats[0].kind, "text");
    assert.equal(stats[0].distinctCount, 1);
    assert.equal(stats[0].nullCount, 1);
    assert.equal(Math.round(stats[0].nullPct), 33);

    assert.equal(stats[1].kind, "number");
    assert.equal(stats[1].min, "500");
    assert.equal(stats[1].max, "2,500.5");

    assert.equal(stats[2].kind, "date");
    assert.equal(stats[2].min, "2026-01-05");
    assert.equal(stats[2].max, "2026-03-10");
  });
});
