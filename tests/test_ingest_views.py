"""Unit tests for ingest status classification and canonical view helpers."""
import threading
import duckdb
import pandas as pd
import pytest

from src.ingest import CANCELLED, RETURNED, STATUS_COL, canon_spellings, ckey, cleanup_db, norm, prepare, sandbox_db
from src import views


def test_ingest_status_returned_excludes_kiem_tra_lai():
    df = pd.DataFrame({
        "Số phiếu": ["S01", "S02", "S03", "S04", "S05"],
        "Tiến độ": ["Hoàn tất", "Hoàn tất", "Hủy phiếu", "Khách trả lại", "Hoàn tất"],
        "Ghi chú": ["Bình thường", "Kiểm tra lại tuần sau", "", "", "Hẹn kiểm tra lại phanh"],
    })
    out = prepare(df)
    assert out["_huy"].tolist() == [False, False, True, False, False]
    assert out["_tra"].tolist() == [False, False, False, True, False]


def test_ingest_note_fallback_when_no_status_col():
    df = pd.DataFrame({
        "Mã đơn": ["O1", "O1", "O2", "O3"],
        "Ghi chú": ["Bình thường", "Khách trả hàng", "Kiểm tra lại tuần sau", "Khách hủy đơn"],
    })
    out = prepare(df)
    assert out["_huy"].tolist() == [False, False, False, True]
    assert out["_tra"].tolist() == [False, True, False, False]
    # Order-level flags propagate to all lines of O1
    assert out["_don_tra"].tolist() == [True, True, False, False]


def test_views_customer_key_merges_trailing_phone_numbers():
    db = duckdb.connect()
    db.execute(
        "CREATE TABLE raw_sales AS SELECT * FROM (VALUES "
        "('O1', DATE '2026-01-01', 'P1', 1, 100000, NULL::VARCHAR, 'Doãn Khoa Cường'), "
        "('O2', DATE '2026-01-02', 'P1', 1, 100000, NULL::VARCHAR, 'Doãn Khoa Cường'), "
        "('O3', DATE '2026-01-03', 'P1', 1, 100000, NULL::VARCHAR, 'Doãn Khoa Cường 0356763236'), "
        "('O4', DATE '2026-01-03', 'P1', 1, 100000, NULL::VARCHAR, 'Trần Bình'), "
        "('O5', DATE '2026-01-04', 'P1', 1, 100000, NULL::VARCHAR, 'Trần Bình - 0901.234.567')"
        ") AS t(order_id, order_date, product_name, qty, amount, customer_id, customer_name)"
    )
    sql = (
        "SELECT order_id, order_date, NULL::TIMESTAMP AS order_ts, NULL::VARCHAR AS product_code, "
        "NULL::VARCHAR AS product_group, product_name, qty, 'cái' AS unit, amount, "
        "customer_id, customer_name, NULL::VARCHAR AS staff, NULL::VARCHAR AS channel, "
        "NULL::VARCHAR AS payment, false AS is_cancelled, false AS is_returned, 'item' AS line_kind "
        "FROM raw_sales"
    )
    views.build(db, sql)
    rows = db.execute("SELECT COUNT(DISTINCT customer_key), COUNT(*) FROM v_orders").fetchone()
    assert rows == (2, 5)
    cuong = db.execute("SELECT DISTINCT customer_name FROM v_orders WHERE customer_key = 'doankhoacuong'").fetchall()
    assert cuong == [("Doãn Khoa Cường",)]

    # Verify debts.CUSTOMER strips trailing phone numbers identically when customer_id is NULL
    from src import debts
    db.execute("CREATE TABLE raw_credit AS SELECT order_id, order_date, customer_id, customer_name, amount AS total_due, false AS is_cancelled, false AS no_debt, true AS is_credit FROM raw_sales")
    db.execute("CREATE TABLE raw_pay AS SELECT 'O1' AS order_id, DATE '2026-01-05' AS pay_date, 50000.0 AS amount")
    debts.build(db, ("SELECT * FROM raw_credit", "SELECT * FROM raw_pay"), prefix="t_debt_")
    assert db.execute("SELECT COUNT(DISTINCT customer_key) FROM t_debt_at(DATE '2026-01-05')").fetchone()[0] == 2


def test_views_unit_test_catches_base_qty_with_large_unit():
    db = duckdb.connect()
    db.execute(
        "CREATE TABLE raw_mixed AS "
        "SELECT 'O' || i::VARCHAR AS order_id, DATE '2026-01-01' AS order_date, "
        "CASE WHEN i % 2 = 0 THEN 'Bia A' ELSE 'Bia B' END AS product_name, "
        "1.0 AS qty, CASE WHEN i % 4 < 2 THEN 'lon' ELSE 'thùng' END AS unit, "
        "18000.0 AS amount "
        "FROM range(1, 40) t(i)"
    )
    sql = (
        "SELECT order_id, order_date, NULL::TIMESTAMP AS order_ts, NULL::VARCHAR AS product_code, "
        "NULL::VARCHAR AS product_group, product_name, qty, unit, amount, "
        "NULL::VARCHAR AS customer_id, NULL::VARCHAR AS customer_name, NULL::VARCHAR AS staff, "
        "NULL::VARCHAR AS channel, NULL::VARCHAR AS payment, false AS is_cancelled, "
        "false AS is_returned, 'item' AS line_kind FROM raw_mixed"
    )
    views.build(db, sql)
    with pytest.raises(ValueError, match="nearly the same price per qty"):
        views.unit_test(db, "v_")


def test_canon_spellings_rebuilds_without_update_segments():
    db = duckdb.connect(":memory:")
    db.execute(
        "CREATE TABLE orders AS SELECT * FROM (VALUES "
        "(1, 'Cà phê sữa đá', 'Khách hàng A', 35000.0, 'Cà phê sữa đá'), "
        "(2, 'Ca phe sua da', NULL, 35000.0, 'Ca phe sua da'), "
        "(3, 'Cà phê sữa đá', 'Khach hang A', 35000.0, 'sheet_x'), "
        "(4, NULL, 'Khách hàng A', 0.0, 'sheet_x')"
        ") AS t(id, item, customer, amount, _raw_keep)"
    )
    db.execute(
        "CREATE TABLE calendar AS SELECT * FROM (VALUES ('Cà phê sữa đá'), ('Ca phe sua da')) AS c(note)"
    )
    before_schema = db.execute("DESCRIBE orders").fetchall()

    changed = canon_spellings(db, ["orders", "calendar"])
    assert changed == 2
    assert db.execute("DESCRIBE orders").fetchall() == before_schema
    assert db.execute("SELECT id, item, customer, amount, _raw_keep FROM orders").fetchall() == [
        (1, "Cà phê sữa đá", "Khách hàng A", 35000.0, "Cà phê sữa đá"),
        (2, "Cà phê sữa đá", None, 35000.0, "Ca phe sua da"),
        (3, "Cà phê sữa đá", "Khách hàng A", 35000.0, "sheet_x"),
        (4, None, "Khách hàng A", 0.0, "sheet_x"),
    ]
    # calendar and _-prefixed columns remain untouched
    assert db.execute("SELECT note FROM calendar").fetchall() == [("Cà phê sữa đá",), ("Ca phe sua da",)]
    # Zero DuckDB UpdateSegments exist (preventing UpdateMergeFetch<string_t> segfaults)
    assert db.execute("SELECT * FROM pragma_storage_info('orders') WHERE has_updates").fetchall() == []


def test_canon_spellings_rowid_column_and_interrupted_scan():
    db = duckdb.connect(":memory:")
    db.execute(
        "CREATE TABLE big AS SELECT i AS rowid, "
        "CASE WHEN i % 5 = 0 THEN NULL WHEN i % 7 = 0 THEN 'San pham dai ten chuan hoa' ELSE 'Sản phẩm dài tên chuẩn hóa' END AS name "
        "FROM range(60000) t(i)"
    )
    changed = canon_spellings(db, ["big"])
    assert changed > 0
    assert db.execute("SELECT * FROM pragma_storage_info('big') WHERE has_updates").fetchall() == []
    assert db.execute("SELECT DISTINCT name FROM big WHERE name IS NOT NULL").fetchall() == [("Sản phẩm dài tên chuẩn hóa",)]

    # Verify interrupted parallel scan recovers cleanly
    timer = threading.Timer(0.01, db.interrupt)
    timer.start()
    try:
        db.execute("SELECT count(*) FROM big a JOIN big b ON (a.rowid % 200) = (b.rowid % 200)").fetchall()
    except Exception:
        pass
    finally:
        timer.cancel()
    assert db.execute("SELECT count(*) FROM big").fetchone()[0] == 60000
    db.close()


def test_sandbox_db_isolates_temp_directory_and_cleans_up():
    from pathlib import Path

    db1, m1 = duckdb.connect(":memory:"), {}
    db2, m2 = duckdb.connect(":memory:"), {}
    t1 = Path(sandbox_db(db1, "dev_001", meta=m1))
    t2 = Path(sandbox_db(db2, "dev_002", meta=m2))
    assert t1 != t2 and t1.is_dir() and t2.is_dir()
    assert db1.execute("SELECT current_setting('temp_directory')").fetchone()[0] == str(t1)
    assert db1.execute("SELECT current_setting('enable_external_access')").fetchone()[0] is False
    cleanup_db(db1, m1)
    cleanup_db(db2, m2)
    assert not t1.exists() and not t2.exists() and "_tmp_dir" not in m1


def test_views_build_rejects_walkin_aliases_preserves_surname_le():
    db = duckdb.connect()
    db.execute(
        "CREATE TABLE raw_wk AS "
        "SELECT 'O' || i::VARCHAR AS order_id, DATE '2026-01-01' AS order_date, 'SP1' AS product_name, 1.0 AS qty, 'cái' AS unit, 10000.0 AS amount, "
        "CASE WHEN i % 5 = 0 THEN 'KL' WHEN i % 5 = 1 THEN 'Lẻ' WHEN i % 5 = 2 THEN 'Khách lẻ' WHEN i % 5 = 3 THEN 'Lê' ELSE 'Trần' END AS cname "
        "FROM range(1, 31) t(i)"
    )
    sql_leaky = (
        "SELECT order_id, order_date, NULL::TIMESTAMP AS order_ts, NULL::VARCHAR AS product_code, NULL::VARCHAR AS product_group, "
        "product_name, qty, unit, amount, NULL::VARCHAR AS customer_id, cname AS customer_name, NULL::VARCHAR AS staff, "
        "NULL::VARCHAR AS channel, NULL::VARCHAR AS payment, false AS is_cancelled, false AS is_returned, 'item' AS line_kind FROM raw_wk"
    )
    with pytest.raises(ValueError, match="walk-in"):
        views.build(db, sql_leaky)

    sql_clean = (
        "SELECT order_id, order_date, NULL::TIMESTAMP AS order_ts, NULL::VARCHAR AS product_code, NULL::VARCHAR AS product_group, "
        "product_name, qty, unit, amount, NULL::VARCHAR AS customer_id, "
        "CASE WHEN lower(trim(cname)) IN ('khách lẻ', 'kl', 'lẻ') THEN NULL ELSE cname END AS customer_name, "
        "NULL::VARCHAR AS staff, NULL::VARCHAR AS channel, NULL::VARCHAR AS payment, "
        "false AS is_cancelled, false AS is_returned, 'item' AS line_kind FROM raw_wk"
    )
    views.build(db, sql_clean)
    assert sorted(r[0] for r in db.execute("SELECT DISTINCT customer_name FROM v_orders WHERE customer_name IS NOT NULL").fetchall()) == ["Lê", "Trần"]


def test_views_time_test_catches_varchar_time_column():
    db = duckdb.connect()
    db.execute(
        "CREATE TABLE sales_time AS SELECT * FROM (VALUES "
        "('O1', DATE '2026-02-01', '08:15:00', 'SP', 1.0, 10000.0), "
        "('O2', DATE '2026-02-01', '14:30:00', 'SP', 1.0, 10000.0)"
        ") AS t(id, ngay, gio, sp, qty, amt)"
    )
    sql_midnight = (
        "SELECT id AS order_id, ngay AS order_date, CAST(ngay AS TIMESTAMP) AS order_ts, NULL::VARCHAR AS product_code, "
        "NULL::VARCHAR AS product_group, sp AS product_name, qty, 'cái' AS unit, amt AS amount, NULL::VARCHAR AS customer_id, "
        "NULL::VARCHAR AS customer_name, NULL::VARCHAR AS staff, NULL::VARCHAR AS channel, NULL::VARCHAR AS payment, "
        "false AS is_cancelled, false AS is_returned, 'item' AS line_kind FROM sales_time"
    )
    views.build(db, sql_midnight)
    with pytest.raises(ValueError, match='"sales_time"\\."gio"'):
        views.time_test(db, "v_", sql_midnight)

    sql_timed = (
        "SELECT id AS order_id, ngay AS order_date, CAST(ngay AS DATE) + TRY_CAST(trim(gio) AS TIME) AS order_ts, NULL::VARCHAR AS product_code, "
        "NULL::VARCHAR AS product_group, sp AS product_name, qty, 'cái' AS unit, amt AS amount, NULL::VARCHAR AS customer_id, "
        "NULL::VARCHAR AS customer_name, NULL::VARCHAR AS staff, NULL::VARCHAR AS channel, NULL::VARCHAR AS payment, "
        "false AS is_cancelled, false AS is_returned, 'item' AS line_kind FROM sales_time"
    )
    views.build(db, sql_timed)
    views.time_test(db, "v_", sql_timed)


def test_views_build_cleans_walkin_customer_id_when_name_is_null():
    db = duckdb.connect()
    db.execute(
        "CREATE TABLE raw_walkin AS "
        "SELECT 'O' || i::VARCHAR AS order_id, DATE '2026-04-01' AS order_date, "
        "'Bim bim' AS product_name, 1.0 AS qty, 'goi' AS unit, 10000.0 AS amount, "
        "CASE WHEN i <= 40 THEN 'Khách lẻ' ELSE 'KH' || i::VARCHAR END AS customer_id, "
        "CASE WHEN i <= 40 THEN NULL ELSE 'Khách ' || i::VARCHAR END AS customer_name "
        "FROM range(1, 101) t(i)"
    )
    sql = (
        "SELECT order_id, order_date, NULL::TIMESTAMP AS order_ts, NULL::VARCHAR AS product_code, "
        "NULL::VARCHAR AS product_group, product_name, qty, unit, amount, "
        "customer_id, customer_name, NULL::VARCHAR AS staff, NULL::VARCHAR AS channel, "
        "NULL::VARCHAR AS payment, false AS is_cancelled, false AS is_returned, 'item' AS line_kind "
        "FROM raw_walkin"
    )
    views.build(db, sql)
    null_cnt = db.execute("SELECT count(*) FROM v_orders WHERE customer_key IS NULL").fetchone()[0]
    assert null_cnt == 40


def test_views_build_auto_reclassifies_adjust_lines_preserves_returned_items():
    import duckdb
    from src import views

    db = duckdb.connect(":memory:")
    sql = """
    SELECT * FROM (VALUES
      ('O1', DATE '2025-05-01', TIMESTAMP '2025-05-01 09:00:00', 'P1', NULL, 'Dùng 200 điểm', 1.0, 'lần', -20000.0, NULL, NULL, NULL, NULL, NULL, FALSE, FALSE, 'item'),
      ('O1', DATE '2025-05-01', TIMESTAMP '2025-05-01 09:00:00', 'P2', 'Đồ uống', 'Trà sữa', 2.0, 'ly', 50000.0, NULL, NULL, NULL, NULL, NULL, FALSE, FALSE, 'item'),
      ('O2', DATE '2025-05-02', TIMESTAMP '2025-05-02 10:00:00', 'P2', NULL, 'Trà sữa', -1.0, 'ly', -25000.0, NULL, NULL, NULL, NULL, NULL, FALSE, TRUE, 'item'),
      ('O3', DATE '2025-05-03', TIMESTAMP '2025-05-03 11:00:00', NULL, NULL, 'Giảm trực tiếp', 1.0, 'lần', -10000.0, NULL, NULL, NULL, NULL, NULL, FALSE, FALSE, 'item'),
      ('O3', DATE '2025-05-03', TIMESTAMP '2025-05-03 11:00:00', 'P2', 'Đồ uống', 'Trà sữa', 1.0, 'ly', 25000.0, NULL, NULL, NULL, NULL, NULL, FALSE, FALSE, 'item')
    ) AS t(order_id, order_date, order_ts, product_code, product_group, product_name, qty, unit, amount, customer_id, customer_name, staff, channel, payment, is_cancelled, is_returned, line_kind)
    """
    views.build(db, sql, prefix="v_")
    kinds = {r[0]: r[1] for r in db.execute("SELECT product_name, line_kind FROM v_sales_all").fetchall()}
    assert kinds["Dùng 200 điểm"] == "adjust"
    assert kinds["Giảm trực tiếp"] == "adjust"
    # Negative returned line must remain 'item', while the returned order O2 is filtered out of v_sales
    ret_kind = db.execute("SELECT line_kind FROM v_sales_all WHERE order_id = 'O2'").fetchone()[0]
    assert ret_kind == "item"
    assert db.execute("SELECT COUNT(*) FROM v_sales WHERE line_kind = 'item' AND amount < 0").fetchone()[0] == 0
    db.close()


def test_views_build_canonicalizes_unique_staff_nicknames_not_ambiguous():
    import duckdb
    from src import views

    db = duckdb.connect(":memory:")
    sql = """
    SELECT * FROM (VALUES
      ('O1', DATE '2025-05-01', NULL, 'P1', NULL, 'Sửa xe', 1.0, 'lần', 100000.0, NULL, NULL, 'Hà Loan Đạt', NULL, NULL, FALSE, FALSE, 'item'),
      ('O2', DATE '2025-05-02', NULL, 'P1', NULL, 'Sửa xe', 1.0, 'lần', 100000.0, NULL, NULL, 'A.Đạt', NULL, NULL, FALSE, FALSE, 'item'),
      ('O3', DATE '2025-05-03', NULL, 'P1', NULL, 'Sửa xe', 1.0, 'lần', 100000.0, NULL, NULL, 'a Đạt', NULL, NULL, FALSE, FALSE, 'item'),
      ('O4', DATE '2025-05-04', NULL, 'P1', NULL, 'Sửa xe', 1.0, 'lần', 100000.0, NULL, NULL, 'Đạt', NULL, NULL, FALSE, FALSE, 'item'),
      ('O5', DATE '2025-05-05', NULL, 'P1', NULL, 'Sửa xe', 1.0, 'lần', 100000.0, NULL, NULL, 'Nguyễn Văn An', NULL, NULL, FALSE, FALSE, 'item'),
      ('O6', DATE '2025-05-06', NULL, 'P1', NULL, 'Sửa xe', 1.0, 'lần', 100000.0, NULL, NULL, 'Trần Thị An', NULL, NULL, FALSE, FALSE, 'item'),
      ('O7', DATE '2025-05-07', NULL, 'P1', NULL, 'Sửa xe', 1.0, 'lần', 100000.0, NULL, NULL, 'An', NULL, NULL, FALSE, FALSE, 'item')
    ) AS t(order_id, order_date, order_ts, product_code, product_group, product_name, qty, unit, amount, customer_id, customer_name, staff, channel, payment, is_cancelled, is_returned, line_kind)
    """
    views.build(db, sql, prefix="v_")
    staff_by_id = dict(db.execute("SELECT order_id, staff FROM v_sales ORDER BY order_id").fetchall())
    assert staff_by_id["O2"] == "Hà Loan Đạt"
    assert staff_by_id["O3"] == "Hà Loan Đạt"
    assert staff_by_id["O4"] == "Hà Loan Đạt"
    assert staff_by_id["O7"] == "An"
    db.close()


def test_views_meta_col_test_flags_unmapped_staff():
    import duckdb
    import pytest
    from src import views

    db = duckdb.connect(":memory:")
    db.execute("""CREATE TABLE raw_sales AS SELECT 'O1' AS id, DATE '2025-05-01' AS d, 'Bánh' AS sp, 10000.0 AS amt, 'Minh' AS "Nhân viên bán" """)
    sql = """
    SELECT id AS order_id, d AS order_date, CAST(NULL AS TIMESTAMP) AS order_ts,
      CAST(NULL AS VARCHAR) AS product_code, CAST(NULL AS VARCHAR) AS product_group, sp AS product_name,
      1.0 AS qty, 'cái' AS unit, amt AS amount, CAST(NULL AS VARCHAR) AS customer_id, CAST(NULL AS VARCHAR) AS customer_name,
      CAST(NULL AS VARCHAR) AS staff, CAST(NULL AS VARCHAR) AS channel, CAST(NULL AS VARCHAR) AS payment,
      FALSE AS is_cancelled, FALSE AS is_returned, 'item' AS line_kind
    FROM "raw_sales"
    """
    views.build(db, sql, prefix="v_")
    with pytest.raises(ValueError, match="staff is NULL on all lines"):
        views.meta_col_test(db, "v_", sql)
    db.close()


def test_views_qty_by_price_handles_monthly_price_increase():
    import duckdb
    from src import views

    db = duckdb.connect(":memory:")
    rows = []
    # Month 1 (2025-01): base price 1200, pack of 10 price 12000
    for i in range(1, 13):
        rows.append(f"('M1_{i}', DATE '2025-01-{(i % 20) + 1:02d}', NULL, NULL, NULL, 'Thuốc T', 1.0, 'vỉ', 1200.0, NULL, NULL, NULL, NULL, NULL, FALSE, FALSE, 'item')")
    rows.append("('M1_P', DATE '2025-01-15', NULL, NULL, NULL, 'Thuốc T', 1.0, 'vỉ', 12000.0, NULL, NULL, NULL, NULL, NULL, FALSE, FALSE, 'item')")
    # Month 2 (2025-02): price increases to 1400 base, 14000 pack of 10
    for i in range(1, 13):
        rows.append(f"('M2_{i}', DATE '2025-02-{(i % 20) + 1:02d}', NULL, NULL, NULL, 'Thuốc T', 1.0, 'vỉ', 1400.0, NULL, NULL, NULL, NULL, NULL, FALSE, FALSE, 'item')")
    rows.append("('M2_P', DATE '2025-02-15', NULL, NULL, NULL, 'Thuốc T', 1.0, 'vỉ', 14000.0, NULL, NULL, NULL, NULL, NULL, FALSE, FALSE, 'item')")

    raw_sql = (
        "SELECT * FROM (VALUES " + ", ".join(rows) +
        ") AS t(order_id, order_date, order_ts, product_code, product_group, product_name, qty, unit, amount, customer_id, customer_name, staff, channel, payment, is_cancelled, is_returned, line_kind)"
    )
    fixed_sql = views.qty_by_price(raw_sql)
    views.build(db, fixed_sql, prefix="v_")
    qmap = dict(db.execute("SELECT order_id, qty FROM v_sales WHERE order_id IN ('M1_P', 'M2_P', 'M2_1')").fetchall())
    assert qmap["M1_P"] == 10.0
    assert qmap["M2_P"] == 10.0
    assert qmap["M2_1"] == 1.0
    db.close()


def test_views_build_zero_rows_raises_value_error_not_type_error():
    import duckdb
    import pytest
    from src import views

    db = duckdb.connect(":memory:")
    sql = """
    SELECT
      CAST(NULL AS VARCHAR) AS order_id, CAST(NULL AS DATE) AS order_date, CAST(NULL AS TIMESTAMP) AS order_ts,
      CAST(NULL AS VARCHAR) AS product_code, CAST(NULL AS VARCHAR) AS product_group, CAST(NULL AS VARCHAR) AS product_name,
      CAST(NULL AS DOUBLE) AS qty, CAST(NULL AS VARCHAR) AS unit, CAST(NULL AS DOUBLE) AS amount,
      CAST(NULL AS VARCHAR) AS customer_id, CAST(NULL AS VARCHAR) AS customer_name,
      CAST(NULL AS VARCHAR) AS staff, CAST(NULL AS VARCHAR) AS channel, CAST(NULL AS VARCHAR) AS payment,
      FALSE AS is_cancelled, FALSE AS is_returned, 'item' AS line_kind
    WHERE FALSE
    """
    with pytest.raises(ValueError, match="unusable view: rows=0"):
        views.build(db, sql, prefix="v_")
    db.close()


def test_views_build_splits_inline_topping_and_canonicalizes():
    import datetime as dt
    import duckdb
    from src import views

    db = duckdb.connect(":memory:")
    db.execute(
        """
        CREATE TABLE orders (
            oid VARCHAR,
            ngay DATE,
            ten_sp VARCHAR,
            sl DOUBLE,
            dvt VARCHAR,
            tong DOUBLE
        )
        """
    )
    db.executemany(
        "INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?)",
        [
            ("O1", dt.date(2026, 4, 1), "Cà phê sữa (M)", 1.0, "ly", 29000.0),
            ("O2", dt.date(2026, 4, 2), "Cà phê sữa (M) + Thạch cà phê (7.000đ)", 1.0, "ly", 36000.0),
            ("O3", dt.date(2026, 4, 3), "Cà phê sữa (M) + Thạch cà phê (7.000đ)", 1.0, "ly", 36000.0),
            ("O4", dt.date(2026, 4, 4), "Ca phe sua (M) + 2 Thach ca phe (14.000đ)", 1.0, "ly", 43000.0),
            ("O5", dt.date(2026, 4, 5), "Latte (M) + THẠCH CÀ PHÊ (7.000đ)", 1.0, "ly", 47000.0),
        ],
    )
    sql = """
    SELECT
        oid AS order_id,
        ngay AS order_date,
        CAST(ngay AS TIMESTAMP) AS order_ts,
        ten_sp AS product_code,
        NULL::VARCHAR AS product_group,
        ten_sp AS product_name,
        sl AS qty,
        dvt AS unit,
        tong AS amount,
        NULL::VARCHAR AS customer_id,
        NULL::VARCHAR AS customer_name,
        NULL::VARCHAR AS staff,
        NULL::VARCHAR AS channel,
        NULL::VARCHAR AS payment,
        FALSE AS is_cancelled,
        FALSE AS is_returned,
        'item' AS line_kind
    FROM orders
    """
    views.build(db, sql, prefix="v_")

    raw_total = db.execute("SELECT SUM(tong) FROM orders").fetchone()[0]
    view_total = db.execute("SELECT SUM(amount) FROM v_sales").fetchone()[0]
    assert view_total == raw_total

    cps = db.execute(
        """
        SELECT product_name, product_code, COUNT(*), SUM(qty), SUM(amount)
        FROM v_sales
        WHERE lower(strip_accents(product_name)) LIKE '%ca phe sua%'
        GROUP BY 1, 2
        """
    ).fetchall()
    assert cps == [("Cà phê sữa (M)", "Cà phê sữa (M)", 4, 4.0, 116000.0)]

    topping = db.execute(
        """
        SELECT product_name, product_code, unit, COUNT(*), SUM(qty), SUM(amount)
        FROM v_sales
        WHERE lower(strip_accents(product_name)) LIKE '%thach ca phe%'
        GROUP BY 1, 2, 3
        """
    ).fetchall()
    assert topping == [("Topping Thạch cà phê", "Topping Thạch cà phê", "phần", 4, 5.0, 35000.0)]
    db.close()


def test_views_catalog_test_catches_literal_coalesce_and_missing_or_join():
    import datetime as dt
    import duckdb
    from src import views

    db = duckdb.connect(":memory:")
    db.execute("CREATE TABLE cat (ghi_tat VARCHAR, ten_hang VARCHAR, loai VARCHAR)")
    db.executemany(
        "INSERT INTO cat VALUES (?, ?, ?)",
        [
            ("IP15P", "iPhone 15 Pro", "máy mới"),
            ("OLMS", "Ốp lưng MagSafe", "phụ kiện"),
            ("C20W", "Củ sạc 20W", "phụ kiện"),
        ],
    )
    db.execute("CREATE TABLE sb (stt VARCHAR, ngay DATE, hang VARCHAR, sl DOUBLE, tien DOUBLE)")
    rows = []
    for i in range(1, 9):
        rows.append((str(i), dt.date(2026, 4, i), "IP15P", 1.0, 25000000.0))
    rows.append(("9", dt.date(2026, 4, 9), "Ốp lưng MagSafe", 1.0, 350000.0))
    rows.append(("10", dt.date(2026, 4, 10), "Củ sạc 20W", 1.0, 450000.0))
    db.executemany("INSERT INTO sb VALUES (?, ?, ?, ?, ?)", rows)

    def _make_sql(pg_expr: str, join_cond: str) -> str:
        return f"""
        SELECT
            s.stt AS order_id,
            s.ngay AS order_date,
            CAST(s.ngay AS TIMESTAMP) AS order_ts,
            s.hang AS product_code,
            {pg_expr} AS product_group,
            COALESCE(c.ten_hang, s.hang) AS product_name,
            s.sl AS qty,
            'cái' AS unit,
            s.tien AS amount,
            NULL::VARCHAR AS customer_id,
            NULL::VARCHAR AS customer_name,
            NULL::VARCHAR AS staff,
            NULL::VARCHAR AS channel,
            NULL::VARCHAR AS payment,
            FALSE AS is_cancelled,
            FALSE AS is_returned,
            'item' AS line_kind
        FROM sb s
        LEFT JOIN cat c ON {join_cond}
        """

    bad_literal = _make_sql(
        "COALESCE(c.loai, 'phụ kiện')",
        "lower(trim(s.hang)) = lower(trim(c.ghi_tat))",
    )
    views.build(db, bad_literal, prefix="v_")
    with pytest.raises(ValueError, match="do NOT fill unmatched product_group"):
        views.catalog_test(db, "v_", bad_literal)

    bad_missing_or = _make_sql(
        "c.loai",
        "lower(trim(s.hang)) = lower(trim(c.ghi_tat))",
    )
    views.build(db, bad_missing_or, prefix="v_")
    with pytest.raises(ValueError, match="match it on every way a line names the item"):
        views.catalog_test(db, "v_", bad_missing_or)

    good_sql = _make_sql(
        "c.loai",
        "lower(trim(s.hang)) = lower(trim(c.ghi_tat)) OR lower(trim(s.hang)) = lower(trim(c.ten_hang))",
    )
    views.build(db, good_sql, prefix="v_")
    assert views.catalog_test(db, "v_", good_sql) is None
    db.close()


def test_views_and_debts_dedup_cache_and_timed_run_cleanup(monkeypatch):
    import datetime as dt
    import duckdb
    import pytest
    from src import debts, views

    db = duckdb.connect(":memory:")
    db.execute(
        """
        CREATE TABLE sales_raw (
            oid VARCHAR, ngay DATE, sp VARCHAR, sl DOUBLE, tien DOUBLE,
            khach VARCHAR, pay DOUBLE, credit BOOLEAN
        )
        """
    )
    db.executemany(
        "INSERT INTO sales_raw VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
            ("O1", dt.date(2026, 4, 1), "Máy A", 1.0, 1000000.0, "Anh An", 600000.0, True),
            ("O2", dt.date(2026, 4, 2), "Máy B", 1.0, 2000000.0, "Chị Bình", 2000000.0, False),
            ("O3", dt.date(2026, 4, 3), "Máy C", 1.0, 1500000.0, "Anh Cường", 1500000.0, False),
        ],
    )

    view_sql = """
    SELECT
        oid AS order_id,
        ngay AS order_date,
        CAST(ngay AS TIMESTAMP) AS order_ts,
        NULL::VARCHAR AS product_code,
        NULL::VARCHAR AS product_group,
        sp AS product_name,
        sl AS qty,
        'cái' AS unit,
        tien AS amount,
        NULL::VARCHAR AS customer_id,
        khach AS customer_name,
        NULL::VARCHAR AS staff,
        NULL::VARCHAR AS channel,
        NULL::VARCHAR AS payment,
        FALSE AS is_cancelled,
        FALSE AS is_returned,
        'item' AS line_kind
    FROM sales_raw
    """
    real_vbuild = views.build
    v_calls = {"n": 0}

    def counted_vbuild(conn, s, prefix="v_"):
        v_calls["n"] += 1
        return real_vbuild(conn, s, prefix=prefix)

    monkeypatch.setattr(views, "build", counted_vbuild)
    fenced_view = f"```sql\n{view_sql.strip()}\n```"
    drafts = [
        fenced_view,
        f"<think>reasoning</think>\n{fenced_view}",
        f"  ```sql\n  {view_sql.strip()}  \n```  ",
        fenced_view,
    ]
    res = views.check(db, drafts)
    assert len(res) == 4
    assert all(fp is not None for fp, _ in res)
    assert v_calls["n"] == 1

    best_sql, n_agree = views.pick_soft(db, drafts)
    assert best_sql is not None and n_agree == 4
    assert v_calls["n"] == 3

    orders_sql = """
    SELECT
        oid AS order_id,
        ngay AS order_date,
        NULL::VARCHAR AS customer_id,
        khach AS customer_name,
        tien AS total_due,
        FALSE AS is_cancelled,
        NOT credit AS no_debt,
        credit AS is_credit
    FROM sales_raw
    """
    pays_sql = """
    SELECT
        oid AS order_id,
        ngay AS pay_date,
        pay AS amount
    FROM sales_raw
    WHERE pay > 0
    """
    real_dbuild = debts.build
    d_calls = {"n": 0}

    def counted_dbuild(conn, sqls, prefix="v_"):
        d_calls["n"] += 1
        return real_dbuild(conn, sqls, prefix=prefix)

    monkeypatch.setattr(debts, "build", counted_dbuild)
    fenced_debt = f"```sql\n{orders_sql.strip()}\n```\n```sql\n{pays_sql.strip()}\n```"
    debt_drafts = [fenced_debt, f"<think>ok</think>\n{fenced_debt}", f"  {fenced_debt}  "]
    d_res = debts.check(db, debt_drafts, allow_none=True)
    assert len(d_res) == 3
    assert all(fp is not None for fp, _ in d_res)
    assert d_calls["n"] == 1

    # Verify _timed_run interrupts runaway DuckDB queries cleanly and cleans up temp tables
    real_vbuild(db, view_sql, prefix="v_")

    def runaway_view():
        db.execute("CREATE OR REPLACE TABLE _cand_sales_all AS SELECT 1 AS x")
        db.execute("SELECT COUNT(*) FROM range(50000) a, range(50000) b").fetchall()

    with pytest.raises((TimeoutError, duckdb.InterruptException)):
        views._timed_run(db, runaway_view, timeout=0.05, cleanup_prefix="_cand_")

    leaked_v = [r[0] for r in db.execute("SELECT table_name FROM duckdb_tables() WHERE table_name LIKE '_cand_%'").fetchall()]
    assert leaked_v == []
    assert db.execute("SELECT 42").fetchone() == (42,)

    def runaway_debt():
        db.execute("CREATE OR REPLACE TABLE _cand_debt_orders_raw AS SELECT 1 AS x")
        db.execute("SELECT COUNT(*) FROM range(50000) a, range(50000) b").fetchall()

    with pytest.raises((TimeoutError, duckdb.InterruptException)):
        debts._timed_run(db, runaway_debt, timeout=0.05, cleanup_prefix="_cand_debt_")

    leaked_d = [r[0] for r in db.execute("SELECT table_name FROM duckdb_tables() WHERE table_name LIKE '_cand_debt_%'").fetchall()]
    assert leaked_d == []
    assert db.execute("SELECT 99").fetchone() == (99,)
    db.close()


def test_unit_coalesce_unit_test_and_hide_raw():
    import duckdb
    import pandas as pd
    import pytest
    from src import ingest, views

    # 1) Bidirectional unit-column coalescing in ingest.prepare
    df = pd.DataFrame({
        "Đơn vị tính": ["Hộp", "Vỉ", None, "Chai"],
        "Số lượng": ["2 hộp", "1", "3 viên", "1 chai"],
    })
    out = ingest.prepare(df)
    assert out["Đơn vị tính"].isna().sum() == 0
    assert out["Số lượng (đơn vị ghi kèm)"].isna().sum() == 0
    assert out.loc[2, "Đơn vị tính"] == "viên"
    assert out.loc[1, "Số lượng (đơn vị ghi kèm)"] == "Vỉ"

    # 2) views.unit_test rejects half-NULL unit views and accepts full-unit views
    db = duckdb.connect(":memory:")
    db.execute(
        "CREATE TABLE sales_raw AS "
        "SELECT 'O' || i::VARCHAR AS oid, DATE '2026-04-01' AS ngay, 'Bim bim siêu cay' AS sp, "
        "1.0 AS sl, CASE WHEN i <= 5 THEN 'gói' ELSE NULL END AS u_half, 'gói' AS u_full, "
        "10000.0 AS tien FROM range(1, 11) t(i)"
    )

    def _sql(unit_col):
        return (
            f"SELECT oid AS order_id, ngay AS order_date, NULL::TIMESTAMP AS order_ts, "
            f"NULL::VARCHAR AS product_code, NULL::VARCHAR AS product_group, sp AS product_name, "
            f"sl AS qty, {unit_col} AS unit, tien AS amount, NULL::VARCHAR AS customer_id, "
            f"NULL::VARCHAR AS customer_name, NULL::VARCHAR AS staff, NULL::VARCHAR AS channel, "
            f"NULL::VARCHAR AS payment, FALSE AS is_cancelled, FALSE AS is_returned, 'item' AS line_kind "
            f"FROM sales_raw"
        )

    views.build(db, _sql("u_half"), prefix="v_")
    with pytest.raises(ValueError, match="unit is NULL on 50%"):
        views.unit_test(db, "v_")

    views.build(db, _sql("u_full"), prefix="v_")
    assert views.unit_test(db, "v_") is None

    # 3) views.hide_raw preserves sample values/ranges via compact_schema_text
    full_meta = {
        "readme": "Test shop",
        "tables": [
            {
                "name": "sales_raw",
                "rows": 10,
                "columns": [
                    ("sp", "VARCHAR", 1, ["Bim bim siêu cay"]),
                    ("ngay", "DATE", None, ("2026-04-01", "2026-04-10")),
                    ("tien", "DOUBLE", None, (10000.0, 20000.0)),
                ],
            }
        ],
    }
    shown, extra = views.hide_raw(db, full_meta, _sql("u_full"))
    assert shown["tables"] == []
    assert "RAW SALES TABLES" in extra
    assert "Bim bim siêu cay" in extra
    assert "10000" in extra
    db.close()


def test_fix_cast_as_order_id_no_backtracking():
    import time
    from src import debts

    rewritten = debts._fix_cast_as_order_id(
        "SELECT CAST(id AS order_id), TRY_CAST(coalesce(a, b) AS order_id) FROM t"
    )
    assert rewritten == "SELECT CAST(id AS VARCHAR), TRY_CAST(coalesce(a, b) AS VARCHAR) FROM t"

    # Regression test for v8 O(2^N) backtracking when CAST(...) wraps nested expressions ending in AS VARCHAR
    long_sql = (
        'SELECT CAST(TRY_CAST("Mã đơn" AS BIGINT) || \'-\' || COALESCE("Khách hàng", \'\') '
        '|| COALESCE("Ghi chú dài", \'\') || COALESCE("Chi nhánh", \'\') AS VARCHAR) AS order_id, '
        'CAST(COALESCE("Tổng tiền", 0) - COALESCE("Giảm giá", 0) + COALESCE("Phụ thu", 0) AS DOUBLE) AS total_due '
        'FROM "orders_raw"'
    )
    t0 = time.monotonic()
    out = debts._fix_cast_as_order_id(long_sql)
    elapsed = time.monotonic() - t0
    assert out == long_sql
    assert elapsed < 0.05


def test_debts_timed_run_interrupts_multi_statement_and_swallowed_exceptions():
    import time
    import duckdb
    import pytest
    from src import debts

    db = duckdb.connect(":memory:")

    def multi_stmt():
        try:
            db.execute("SELECT COUNT(*) FROM range(50000) a, range(50000) b").fetchall()
        except Exception:
            # Even if an inner statement swallows Exception and starts another heavy query,
            # the repeating watchdog must still interrupt the second statement.
            pass
        db.execute("SELECT COUNT(*) FROM range(50000) a, range(50000) b").fetchall()

    t0 = time.monotonic()
    with pytest.raises((TimeoutError, duckdb.InterruptException)):
        debts._timed_run(db, multi_stmt, timeout=0.3, cleanup_prefix="_cand_debt_")
    elapsed = time.monotonic() - t0
    assert elapsed < 2.0
    assert db.execute("SELECT 123").fetchone() == (123,)
    db.close()


