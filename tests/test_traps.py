"""Unit tests for Stage 2: non-destructive ingest, 0-LLM trap scanner, and view enrichment."""
from __future__ import annotations

import duckdb
import pandas as pd
import pytest

from src import ingest, traps, views


def _write_csv(path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text.lstrip("\n"), encoding="utf-8")


# ---------------------------------------------------------------------------
# 1. Non-destructive ingest, provenance, rulebook integrity & all_rows
# ---------------------------------------------------------------------------


def test_ingest_provenance_excluded_rulebook_and_all_rows(tmp_path):
    rule_text = "# Rulebook\nKhong duoc tu y sua quy tac nghiep vu.\n"
    rule_path = tmp_path / "data" / "shop_a" / "README.md"
    rule_path.parent.mkdir(parents=True, exist_ok=True)
    rule_path.write_text(rule_text, encoding="utf-8")

    # Small lookup table (<= 12 rows, <= 10 cols) -> should include profile.all_rows
    _write_csv(
        tmp_path / "data" / "shop_a" / "nhan_vien.csv",
        """
        Ma NV,Ten NV,Ty le hoa hong
        NV1,Đạt,10
        NV2,Phúc,12
        NV3,Lan,15
        """,
    )

    # Raw sales CSV with banner, repeated header, continuation row, duplicate export row, and total row
    lines = [
        "BÁO CÁO BÁN HÀNG THÁNG 01/2026,,,,,",  # row 1 (title before header)
        ",,,,,",  # row 2 (blank line)
        "Mã đơn,Ngày,Tên hàng,Số lượng,Thành tiền,Trạng thái",  # row 3 (header)
        "DH01,05/01/2026,Cà phê sữa,2,60000,Hoàn thành",  # row 4
        "DH01,05/01/2026,Bánh mì,1,25000,Hoàn thành",  # row 5
        "DH01,05/01/2026,Bánh mì,1,25000,Hoàn thành",  # row 6 (exact duplicate export row)
        "Mã đơn,Ngày,Tên hàng,Số lượng,Thành tiền,Trạng thái",  # row 7 (repeated header)
        "DH02,06/01/2026,Trà đào,1,35000,Hoàn thành",  # row 8
        "DH03,07/01/2026,Trà sữa,1,40000,Hoàn thành",  # row 9
        "Tổng cộng,,,5,160000,",  # row 10 (footer total row)
    ]
    _write_csv(tmp_path / "data" / "shop_a" / "ban_hang.csv", "\n".join(lines) + "\n")

    db, meta = ingest.load_business(tmp_path, "shop_a", canon=True)
    try:
        # Rulebook / README must never be modified or overwritten
        assert rule_path.read_text(encoding="utf-8") == rule_text
        assert "Khong duoc tu y sua quy tac nghiep vu." in meta["readme"]

        # Main table keeps provenance and drops excluded rows cleanly
        rows_main = db.execute(
            'SELECT "Mã đơn", "__source_file", "__source_sheet", "__source_row" '
            'FROM ban_hang ORDER BY "__source_row"'
        ).fetchall()
        assert rows_main == [
            ("DH01", "ban_hang.csv", "", 4),
            ("DH01", "ban_hang.csv", "", 5),
            ("DH02", "ban_hang.csv", "", 8),
            ("DH03", "ban_hang.csv", "", 9),
        ]

        # Excluded rows preserved non-destructively in ban_hang__excluded
        excl = db.execute(
            'SELECT "__source_row", "__excluded_reason" FROM ban_hang__excluded ORDER BY "__source_row"'
        ).fetchall()
        assert (6, "duplicate_export_row") in excl
        assert (7, "repeated_header") in excl
        assert any(r[0] == 10 for r in excl)

        # __excluded table is NOT in meta["tables"]
        assert all(not t["name"].endswith("__excluded") for t in meta["tables"])

        # profile().all_rows present for small lookup table, absent/none for huge table
        nv_meta = next(t for t in meta["tables"] if t["name"] == "nhan_vien")
        assert nv_meta["all_rows"][0] == ["Ma NV", "Ten NV", "Ty le hoa hong"]
        assert len(nv_meta["all_rows"]) == 4
        assert "all 3 rows" in ingest.schema_text(meta)

        # sandbox_db applies max_temp_directory_size = '4GB' and disables external access
        ingest.sandbox_db(db, "shop_a", meta=meta)
        assert db.execute("SELECT current_setting('enable_external_access')").fetchone()[0] is False
        max_temp = str(db.execute("SELECT current_setting('max_temp_directory_size')").fetchone()[0])
        assert "3.7 GiB" in max_temp or "4" in max_temp
    finally:
        ingest.cleanup_db(db, meta)


# ---------------------------------------------------------------------------
# 2. DuckDB 2.0-safe canon_staff & detect_order_level_columns
# ---------------------------------------------------------------------------


def test_canon_staff_duckdb2_safe_no_update_segments():
    db = duckdb.connect(":memory:")
    db.execute(
        "CREATE TABLE orders AS SELECT * FROM (VALUES "
        "(1, 'Đạt', 100.0), "
        "(2, 'a Đạt', 200.0), "
        "(3, 'A.Đạt', 150.0), "
        "(4, 'Anh Đạt', 120.0), "
        "(5, 'a Sơn', 90.0), "
        "(6, NULL, 50.0)"
        ") AS t(id, nhan_vien, amount)"
    )
    changed = ingest.canon_staff(db, ["orders"])
    assert changed == 3
    vals = [r[0] for r in db.execute("SELECT nhan_vien FROM orders ORDER BY id").fetchall()]
    # 'a Sơn' has no bare 'Sơn' in the column so it stays intact
    assert vals == ["Đạt", "Đạt", "Đạt", "Đạt", "a Sơn", None]
    # Zero UpdateSegments (proves CREATE OR REPLACE TABLE rebuild was used, never UPDATE)
    assert db.execute("SELECT * FROM pragma_storage_info('orders') WHERE has_updates").fetchall() == []
    db.close()


def test_detect_order_level_columns_dirty_and_clean_installments():
    db = duckdb.connect(":memory:")
    # Dirty multi-line order table: ship_fee repeats per order_id while line_amount varies
    db.execute(
        "CREATE TABLE sales_ol AS "
        "SELECT 'O' || (i // 2)::VARCHAR AS order_id, "
        "CASE WHEN i % 2 = 0 THEN 100000.0 ELSE 250000.0 END AS line_amount, "
        "((i // 2) % 5 + 1) * 15000.0 AS ship_fee "
        "FROM range(0, 60) t(i)"
    )
    assert ingest.detect_order_level_columns(db, "sales_ol") == ["ship_fee"]

    # Clean equal-installment table: all payments of a contract are identical, no varying column -> []
    db.execute(
        "CREATE TABLE installments AS "
        "SELECT 'HD' || (i // 3)::VARCHAR AS order_id, "
        "((i // 3) % 4 + 1) * 500000.0 AS paid_amount "
        "FROM range(0, 75) t(i)"
    )
    assert ingest.detect_order_level_columns(db, "installments") == []
    db.close()


# ---------------------------------------------------------------------------
# 3. scan_raw_traps: dirty trap coverage & clean anti-false-positive check
# ---------------------------------------------------------------------------


def test_scan_raw_traps_dirty_workbook_detects_all_trap_codes(tmp_path):
    # Build synthetic shop data exercising every raw trap category
    header = "Mã đơn,Ngày,Tên hàng,ĐVT,Số lượng,Thành tiền,Phí ship,Trạng thái"
    rows = [header]
    for i in range(1, 31):
        oid = f"DH{i:03d}"
        ship = (i % 4 + 1) * 15000
        dt = f"{(i % 20) + 1:02d}/01/2026"
        if i <= 25:
            # First line with order fields + second continuation line with blank Mã đơn/Ngày/Phí ship
            qty1 = 1 if i % 2 else 1
            unit1 = "lon" if i % 3 else "thùng"
            amt1 = 20000 if unit1 == "lon" else 480000
            rows.append(f"{oid},{dt},Bia Lager,{unit1},{qty1},{amt1},{ship},Hoàn thành")
            rows.append(f",,Nước ngọt,lon,2,20000,,")
        else:
            # Ambiguous status & negative amount + voucher + inline add-on + combo
            rows.append(f"{oid},{dt},Cà phê sữa + Trân châu (7.000đ),ly,1,39000,{ship},Đang giao")
            rows.append(f"{oid},{dt},Voucher giảm giá,lần,1,-10000,{ship},Đang giao")

    # Add 3 combo rows where every component also appears standalone ('Cà phê đen', 'Bánh mì')
    rows.append("DH091,21/01/2026,Cà phê đen,ly,1,20000,15000,Hoàn thành")
    rows.append("DH092,22/01/2026,Bánh mì,ổ,1,25000,15000,Hoàn thành")
    for k in range(3, 6):
        rows.append(f"DH09{k},2{k}/01/2026,Cà phê đen + Bánh mì,phần,1,42000,15000,Hoàn thành")

    # Repeated line (duplicate export) and explicit footer total row
    rows.append("DH091,21/01/2026,Cà phê đen,ly,1,20000,15000,Hoàn thành")
    rows.append("Tổng cộng,,,,40,500000,,")

    # Also add another item with mixed unit price spread (>=2 items needed to trigger MIXED_UNIT_PRICE_SPREAD cleanly)
    for j in range(1, 13):
        u2 = "gói" if j % 2 else "hộp"
        a2 = 5000 if u2 == "gói" else 120000
        rows.append(f"DH1{j:02d},10/01/2026,Mì ăn liền,{u2},1,{a2},20000,Hoàn thành")

    _write_csv(tmp_path / "data" / "dirty_shop" / "orders.csv", "\n".join(rows) + "\n")

    db, meta = ingest.load_business(tmp_path, "dirty_shop", canon=False)
    try:
        warnings = traps.scan_raw_traps(db, meta)
        codes = {w.code for w in warnings}
        assert {
            "EXCLUDED_SUMMARY_ROWS",
            "DUPLICATE_EXPORT_ROWS",
            "ORDER_LEVEL_REPEAT",
            "NON_ITEM_ADJUST_LINES",
            "MIXED_UNIT_PRICE_SPREAD",
            "INLINE_ADDON_OR_COMBO",
            "CONTINUATION_BLANK_FILL",
            "STATUS_FINGERPRINTS",
        }.issubset(codes)

        # Status fingerprints should classify labels behaviorally without overwriting source data
        st_warn = next(w for w in warnings if w.code == "STATUS_FINGERPRINTS")
        by_label = {fp["label"]: fp for fp in st_warn.sample_rows}
        assert by_label["Đang giao"]["classification"] == "ambiguous"
        assert by_label["Hoàn thành"]["classification"] == "completed"
    finally:
        ingest.cleanup_db(db, meta)


def test_scan_raw_traps_clean_shop_no_false_positives(tmp_path):
    rows = ["Mã đơn,Ngày,Tên hàng,ĐVT,Số lượng,Thành tiền,Trạng thái"]
    for i in range(1, 36):
        oid = f"CLEAN{i:03d}"
        dt = f"{(i % 25) + 1:02d}/03/2026"
        status = "Hoàn thành" if i <= 30 else ("Hủy" if i <= 33 else "Khách trả hàng")
        # Plain ingredient pair "Paracetamol + Cafein" where neither ingredient is sold alone -> NOT a combo trap
        item = "Paracetamol + Cafein" if i % 2 else "Vitamin C 500mg"
        qty = (i % 3) + 1
        unit_price = 45000 if item.startswith("Para") else 30000
        rows.append(f"{oid},{dt},{item},hộp,{qty},{qty * unit_price},{status}")
    _write_csv(tmp_path / "data" / "clean_shop" / "sales.csv", "\n".join(rows) + "\n")

    db, meta = ingest.load_business(tmp_path, "clean_shop", canon=True)
    try:
        warnings = traps.scan_raw_traps(db, meta)
        assert warnings == []
    finally:
        ingest.cleanup_db(db, meta)


# ---------------------------------------------------------------------------
# 4. scan_view_traps: dirty and clean views
# ---------------------------------------------------------------------------


def test_scan_view_traps_dirty_and_clean():
    db = duckdb.connect(":memory:")
    db.execute(
        "CREATE TABLE raw_orders AS "
        "SELECT 'O' || i::VARCHAR AS id, "
        "DATE '2026-06-01' + ((i % 20)::INT) AS ngay, "
        "'09:15:00' AS gio, "
        "CASE WHEN i % 2 = 0 THEN 'Bia' ELSE 'Nước' END AS sp, "
        "1.0 AS qty, 'lon' AS unit, "
        "CASE WHEN i <= 3 THEN -10000.0 WHEN i % 10 = 0 AND i <= 40 THEN 120000.0 ELSE 15000.0 END AS amt, "
        "CASE WHEN i <= 8 THEN 'Khách lẻ' ELSE 'Anh ' || i::VARCHAR END AS khach, "
        "CASE WHEN i % 2 = 0 THEN 'Đạt' ELSE 'Lan' END AS nhan_vien, "
        "CASE WHEN i = 45 THEN 'Đã hủy' ELSE 'Hoàn thành' END AS trang_thai "
        "FROM range(1, 51) t(i)"
    )
    # Include 2 future lines beyond as_of_date '2026-06-25'
    db.execute(
        "INSERT INTO raw_orders VALUES "
        "('O99', DATE '2026-07-05', '10:00:00', 'Bia', 1.0, 'lon', 15000.0, 'Khách B', 'Đạt', 'Hoàn thành')"
    )
    meta = {"tables": [ingest.profile(db, "raw_orders", "raw_orders.csv")]}

    dirty_sql = (
        "SELECT id AS order_id, ngay AS order_date, CAST(ngay AS TIMESTAMP) AS order_ts, "
        "NULL::VARCHAR AS product_code, 'Đồ uống'::VARCHAR AS product_group, sp AS product_name, "
        "qty, unit, amt AS amount, NULL::VARCHAR AS customer_id, "
        "CASE WHEN lower(trim(khach)) IN ('khách lẻ', 'kl') THEN NULL ELSE khach END AS customer_name, "
        "NULL::VARCHAR AS staff, NULL::VARCHAR AS channel, NULL::VARCHAR AS payment, "
        "false AS is_cancelled, false AS is_returned, 'item' AS line_kind "
        "FROM raw_orders"
    )
    views.build(db, dirty_sql, prefix="v_")
    # Simulate a cached/leaky view where walk-in label 'Khách lẻ' was left non-NULL on v_orders
    db.execute(
        "CREATE OR REPLACE TABLE v_orders AS "
        "SELECT * REPLACE (CASE WHEN order_id IN ('O1','O2','O3','O4','O5','O6','O7','O8') THEN 'Khách lẻ' ELSE customer_name END AS customer_name) "
        "FROM v_orders"
    )
    dirty_warnings = traps.scan_view_traps(db, meta, view_sql=dirty_sql, as_of_date="2026-06-25")
    dirty_codes = {w.code for w in dirty_warnings}
    assert {
        "VIEW_MISSING_ORDER_TIME",
        "VIEW_STATUS_MISMATCH",
        "VIEW_WALKIN_LEAK",
        "VIEW_MISSING_DIMENSION",
        "VIEW_FUTURE_DATE_ROWS",
        "VIEW_UNIT_PRICE_SPREAD",
        "VIEW_NEGATIVE_OR_ZERO_ITEMS",
    }.issubset(dirty_codes)

    # Clean view over filtered clean rows -> zero view traps
    db.execute("CREATE OR REPLACE TABLE raw_clean AS SELECT * FROM raw_orders WHERE amt > 0 AND ngay <= DATE '2026-06-25'")
    meta_clean = {"tables": [ingest.profile(db, "raw_clean", "raw_clean.csv")]}
    clean_sql = (
        "SELECT id AS order_id, ngay AS order_date, CAST(ngay AS DATE) + TRY_CAST(gio AS TIME) AS order_ts, "
        "NULL::VARCHAR AS product_code, NULL::VARCHAR AS product_group, sp AS product_name, "
        "qty, unit, CASE WHEN sp = 'Bia' THEN 20000.0 ELSE 15000.0 END AS amount, "
        "NULL::VARCHAR AS customer_id, "
        "CASE WHEN lower(trim(khach)) IN ('khách lẻ', 'kl') THEN NULL ELSE khach END AS customer_name, "
        "nhan_vien AS staff, NULL::VARCHAR AS channel, NULL::VARCHAR AS payment, "
        "(trang_thai = 'Đã hủy') AS is_cancelled, false AS is_returned, 'item' AS line_kind "
        "FROM raw_clean"
    )
    views.build(db, clean_sql, prefix="v_")
    clean_warnings = traps.scan_view_traps(db, meta_clean, view_sql=clean_sql, as_of_date="2026-06-25")
    assert clean_warnings == []
    db.close()


# ---------------------------------------------------------------------------
# 5. views.py upgrades: cost/qty_recorded/unit_recorded, cost_test,
#    qty_by_price, add_order_level, add_catalog
# ---------------------------------------------------------------------------


def test_views_cost_qty_recorded_order_level_and_catalog():
    db = duckdb.connect(":memory:")
    # Raw line table with order-level ship_fee, recorded pack units, unit cost, and inline topping row
    db.execute(
        "CREATE TABLE raw_sales AS "
        "SELECT 'O' || ((i + 1) // 2)::VARCHAR AS ma_don, "
        "DATE '2026-04-01' + (((i + 1) // 2) % 10)::INT AS ngay, "
        "CASE WHEN i IN (1, 3) THEN 'Trà sữa + Trân châu (5.000đ)' WHEN i % 2 = 0 THEN 'Bia A' ELSE 'Nước B' END AS ten_hang, "
        "CASE WHEN i IN (1, 3) THEN 1.0 WHEN i % 2 = 0 THEN 1.0 ELSE 2.0 END AS sl_ban, "
        "CASE WHEN i IN (1, 3) THEN 'ly' WHEN i % 6 = 0 THEN 'thùng' ELSE 'lon' END AS dvt_ban, "
        "CASE WHEN i IN (1, 3) THEN 35000.0 WHEN i % 6 = 0 THEN 240000.0 WHEN i % 2 = 0 THEN 10000.0 ELSE 30000.0 END AS thanh_tien, "
        "CASE WHEN i IN (1, 3) THEN 12000.0 WHEN i % 6 = 0 THEN 180000.0 WHEN i % 2 = 0 THEN 7000.0 ELSE 18000.0 END AS gia_von, "
        "((i + 1) // 2) * 5000.0 AS phi_giao_hang "
        "FROM range(1, 51) t(i)"
    )
    # Catalog table with non-redundant attributes ('thuong_hieu') and redundant column matching product_group
    db.execute(
        "CREATE TABLE danh_muc AS SELECT * FROM (VALUES "
        "('Trà sữa', 'Đồ uống', 'House'), "
        "('Trà đào', 'Đồ uống', 'House'), "
        "('Topping Trân châu', 'Đồ uống', 'House'), "
        "('Bia A', 'Đồ uống có cồn', 'BrewCo'), "
        "('Bia B', 'Đồ uống có cồn', 'BrewCo'), "
        "('Nước B', 'Giải khát', 'FreshCo')"
        ") AS c(ten_sp, nhom_hang, thuong_hieu)"
    )

    # First check cost_test rejects inflated cost (> 2 * amount)
    bad_cost_sql = (
        "SELECT ma_don AS order_id, ngay AS order_date, NULL::TIMESTAMP AS order_ts, "
        "NULL::VARCHAR AS product_code, NULL::VARCHAR AS product_group, ten_hang AS product_name, "
        "sl_ban AS qty, dvt_ban AS unit, thanh_tien AS amount, gia_von * 24 AS cost, "
        "sl_ban AS qty_recorded, dvt_ban AS unit_recorded, "
        "NULL::VARCHAR AS customer_id, NULL::VARCHAR AS customer_name, NULL::VARCHAR AS staff, "
        "NULL::VARCHAR AS channel, NULL::VARCHAR AS payment, false AS is_cancelled, "
        "false AS is_returned, 'item' AS line_kind FROM raw_sales"
    )
    views.build(db, bad_cost_sql, prefix="v_")
    with pytest.raises(ValueError, match="cost:"):
        views.cost_test(db, "v_", bad_cost_sql)

    # Valid mapping outputting cost + qty_recorded + unit_recorded (with qty un-converted initially)
    valid_sql = (
        "SELECT s.ma_don AS order_id, s.ngay AS order_date, NULL::TIMESTAMP AS order_ts, "
        "NULL::VARCHAR AS product_code, c.nhom_hang AS product_group, s.ten_hang AS product_name, "
        "s.sl_ban AS qty, s.dvt_ban AS unit, s.thanh_tien AS amount, s.gia_von AS cost, "
        "s.sl_ban AS qty_recorded, s.dvt_ban AS unit_recorded, "
        "NULL::VARCHAR AS customer_id, NULL::VARCHAR AS customer_name, NULL::VARCHAR AS staff, "
        "NULL::VARCHAR AS channel, NULL::VARCHAR AS payment, false AS is_cancelled, "
        "false AS is_returned, 'item' AS line_kind "
        "FROM raw_sales s LEFT JOIN danh_muc c ON c.ten_sp = trim(split_part(s.ten_hang, ' + ', 1))"
    )
    fixed_sql = views.qty_by_price(valid_sql)
    assert "qty_recorded" in fixed_sql
    views.build(db, fixed_sql, prefix="v_")
    views.cost_test(db, "v_", fixed_sql)

    # 'thùng' lines for Bia A (240k vs 10k lon) should now convert to qty=24 and base unit='lon'
    bia_units = db.execute(
        "SELECT unit, round(sum(qty)) FROM v_sales WHERE product_name = 'Bia A' GROUP BY 1"
    ).fetchall()
    assert bia_units == [("lon", 209.0)]

    # Toppings still split cleanly while cost/qty_recorded/unit_recorded columns exist
    top_cnt = db.execute("SELECT count(*), sum(amount) FROM v_sales WHERE product_name = 'Topping Trân châu'").fetchone()
    assert top_cnt == (2, 10000.0)

    # add_order_level attaches phi_giao_hang once per order to v_orders / v_orders_all
    ol_res = views.add_order_level(db, valid_sql, prefix="v_")
    assert ol_res == ("raw_sales", ["phi_giao_hang"])
    assert "phi_giao_hang" in {r[0] for r in db.execute("DESCRIBE v_orders").fetchall()}

    # add_catalog attaches thuong_hieu (not redundant nhom_hang) to v_sales / v_sales_all
    cat_res = views.add_catalog(db, prefix="v_")
    assert cat_res == ("danh_muc", ["thuong_hieu"])
    assert "thuong_hieu" in {r[0] for r in db.execute("DESCRIBE v_sales").fetchall()}

    desc = views.describe(db, fixed_sql, 2, 2, order_cols=ol_res, catalog_cols=cat_res)
    assert "v_sales.cost" in desc
    assert "phi_giao_hang" in desc
    assert "thuong_hieu" in desc
    assert db.execute("SELECT * FROM pragma_storage_info('v_orders') WHERE has_updates").fetchall() == []
    assert db.execute("SELECT * FROM pragma_storage_info('v_sales') WHERE has_updates").fetchall() == []
    db.close()


def test_excluded_summary_sample_rows_prioritize_non_empty_columns(tmp_path):
    shop_dir = tmp_path / "data" / "footer_shop"
    lines = [
        "STT,Mã đơn,Ngày,Tên hàng,Số lượng,Thành tiền",
        "1,DH01,05/01/2026,Cà phê đen,2,50000",
        "2,DH02,06/01/2026,Trà đào,1,35000",
        "3,DH03,07/01/2026,Bánh mì,2,75000",
        ",,,Tổng cộng,5,160000",
    ]
    _write_csv(shop_dir / "orders.csv", "\n".join(lines) + "\n")

    db, meta = ingest.load_business(tmp_path, "footer_shop", canon=False)
    try:
        found = traps.scan_raw_traps(db, meta)
        excl_warn = next(w for w in found if w.code == "EXCLUDED_SUMMARY_ROWS")
        assert excl_warn.sample_rows
        sample = excl_warn.sample_rows[0]
        assert sample["Tên hàng"] == "Tổng cộng"
        assert str(sample["Thành tiền"]).startswith("160000")
        assert "STT" not in sample
        assert "Mã đơn" not in sample
        assert "Ngày" not in sample
    finally:
        ingest.cleanup_db(db, meta)


def test_select_prod_cols_excludes_customer_and_keeps_real_product_cols():
    cols = [
        ("Khách hàng (tên)", "VARCHAR"),
        ("Tên cửa hàng", "VARCHAR"),
        ("Ngân hàng", "VARCHAR"),
        ("Kênh bán", "VARCHAR"),
        ("Địa chỉ", "VARCHAR"),
        ("Hãng SX", "VARCHAR"),
        ("hang_hoa", "VARCHAR"),
        ("mat_hang", "VARCHAR"),
        ("ten_hang", "VARCHAR"),
        ("hang_ban", "VARCHAR"),
        ("ten_mon", "VARCHAR"),
        ("ten_thuoc", "VARCHAR"),
    ]
    selected = traps._select_prod_cols(cols)
    assert selected == ["hang_hoa", "mat_hang", "ten_hang", "hang_ban", "ten_mon", "ten_thuoc"]


def test_mixed_unit_price_spread_ignores_customer_column(tmp_path):
    """Reproduces banggia: 'Khách hàng (tên)' before 'Hàng bán' must never flag 'khách lẻ'."""
    shop_dir = tmp_path / "data" / "banggia_like"
    rows = ["Khách hàng (tên),Mã đơn,Ngày,Hàng bán,SL bán,Amount"]
    # Customer 'khách lẻ' buys cheap and expensive distinct items -> wide spread ONLY on customer col
    for i in range(15):
        rows.append(f"khách lẻ,DH{i:03d},05/01/2026,Bút bi,1,5000")
        rows.append(f"khách lẻ,DH{i+100:03d},06/01/2026,Tivi,1,5000000")
    # Real mixed-unit items on 'Hàng bán' (20x spread: bao vs kg)
    for i in range(8):
        rows.append(f"Anh A,DM{i:03d},07/01/2026,Xi măng Hà Tiên,1,90000")
        rows.append(f"Anh B,DM{i+100:03d},08/01/2026,Xi măng Hà Tiên,1,4500")
        rows.append(f"Anh C,DN{i:03d},07/01/2026,Cát xây tô,1,200000")
        rows.append(f"Anh D,DN{i+100:03d},08/01/2026,Cát xây tô,1,45000")
    _write_csv(shop_dir / "sales.csv", "\n".join(rows) + "\n")

    db, meta = ingest.load_business(tmp_path, "banggia_like", canon=False)
    try:
        found = traps.scan_raw_traps(db, meta)
        spread = [w for w in found if w.code == "MIXED_UNIT_PRICE_SPREAD"]
        assert len(spread) == 1
        flagged = {r["product"] for r in spread[0].sample_rows}
        assert "khách lẻ" not in flagged
        assert "Xi măng Hà Tiên" in flagged
    finally:
        ingest.cleanup_db(db, meta)

    # Table with ONLY customer column and no product column -> 0 false-positives
    only_cust_dir = tmp_path / "data" / "cust_only"
    cust_rows = ["Khách hàng (tên),Mã đơn,Ngày,SL bán,Amount"]
    for i in range(15):
        cust_rows.append(f"khách lẻ,DH{i:03d},05/01/2026,1,5000")
        cust_rows.append(f"khách lẻ,DH{i+100:03d},06/01/2026,1,5000000")
    _write_csv(only_cust_dir / "sales.csv", "\n".join(cust_rows) + "\n")

    db2, meta2 = ingest.load_business(tmp_path, "cust_only", canon=False)
    try:
        found2 = traps.scan_raw_traps(db2, meta2)
        assert not [w for w in found2 if w.code == "MIXED_UNIT_PRICE_SPREAD"]
    finally:
        ingest.cleanup_db(db2, meta2)
