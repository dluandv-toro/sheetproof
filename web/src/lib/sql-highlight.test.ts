import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { tokenizeSqlLine } from "./sql-highlight.ts";

describe("tokenizeSqlLine", () => {
  it("classifies keywords, functions, strings, identifiers, and numbers", () => {
    const tokens = tokenizeSqlLine(
      `SELECT COUNT(*) AS n FROM "sales" WHERE "Trạng thái" = 'đã xong' LIMIT 20`,
    );
    const byKind = (kind: string) =>
      tokens.filter((t) => t.kind === kind).map((t) => t.text);

    assert.deepEqual(byKind("keyword"), [
      "SELECT",
      "AS",
      "FROM",
      "WHERE",
      "LIMIT",
    ]);
    assert.deepEqual(byKind("fn"), ["COUNT"]);
    assert.deepEqual(byKind("string"), [
      '"sales"',
      '"Trạng thái"',
      "'đã xong'",
    ]);
    assert.deepEqual(byKind("number"), ["20"]);
  });

  it("handles line comments without highlighting keywords inside comments", () => {
    const tokens = tokenizeSqlLine("SELECT 1 -- FROM ignored_table");
    assert.equal(tokens[tokens.length - 1]?.kind, "comment");
    assert.equal(tokens[tokens.length - 1]?.text, "-- FROM ignored_table");
  });

  it("preserves exact original text when concatenated", () => {
    const sample = `  replace(strip_accents(lower("Tên")), 'đ', 'd') AS k, -- note`;
    const reconstructed = tokenizeSqlLine(sample)
      .map((t) => t.text)
      .join("");
    assert.equal(reconstructed, sample);
  });

  it("highlights DuckDB date, boolean, and window keywords", () => {
    const tokens = tokenizeSqlLine(
      `WHERE dt >= TIMESTAMP '2026-05-01' AND flag = FALSE QUALIFY ROW_NUMBER() OVER (PARTITION BY id) = 1`,
    );
    const kws = tokens.filter((t) => t.kind === "keyword").map((t) => t.text);
    assert.deepEqual(kws, [
      "WHERE",
      "TIMESTAMP",
      "AND",
      "FALSE",
      "QUALIFY",
      "OVER",
      "PARTITION",
      "BY",
    ]);
  });
});
