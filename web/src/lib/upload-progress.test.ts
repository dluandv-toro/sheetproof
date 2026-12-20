import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computePerFileProgress } from "./upload-progress.ts";

describe("computePerFileProgress", () => {
  it("maps aggregate upload bytes sequentially across files", () => {
    // Sizes: 100, 300 (sum=400). At 50% (200 bytes): file 0 done, file 1 at 33%.
    const mid = computePerFileProgress([100, 300], 500, 1000);
    assert.equal(mid.overallPercent, 50);
    assert.deepEqual(mid.files, [
      { percent: 100, status: "done" },
      { percent: 33, status: "uploading" },
    ]);

    // At 10%: file 0 at 40%, file 1 queued.
    const early = computePerFileProgress([100, 300], 100, 1000);
    assert.equal(early.overallPercent, 10);
    assert.deepEqual(early.files, [
      { percent: 40, status: "uploading" },
      { percent: 0, status: "queued" },
    ]);

    // At 100%: all done.
    const done = computePerFileProgress([100, 300], 1000, 1000);
    assert.equal(done.overallPercent, 100);
    assert.deepEqual(done.files, [
      { percent: 100, status: "done" },
      { percent: 100, status: "done" },
    ]);
  });

  it("clamps overflow/zero totals safely", () => {
    const empty = computePerFileProgress([], 0, 0);
    assert.equal(empty.overallPercent, 0);
    assert.deepEqual(empty.files, []);

    const clamped = computePerFileProgress([100, 100], 2500, 1000);
    assert.equal(clamped.overallPercent, 100);
    assert.deepEqual(clamped.files, [
      { percent: 100, status: "done" },
      { percent: 100, status: "done" },
    ]);
  });
});
