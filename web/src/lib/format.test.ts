import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatRelativeTimeShort } from "./format.ts";

describe("formatRelativeTimeShort", () => {
  const baseMs = Date.parse("2026-12-22T12:00:00.000Z");

  it("formats seconds, minutes, hours, days, months, and years", () => {
    assert.equal(
      formatRelativeTimeShort("2026-12-22T11:59:45.000Z", baseMs),
      "now",
    );
    assert.equal(
      formatRelativeTimeShort("2026-12-22T11:58:00.000Z", baseMs),
      "2m",
    );
    assert.equal(
      formatRelativeTimeShort("2026-12-22T01:00:00.000Z", baseMs),
      "11h",
    );
    assert.equal(
      formatRelativeTimeShort("2026-12-20T12:00:00.000Z", baseMs),
      "2d",
    );
    assert.equal(
      formatRelativeTimeShort("2026-11-20T12:00:00.000Z", baseMs),
      "1mo",
    );
    assert.equal(
      formatRelativeTimeShort("2024-12-20T12:00:00.000Z", baseMs),
      "2y",
    );
  });

  it("clamps future timestamps to 'now' and handles empty/invalid inputs", () => {
    assert.equal(
      formatRelativeTimeShort("2026-12-22T12:05:00.000Z", baseMs),
      "now",
    );
    assert.equal(formatRelativeTimeShort(null, baseMs), "");
    assert.equal(formatRelativeTimeShort(undefined, baseMs), "");
    assert.equal(formatRelativeTimeShort("", baseMs), "");
    assert.equal(formatRelativeTimeShort("not-a-date", baseMs), "");
  });
});
