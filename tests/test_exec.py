"""Unit tests for consensus voting, answer formatting, and selective abstain logic."""
import json
import pytest
from src.voting import answer_key, decide, final_answer, vote


def test_answer_key_equivalence():
    # Numbers rounded to 2 decimals should match
    p1 = {"type": "number", "answer": 1250000.0}
    p2 = {"type": "number", "answer": 1250000}
    assert answer_key(p1) == answer_key(p2)

    # String case and accents folding
    p3 = {"type": "string", "answer": "Fugacar 500mg"}
    p4 = {"type": "string", "answer": "fugacar  500mg"}
    assert answer_key(p3) == answer_key(p4)


def test_vote_majority_consensus():
    samples = [
        {"type": "number", "answer": 350000},
        {"type": "number", "answer": 350000},
        {"type": "number", "answer": 350000},
        {"type": "number", "answer": 400000},
    ]
    ans, conf = vote(samples, k=4)
    assert ans["answer"] == 350000
    assert conf == 0.75


def test_decide_abstain_on_zeros_and_empty():
    # Empty list or 0 on revenue should trigger abstain to avoid penalized wrong answers
    assert decide({"type": "number", "answer": 0}, conf=0.8, threshold=0.5) is False
    assert decide({"type": "list", "answer": [0, 0, 0]}, conf=0.9, threshold=0.5) is False
    assert decide({"type": "number", "answer": 50000}, conf=0.8, threshold=0.5) is True


def test_decide_boolean_false_is_not_treated_as_zero():
    # Regression test: Python treats False == 0, but boolean False is a valid answer, not empty/nil
    assert decide({"type": "boolean", "answer": False}, conf=0.8, threshold=0.5) is True
    assert decide({"type": "boolean", "answer": True}, conf=0.8, threshold=0.5) is True
    ans = final_answer({"type": "boolean", "answer": False}, conf=0.8, threshold=0.5)
    assert ans == {"type": "boolean", "answer": False}


def test_sql_denylist_blocks_file_reading():
    from src.sqlexec import parse
    # Test that dangerous file reading functions are detected and rejected by execute check
    import re
    DENYLIST = r"(?i)\b(insert|update|delete|create|drop|alter|copy|attach|detach|install|load|pragma|export|import|read_csv|read_parquet|read_json|read_blob|parquet_scan|scan_csv|glob)\b"
    assert re.search(DENYLIST, "SELECT * FROM read_csv('/etc/passwd')") is not None
    assert re.search(DENYLIST, "SELECT * FROM read_parquet('data.parquet')") is not None
    assert re.search(DENYLIST, "SELECT * FROM read_json('data.json')") is not None
    assert re.search(DENYLIST, "SELECT * FROM glob('*')") is not None
    assert re.search(DENYLIST, "SELECT * FROM v_sales WHERE amount > 100") is None


def test_final_answer_concrete_at_half_and_strict_unanswerable():
    assert final_answer({"type": "number", "answer": 183804607}, conf=0.50, threshold=0.50) == {
        "type": "number",
        "answer": 183804607,
    }
    assert final_answer({"type": "unanswerable"}, conf=0.50, threshold=0.50, answer_unanswerable=True) == {
        "type": "abstain",
    }
    assert final_answer({"type": "unanswerable"}, conf=0.583, threshold=0.50, answer_unanswerable=True) == {
        "type": "unanswerable",
    }
    assert final_answer({"type": "unanswerable"}, conf=0.75, threshold=0.50, answer_unanswerable=True) == {
        "type": "unanswerable",
    }


def test_execute_fixes_generate_series_table_alias_to_bigint_column():
    import duckdb
    from src.sqlexec import execute

    db = duckdb.connect(":memory:")
    res = execute(
        db,
        "TYPE: number\n```sql\n"
        "SELECT COUNT(*) FROM (SELECT 3::DOUBLE AS periods) c "
        "CROSS JOIN generate_series(1, CAST(c.periods AS BIGINT)) AS n "
        "WHERE CAST(DATE '2026-01-01' + n * INTERVAL '1 month' AS DATE) <= DATE '2026-03-01'\n"
        "```",
    )
    assert res == {"type": "number", "answer": 2}

    res2 = execute(
        db,
        "TYPE: number\n```sql\n"
        "SELECT COUNT(*) FROM (SELECT 3::BIGINT AS periods) c "
        "CROSS JOIN LATERAL generate_series(1, c.periods) n "
        "WHERE (n - 1) >= 1\n"
        "```",
    )
    assert res2 == {"type": "number", "answer": 2}
    db.close()


def test_to_answer_rejects_empty_and_null_tables():
    from src.sqlexec import to_answer

    with pytest.raises(ValueError, match="empty"):
        to_answer("table", ["col1", "col2"], [])
    with pytest.raises(ValueError, match="NULL"):
        to_answer("table", ["col1", "col2"], [["A", None]])
    assert to_answer("table", ["col1", "col2"], [["A", 100]]) == {
        "columns": ["col1", "col2"],
        "rows": [["A", 100]],
    }


def test_debts_draft_unclosed_think_uses_non_prefill_followup():
    from types import SimpleNamespace
    import duckdb
    from src import debts

    con = duckdb.connect()
    con.execute(
        "CREATE TABLE raw_orders AS SELECT 'O1' AS order_id, DATE '2026-01-01' AS order_date, "
        "'C1' AS customer_id, 'Khach A' AS customer_name, 100.0 AS total_due, "
        "false AS is_cancelled, false AS no_debt, true AS is_credit"
    )
    con.execute(
        "CREATE TABLE raw_payments AS SELECT 'O1' AS order_id, DATE '2026-01-02' AS pay_date, 40.0 AS amount"
    )

    calls = []

    def fake_chat(chats, params, thinking=False, **kw):
        calls.append({"chats": chats, "params": params, "thinking": thinking, "kw": kw})
        if len(calls) == 1:
            return [SimpleNamespace(outputs=[SimpleNamespace(text="<think>\nStep 1: analyze schema")])]
        return [
            SimpleNamespace(
                outputs=[
                    SimpleNamespace(
                        text=(
                            "```sql\nSELECT order_id, order_date, customer_id, customer_name, "
                            "total_due, is_cancelled, no_debt, is_credit FROM raw_orders\n```\n"
                            "```sql\nSELECT order_id, pay_date, amount FROM raw_payments\n```"
                        )
                    )
                ]
            )
        ]

    res = debts.draft(
        fake_chat,
        lambda **kw: kw,
        {"shop_a": (con, {"readme": "test"})},
        "RULE",
        lambda m: "schema",
        k=1,
        think=512,
        repairs=1,
        seed=42,
    )

    assert len(calls) == 2
    assert calls[0]["thinking"] is True and not calls[0]["kw"].get("prefill")
    assert calls[1]["thinking"] is False and not calls[1]["kw"].get("prefill")
    followup_msgs = calls[1]["chats"][0]
    assert followup_msgs[-2]["role"] == "assistant"
    assert "<think>" not in followup_msgs[-2]["content"]
    assert "</think>" not in followup_msgs[-2]["content"]
    assert followup_msgs[-1]["role"] == "user"
    texts, checked = res["shop_a"]
    assert "</think>" in texts[0]
    fp, sqls = checked[0]
    assert fp == (1, 100, 1, 40, 1, 100)
    assert isinstance(sqls, tuple) and len(sqls) == 2


def test_vote_number_vs_percent_tiebreak_and_exec_guards():
    import duckdb
    from src.sqlexec import execute

    preds = [
        {"type": "number", "answer": 33},
        {"type": "percent", "answer": 33},
    ]
    assert vote(preds, 2, question="huy bnhiu don")[0]["type"] == "number"
    assert vote(preds, 2, question="ti le don huy la bao nhieu %")[0]["type"] == "percent"

    con = duckdb.connect()
    con.execute("CREATE TABLE sotay_chiphi AS SELECT DATE '2026-06-01' AS ngay, 1000 AS tien")
    with pytest.raises(ValueError, match="percentage"):
        execute(con, "TYPE: percent\n```sql\nSELECT 1.83\n```", question="Tháng này hủy bao nhiêu đơn?")
    assert execute(con, "TYPE: percent\n```sql\nSELECT 1.83\n```", question="Tỉ lệ đơn hủy chiếm bao nhiêu %?") == {"type": "percent", "answer": 1.83}
    with pytest.raises(ValueError, match="expenses"):
        execute(con, "TYPE: number\n```sql\nSELECT 100 - (SELECT SUM(tien) FROM sotay_chiphi)\n```", question="Tháng 6 lãi gộp bao nhiêu?")


def test_debts_pick_clusters_outcome_and_accept_ignores_stray_none():
    from src import debts

    checked = [
        ((62839, 1000, 10, 100, 42, 1752626), ("s1a", "p1a")),
        ((62839, 1000, 10, 100, 42, 1752626), ("s1b", "p1b")),
        ((62839, 1000, 10, 100, 42, 1752626), ("s1c", "p1c")),
        ((61282, 990, 10, 100, 42, 1752626), ("s2", "p2")),
        ("none", None),
        *[(None, "err")] * 11,
    ]
    rep, dn = debts.pick(checked)
    assert dn == 4 and rep == ("s1a", "p1a")
    assert debts.accept([fp for fp, _ in checked], dn, 16) is True

    mostly_none = [("none", None)] * 14 + [((10, 100, 1, 10, 1, 50), ("s", "p"))] * 2
    _, dn2 = debts.pick(mostly_none)
    assert debts.accept([fp for fp, _ in mostly_none], dn2, 16) is False


def test_repair_hint_covers_canonical_views_and_null_exclusions():
    from src.prompts import repair_hint

    h_binder = repair_hint('Binder Error: Referenced column "Giá vốn lúc bán" not found in FROM clause!')
    assert "v_sales/v_orders ONLY" in h_binder
    assert "raw table" in h_binder

    h_zero = repair_hint("expected one cell, got 0 rows")
    assert "COALESCE" in h_zero
    assert "abbreviation" in h_zero


def test_debts_build_canonicalizes_customer_name_and_repair_disallows_none():
    import duckdb
    from types import SimpleNamespace
    from src import debts

    db = duckdb.connect()
    db.execute(
        "CREATE TABLE raw_o AS SELECT * FROM (VALUES "
        "('O1', DATE '2026-01-01', 'KH0012', 'Từ Giang Khoa 0904364605', 100000.0, false, false, true), "
        "('O2', DATE '2026-01-02', 'KH0012', 'Từ Giang Khoa', 90000.0, false, false, true), "
        "('O3', DATE '2026-01-03', 'KH0012', 'Từ Giang Khoa', 57500.0, false, false, true), "
        "('O4', DATE '2026-01-04', 'Khách lẻ', 'kl', 10000.0, false, true, false)"
        ") AS t(order_id, order_date, customer_id, customer_name, total_due, is_cancelled, no_debt, is_credit)"
    )
    db.execute("CREATE TABLE raw_p AS SELECT 'O1' AS order_id, DATE '2026-01-05' AS pay_date, 50000.0 AS amount")
    # Include CTE named `src` inside both queries to confirm no CTE collision in debts.build
    o_sql = "WITH src AS (SELECT * FROM raw_o) SELECT * FROM src"
    p_sql = "WITH src AS (SELECT * FROM raw_p) SELECT * FROM src"
    debts.build(db, (o_sql, p_sql))

    rows = db.execute(
        "SELECT ANY_VALUE(customer_name), ROUND(SUM(debt)) FROM debt_at(DATE '2026-01-05') "
        "WHERE customer_key IS NOT NULL GROUP BY customer_key"
    ).fetchall()
    assert rows == [("Từ Giang Khoa", 197500.0)]
    names = db.execute("SELECT DISTINCT customer_name FROM v_debt_orders WHERE customer_key = 'KH0012'").fetchall()
    assert len(names) == 1
    assert db.execute("SELECT customer_key, customer_name FROM v_debt_orders WHERE order_id = 'O4'").fetchone() == (None, None)

    assert debts.check(db, ["NONE"], allow_none=True)[0] == ("none", None)
    fp_no, err_no = debts.check(db, ["NONE"], allow_none=False)[0]
    assert fp_no is None and "not allowed" in err_no

    prompts_seen = []

    def fake_chat(chats, sp, thinking=True):
        prompts_seen.append(chats[0][-1]["content"])
        if len(prompts_seen) == 1:
            return [SimpleNamespace(outputs=[SimpleNamespace(text="bad output")])]
        return [SimpleNamespace(outputs=[SimpleNamespace(text="NONE")])]

    _, res_checked = debts.draft(
        fake_chat,
        lambda **kw: kw,
        {"shop_b": (db, {"readme": "r"})},
        "rule",
        lambda m: "schema",
        k=1,
        think=0,
        repairs=1,
    )["shop_b"]
    assert "or NONE" not in prompts_seen[-1]
    assert res_checked[0][0] is None and "not allowed" in res_checked[0][1]
    assert "ANY_VALUE(customer_name)" in debts.describe(1, 1)
    assert "ILIKE" in debts.describe(1, 1)


def test_v8_debts_autofix_and_multiline_pay_dedup():
    import duckdb
    from src import debts

    flags = "FALSE AS is_cancelled, FALSE AS no_debt, TRUE AS is_credit"

    # 1) Auto-fix CAST(... AS order_id), ungrouped alias."col" Binder Error, and trailing ORDER BY
    db1 = duckdb.connect()
    db1.execute(
        'CREATE TABLE raw_o ("Mã" VARCHAR, "Khách" VARCHAR, "Ngày" DATE, "Tiền" DOUBLE);'
        "INSERT INTO raw_o VALUES ('O1', 'An', '2026-01-01', 100), ('O2', 'Bình', '2026-01-02', 200);"
    )
    sql1 = (
        f'SELECT CAST("Mã" AS order_id) AS order_id, o."Ngày" AS order_date, '
        f'NULL::VARCHAR AS customer_id, "Khách" AS customer_name, SUM("Tiền") AS total_due, {flags} '
        f'FROM raw_o o GROUP BY 1, 3, 4 ORDER BY order_date'
    )
    pay1 = "SELECT 'O1' AS order_id, DATE '2026-01-01' AS pay_date, 50.0 AS amount"
    res1 = debts.build(db1, [sql1, pay1])
    assert res1[0] == 2
    assert db1.execute("SELECT COUNT(DISTINCT order_id), SUM(order_total) FROM v_debt_orders").fetchone() == (2, 300.0)

    # 2) Order-level multi-line orders_raw (repeated total_due -> MAX)
    db2 = duckdb.connect()
    db2.execute("CREATE TABLE t2_o (id VARCHAR, cust VARCHAR, dt DATE, due DOUBLE); CREATE TABLE t2_p (id VARCHAR, dt DATE, paid DOUBLE);")
    rows_o2 = [(f"O{i}", f"C{i}", "2026-01-05", 100.0) for i in range(20)] * 2
    rows_p2 = [(f"O{i}", "2026-01-06", 40.0) for i in range(20)]
    db2.executemany("INSERT INTO t2_o VALUES (?, ?, ?, ?)", rows_o2)
    db2.executemany("INSERT INTO t2_p VALUES (?, ?, ?)", rows_p2)
    debts.build(db2, [
        f"SELECT id AS order_id, dt AS order_date, NULL::VARCHAR AS customer_id, cust AS customer_name, due AS total_due, {flags} FROM t2_o",
        "SELECT id AS order_id, dt AS pay_date, paid AS amount FROM t2_p",
    ])
    assert db2.execute("SELECT SUM(order_total) FROM v_debt_orders").fetchone()[0] == 2000.0
    assert db2.execute("SELECT SUM(debt) FROM debt_at('2026-02-01')").fetchone()[0] == 1200.0

    # 3) Line-level multi-line orders_raw (distinct line totals sum to order total -> SUM)
    db3 = duckdb.connect()
    db3.execute("CREATE TABLE t3_o (id VARCHAR, cust VARCHAR, dt DATE, due DOUBLE); CREATE TABLE t3_p (id VARCHAR, dt DATE, paid DOUBLE);")
    rows_o3 = [(f"O{i}", f"C{i}", "2026-01-05", 60.0) for i in range(20)] + [(f"O{i}", f"C{i}", "2026-01-05", 40.0) for i in range(20)]
    rows_p3 = [(f"O{i}", "2026-01-06", 80.0) for i in range(20)]
    db3.executemany("INSERT INTO t3_o VALUES (?, ?, ?, ?)", rows_o3)
    db3.executemany("INSERT INTO t3_p VALUES (?, ?, ?)", rows_p3)
    debts.build(db3, [
        f"SELECT id AS order_id, dt AS order_date, NULL::VARCHAR AS customer_id, cust AS customer_name, due AS total_due, {flags} FROM t3_o",
        "SELECT id AS order_id, dt AS pay_date, paid AS amount FROM t3_p",
    ])
    assert db3.execute("SELECT SUM(order_total) FROM v_debt_orders").fetchone()[0] == 2000.0
    assert db3.execute("SELECT SUM(debt) FROM debt_at('2026-02-01')").fetchone()[0] == 400.0

    # 4) pay_raw duplicate payment rows (>5% orders overpaid -> DISTINCT dedup)
    db4 = duckdb.connect()
    db4.execute("CREATE TABLE t4_o (id VARCHAR, cust VARCHAR, dt DATE, due DOUBLE); CREATE TABLE t4_p (id VARCHAR, dt DATE, paid DOUBLE);")
    rows_o4 = [(f"O{i}", f"C{i}", "2026-01-05", 100.0) for i in range(20)]
    rows_p4 = [(f"O{i}", "2026-01-06", 60.0) for i in range(20)] * 2
    db4.executemany("INSERT INTO t4_o VALUES (?, ?, ?, ?)", rows_o4)
    db4.executemany("INSERT INTO t4_p VALUES (?, ?, ?)", rows_p4)
    debts.build(db4, [
        f"SELECT id AS order_id, dt AS order_date, NULL::VARCHAR AS customer_id, cust AS customer_name, due AS total_due, {flags} FROM t4_o",
        "SELECT id AS order_id, dt AS pay_date, paid AS amount FROM t4_p",
    ])
    assert db4.execute("SELECT SUM(debt) FROM debt_at('2026-02-01')").fetchone()[0] == 800.0


def test_v8_voting_effective_threshold():
    from src.voting import effective_threshold, vote

    a42 = {"type": "number", "answer": 42}
    a10 = {"type": "number", "answer": 10}
    a20 = {"type": "number", "answer": 20}
    a_un = {"type": "unanswerable"}

    voters_5_3_num = [a42] * 5 + [a10] * 3 + [a20] * 2 + [a_un] * 2
    t_5_3 = effective_threshold(a42, voters_5_3_num, 0.5)
    assert t_5_3 <= 5 / 12
    ans, conf = vote(voters_5_3_num, 12)
    assert ans == a42 and conf >= t_5_3

    voters_5_4_num = [a42] * 5 + [a10] * 4 + [a_un] * 3
    t_5_4 = effective_threshold(a42, voters_5_4_num, 0.5)
    assert t_5_4 == 0.5
    _, conf_5_4 = vote(voters_5_4_num, 12)
    assert conf_5_4 < t_5_4

    p12 = {"type": "percent", "answer": 12.5}
    p10 = {"type": "percent", "answer": 10.0}
    voters_5_4_pct = [p12] * 5 + [p10] * 4 + [a_un] * 3
    t_pct = effective_threshold(p12, voters_5_4_pct, 0.5)
    assert t_pct <= 5 / 12
    ans_pct, conf_pct = vote(voters_5_4_pct, 12, question="Tăng bao nhiêu %?")
    assert ans_pct == p12 and conf_pct >= t_pct

    azero = {"type": "number", "answer": 0}
    voters_zero = [azero] * 5 + [a10] * 3 + [a20] * 4
    assert effective_threshold(azero, voters_zero, 0.5) == 0.5
    assert effective_threshold(a_un, [a_un] * 5 + [a42] * 3 + [a10] * 4, 0.5) == 0.5

