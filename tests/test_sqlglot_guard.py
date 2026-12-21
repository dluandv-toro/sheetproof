"""Tests for sqlglot DuckDB AST read-only guard and SQL lineage extraction."""
from __future__ import annotations

import duckdb
import pytest

from src import sqlexec, workspace


@pytest.mark.parametrize(
    "bad_sql",
    [
        # DDL / DML / session commands
        "INSERT INTO orders VALUES ('DH99', '2026-01-01', 1)",
        "INSERT OR REPLACE INTO orders VALUES ('DH99', '2026-01-01', 1)",
        "UPDATE orders SET amount = 0",
        "DELETE FROM orders",
        "CREATE TABLE evil(a INT)",
        "CREATE OR REPLACE TABLE evil AS SELECT 1",
        "DROP TABLE orders",
        "ALTER TABLE orders ADD COLUMN x INT",
        "TRUNCATE TABLE orders",
        "ATTACH ':memory:' AS other_db",
        "DETACH orders",
        "COPY orders TO '/tmp/out.csv'",
        "LOAD httpfs",
        "INSTALL httpfs",
        "EXPORT DATABASE '/tmp/exp'",
        "IMPORT DATABASE '/tmp/exp'",
        "PRAGMA database_list",
        "SET enable_external_access = true",
        "CALL pragma_database_list()",
        # Writable CTE & SELECT INTO
        "WITH d AS (DELETE FROM orders RETURNING *) SELECT * FROM d",
        "WITH u AS (UPDATE orders SET amount = 0 RETURNING *) SELECT * FROM u",
        "SELECT * INTO evil_copy FROM orders",
        # Multi-statement & comment obfuscation
        "SELECT 1; DROP TABLE orders",
        "SELECT 1; SELECT 2",
        "/* harmless comment */ PRAGMA database_list",
        "-- leading comment\nCOPY orders TO '/tmp/x.csv'",
        # File-scan / remote functions at top level, CTE, and subquery
        "SELECT * FROM read_csv('/etc/hosts')",
        "SELECT * FROM read_csv_auto('/etc/hosts')",
        "SELECT * FROM read_parquet('/tmp/data.parquet')",
        "SELECT * FROM read_json('/tmp/data.json')",
        "SELECT * FROM read_json_auto('/tmp/data.json')",
        "SELECT * FROM read_blob('/etc/hosts')",
        "SELECT * FROM read_text('/etc/hosts')",
        "SELECT * FROM read_excel('/tmp/book.xlsx')",
        "SELECT * FROM parquet_scan('/tmp/data.parquet')",
        "SELECT * FROM scan_csv('/etc/hosts')",
        "SELECT * FROM glob('/etc/*')",
        "SELECT * FROM sqlite_scan('/tmp/other.db', 't')",
        "SELECT * FROM postgres_scan('dbname=x', 'public', 't')",
        "SELECT * FROM mysql_scan('conn', 'db', 't')",
        "SELECT * FROM duckdb_extensions()",
        "SELECT * FROM duckdb_settings()",
        "SELECT * FROM duckdb_secrets()",
        "SELECT current_setting('enable_external_access')",
        "WITH sneaky AS (SELECT * FROM read_csv('/etc/hosts')) SELECT * FROM sneaky",
        "SELECT * FROM (SELECT * FROM read_parquet('a.parquet')) sub",
        "WITH nested AS (SELECT * FROM (SELECT * FROM glob('/tmp/*')) s) SELECT * FROM nested",
        # Single-quoted DuckDB replacement file scans
        "SELECT * FROM '/etc/hosts'",
        "SELECT * FROM orders, '/tmp/secret.csv'",
        "WITH f AS (SELECT * FROM 'secret.parquet') SELECT * FROM f",
        # Unparseable / malformed SQL fails closed
        "SELECT FROM (((",
        "SELECT * FROM orders WHERE (",
    ],
)
def test_ast_guard_blocks_all_bypasses(bad_sql: str):
    with pytest.raises(ValueError):
        sqlexec.validate_readonly_sql(bad_sql, allow_from_first=True)
    with pytest.raises(ValueError):
        workspace.validate_readonly_sql(bad_sql)


def test_allow_from_first_flag_consistency():
    q = "FROM orders SELECT count(*)"
    # Allowed internally for LLM execution
    assert sqlexec.validate_readonly_sql(q, allow_from_first=True) == q
    # Rejected on /sql playground and workspace.validate_readonly_sql
    with pytest.raises(ValueError):
        sqlexec.validate_readonly_sql(q, allow_from_first=False)
    with pytest.raises(ValueError):
        workspace.validate_readonly_sql(q)


def test_ast_guard_allows_vietnamese_and_benign_duckdb_queries():
    benign = [
        "SELECT replace(strip_accents(lower(\"Trạng thái\")), 'đ', 'd') AS st FROM orders",
        "SELECT \"update\", \"Set trà sữa\" FROM orders WHERE \"Tên hàng\" IN ('Set trà sữa', 'Update ghi chú')",
        "SELECT * FROM debt_at(DATE '2026-01-31')",
        "SELECT * FROM debt_new(DATE '2026-01-01', DATE '2026-02-01')",
        "SELECT * FROM debt_repaid(DATE '2026-01-01', DATE '2026-02-01')",
        "SELECT COUNT(*) FROM (SELECT 3::BIGINT AS p) c CROSS JOIN LATERAL generate_series(1, c.p) AS n",
        "SELECT * FROM orders UNION ALL SELECT * FROM orders_archive",
        "SELECT \"Mã đơn\" FROM orders QUALIFY ROW_NUMBER() OVER (PARTITION BY \"Khách\" ORDER BY \"Ngày\" DESC) = 1",
        "SELECT COUNT(*) FILTER (WHERE \"Trạng thái\" = 'Hoàn thành') FROM orders",
        # Valid AST referencing nonexistent column still passes Guard 2 (DuckDB returns runtime error)
        "SELECT nope_col FROM orders",
    ]
    for q in benign:
        assert sqlexec.validate_readonly_sql(q, allow_from_first=False)


def test_extract_sql_lineage_ctes_joins_vietnamese_and_fallback():
    sql = (
        'WITH filtered AS ('
        '  SELECT o."Mã đơn", o."Thành tiền", o."Khách hàng" '
        '  FROM "Đơn hàng" o '
        '  WHERE o."Trạng thái" = \'Hoàn thành\''
        ') '
        'SELECT f."Mã đơn", c."Nhóm khách", SUM(f."Thành tiền") AS tong '
        'FROM filtered f '
        'JOIN customers c ON f."Khách hàng" = c.id '
        'GROUP BY 1, 2'
    )
    lineage = sqlexec.extract_sql_lineage(sql)
    assert lineage["tables"] == ["customers", "Đơn hàng"]
    assert "Mã đơn" in lineage["columns"]
    assert "Thành tiền" in lineage["columns"]
    assert "Khách hàng" in lineage["columns"]
    assert "Trạng thái" in lineage["columns"]
    assert "Nhóm khách" in lineage["columns"]
    assert "id" in lineage["columns"]
    assert "filtered" not in [t.lower() for t in lineage["tables"]]

    # Table macro lineage keeps macro name and skips generate_series
    debt_lineage = sqlexec.extract_sql_lineage(
        "SELECT SUM(debt) FROM debt_at(DATE '2026-01-31') CROSS JOIN generate_series(1, 2) AS n"
    )
    assert "debt_at" in debt_lineage["tables"]
    assert "generate_series" not in debt_lineage["tables"]
    assert "debt" in debt_lineage["columns"]

    # Never crashes on empty or malformed SQL
    assert sqlexec.extract_sql_lineage("") == {"tables": [], "columns": []}
    assert sqlexec.extract_sql_lineage("SELECT ((( broken") == {"tables": [], "columns": []}


def test_sqlexec_execute_populates_trace_lineage():
    db = duckdb.connect(":memory:")
    db.execute('CREATE TABLE orders ("Mã đơn" VARCHAR, "Trạng thái" VARCHAR, "Tiền" DOUBLE)')
    db.execute("INSERT INTO orders VALUES ('DH01', 'Đang giao', 50000)")
    tr: dict = {}
    res = sqlexec.execute(
        db,
        "TYPE: number\n```sql\n"
        'SELECT "Tiền" FROM orders WHERE replace(strip_accents(lower("Trạng thái")), \'đ\', \'d\') = \'dang giao\'\n'
        "```",
        "Tiền đơn đang giao?",
        trace=tr,
    )
    assert res == {"type": "number", "answer": 50000}
    assert tr["lineage"]["tables"] == ["orders"]
    assert "Tiền" in tr["lineage"]["columns"]
    assert "Trạng thái" in tr["lineage"]["columns"]
    db.close()
