import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractBrowserSqlLineage,
  validateBrowserReadonlySql,
} from "./sql-guard.ts";

describe("validateBrowserReadonlySql (Guard 2)", () => {
  it("blocks DDL, DML, session commands, and multi-statement queries", () => {
    const blocked = [
      "",
      "   -- just a comment",
      "DROP TABLE sales",
      "DELETE FROM sales WHERE 1=1",
      "INSERT INTO sales VALUES (1)",
      'UPDATE sales SET "Số lượng" = 0',
      "CREATE TABLE evil (a INT)",
      'ALTER TABLE sales DROP COLUMN "Ghi chú"',
      "ATTACH 'other.db' AS o",
      "DETACH o",
      "COPY sales TO '/tmp/out.csv'",
      "LOAD httpfs",
      "INSTALL excel",
      "PRAGMA version",
      "SET enable_external_access = true",
      "CHECKPOINT",
      "SELECT 1; DROP TABLE sales",
      "WITH x AS (SELECT 1) DELETE FROM sales",
      "SELECT * INTO new_tbl FROM sales",
      "FROM sales LIMIT 5",
    ];
    for (const sql of blocked) {
      const err = validateBrowserReadonlySql(sql, { allowFromFirst: false });
      assert.ok(err !== null, `Expected SQL to be blocked: ${sql}`);
    }
  });

  it("blocks file-scan functions and single-quoted DuckDB replacement scans", () => {
    const blocked = [
      "SELECT * FROM '/etc/hosts'",
      "SELECT * FROM sales JOIN 'secret.parquet' ON 1=1",
      "SELECT * FROM sales, '/tmp/secret.csv'",
      "SELECT * FROM read_csv('/etc/hosts')",
      "SELECT * FROM read_parquet('a.parquet')",
      "SELECT * FROM read_json('a.json')",
      "SELECT * FROM glob('/tmp/*')",
      "SELECT * FROM sqlite_scan('/tmp/a.db', 't')",
      "WITH sneaky AS (SELECT * FROM read_csv_auto('/etc/passwd')) SELECT * FROM sneaky",
      "SELECT * FROM duckdb_extensions()",
      "SELECT current_setting('enable_external_access')",
    ];
    for (const sql of blocked) {
      const err = validateBrowserReadonlySql(sql, { allowFromFirst: false });
      assert.ok(err !== null, `Expected file scan to be blocked: ${sql}`);
    }
  });

  it("allows benign read-only Vietnamese DuckDB queries and comments/strings", () => {
    const allowed = [
      `SELECT replace(strip_accents(lower("Trạng thái")), 'đ', 'd') AS st, COUNT(*) AS n FROM "sales" GROUP BY 1 ORDER BY 2 DESC`,
      `WITH ok AS (SELECT * FROM sales WHERE "Trạng thái" IN ('đã xong', 'Hoàn thành')) SELECT SUM("Thành tiền") FROM ok;`,
      `SELECT 'DROP TABLE sales; read_csv' AS safe_literal, 42 AS answer`,
      `/* comment mentioning ATTACH and COPY */ SELECT "Mã đơn" FROM sales LIMIT 10`,
      `DESCRIBE sales`,
      `SHOW TABLES`,
      `VALUES (1, 'a'), (2, 'b')`,
    ];
    for (const sql of allowed) {
      const err = validateBrowserReadonlySql(sql, { allowFromFirst: false });
      assert.equal(
        err,
        null,
        `Expected safe SQL to pass: ${sql} (got: ${err})`,
      );
    }
  });

  it("honors allowFromFirst option when enabled", () => {
    assert.equal(
      validateBrowserReadonlySql("FROM sales LIMIT 5", {
        allowFromFirst: true,
      }),
      null,
    );
    assert.ok(
      validateBrowserReadonlySql("FROM sales LIMIT 5", {
        allowFromFirst: false,
      }) !== null,
    );
  });
});

describe("extractBrowserSqlLineage", () => {
  it("extracts tables and columns while excluding CTE aliases", () => {
    const sql = `
      WITH cleaned AS (
        SELECT "Trạng thái", "Thành tiền"
        FROM "sales"
        WHERE "Ngày" >= DATE '2025-09-01'
      )
      SELECT cleaned."Trạng thái", SUM(cleaned."Thành tiền")
      FROM cleaned
      JOIN customers ON customers.id = cleaned."Trạng thái"
    `;
    const lineage = extractBrowserSqlLineage(sql);
    assert.deepEqual(lineage.tables, ["sales", "customers"]);
    assert.ok(lineage.columns.includes("Trạng thái"));
    assert.ok(lineage.columns.includes("Thành tiền"));
    assert.ok(lineage.columns.includes("Ngày"));
    assert.ok(lineage.columns.includes("id"));
  });
});
