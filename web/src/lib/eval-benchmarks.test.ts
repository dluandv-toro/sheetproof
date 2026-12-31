import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BEFORE_AFTER_24_COMPANION_STATS,
  BEFORE_AFTER_24_PCT_SERIES,
  BENCHMARK_80_BY_TYPE,
  BENCHMARK_80_SUMMARY,
  computeBudgetShare,
  computeOutcomeSegments,
  DUAL_ENGINE_COMPARISON,
} from "./eval-benchmarks.ts";

describe("eval-benchmarks integrity", () => {
  it("matches exact totals and rates across all 8 answer types in train_fast_80", () => {
    assert.equal(BENCHMARK_80_BY_TYPE.length, 8);
    const total = BENCHMARK_80_BY_TYPE.reduce((s, r) => s + r.total, 0);
    const answered = BENCHMARK_80_BY_TYPE.reduce((s, r) => s + r.answered, 0);
    const correct = BENCHMARK_80_BY_TYPE.reduce((s, r) => s + r.correct, 0);
    const wrong = BENCHMARK_80_BY_TYPE.reduce((s, r) => s + r.wrong, 0);
    const abstained = BENCHMARK_80_BY_TYPE.reduce((s, r) => s + r.abstained, 0);

    assert.equal(total, BENCHMARK_80_SUMMARY.total);
    assert.equal(answered, BENCHMARK_80_SUMMARY.answered);
    assert.equal(correct, BENCHMARK_80_SUMMARY.correct);
    assert.equal(wrong, BENCHMARK_80_SUMMARY.wrong);
    assert.equal(abstained, BENCHMARK_80_SUMMARY.abstained);
    assert.equal(correct + wrong, answered);
    assert.equal(answered + abstained, total);

    const exactPct = Number(((correct / total) * 100).toFixed(1));
    const precisionPct = Number(((correct / answered) * 100).toFixed(1));
    assert.equal(exactPct, BENCHMARK_80_SUMMARY.exactMatchPct);
    assert.equal(precisionPct, BENCHMARK_80_SUMMARY.answeredPrecisionPct);

    for (const row of BENCHMARK_80_BY_TYPE) {
      assert.equal(row.correct + row.wrong, row.answered);
      assert.equal(row.answered + row.abstained, row.total);
      assert.equal(
        Number(((row.correct / row.total) * 100).toFixed(1)),
        row.exactMatchPct,
      );
      assert.equal(
        Number(((row.correct / row.answered) * 100).toFixed(1)),
        row.answeredPrecisionPct,
      );
      const seg = computeOutcomeSegments(row);
      assert.equal(
        Math.round(seg.correctPct + seg.abstainPct + seg.wrongPct),
        100,
      );
    }
  });

  it("keeps percentage dumbbell rows separated from non-percentage companion stats", () => {
    assert.equal(BEFORE_AFTER_24_PCT_SERIES.length, 2);
    for (const row of BEFORE_AFTER_24_PCT_SERIES) {
      assert.ok(row.beforePct >= 0 && row.beforePct <= 100);
      assert.ok(row.afterPct >= 0 && row.afterPct <= 100);
      assert.ok(row.afterPct > row.beforePct);
    }
    assert.equal(BEFORE_AFTER_24_COMPANION_STATS.length, 2);
    assert.ok(
      BEFORE_AFTER_24_COMPANION_STATS.some((s) =>
        s.label.includes("0-call False Positives"),
      ),
    );
  });

  it("computes Guard 1 budget shares safely and covers all 7 Dual-Engine rows", () => {
    assert.ok(
      computeBudgetShare(
        BENCHMARK_80_SUMMARY.medianLatencySec,
        BENCHMARK_80_SUMMARY.guard1TimeoutSec,
      ) < 5,
    );
    assert.ok(
      computeBudgetShare(
        BENCHMARK_80_SUMMARY.p95LatencySec,
        BENCHMARK_80_SUMMARY.guard1TimeoutSec,
      ) < 10,
    );
    assert.equal(computeBudgetShare(12, 0), 0);
    assert.equal(DUAL_ENGINE_COMPARISON.length, 7);
    assert.ok(
      DUAL_ENGINE_COMPARISON.some((r) =>
        r.browserWasm.includes("sessionStorage"),
      ),
    );
    assert.ok(
      DUAL_ENGINE_COMPARISON.some((r) => r.browserWasm.includes(".xlsx")),
    );
  });
});
