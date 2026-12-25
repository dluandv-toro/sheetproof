"""Unit tests for Stage 3: persistent WorkspaceManager and read-only DuckDB sandbox."""
from __future__ import annotations

import json
import textwrap

import pytest
from src import llm, workspace


def _write_csv(path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(textwrap.dedent(text).lstrip("\n"), encoding="utf-8")


def _make_sample_shop(root) -> tuple:
    shop_dir = root / "sample_shop"
    (shop_dir / "README.md").parent.mkdir(parents=True, exist_ok=True)
    (shop_dir / "README.md").write_text("# Shop Demo\nSo ban hang demo.\n", encoding="utf-8")

    lines = [
        "BÁO CÁO BÁN HÀNG,,,,,",  # row 1 (title)
        "Mã đơn,Ngày,Tên hàng,Số lượng,Thành tiền,Trạng thái",  # row 2 (header)
        "DH01,05/01/2026,Set trà sữa,1,45000,Hoàn thành",  # row 3
        "DH02,06/01/2026,Update ghi chú,1,30000,Hoàn thành",  # row 4
        "DH03,07/01/2026,Cà phê đen,2,50000,Hoàn thành",  # row 5
        "DH04,08/01/2026,Trà đào,1,35000,Hủy",  # row 6
        "Tổng cộng,,,5,160000,",  # row 7 (footer total)
    ]
    _write_csv(shop_dir / "orders.csv", "\n".join(lines) + "\n")

    cal_path = root / "calendar.csv"
    _write_csv(
        cal_path,
        """
        date,is_holiday
        2026-01-05,false
        2026-01-06,false
        """,
    )
    return shop_dir, cal_path


class _MockSemanticEngine:
    """Deterministic mock engine returning valid view SQL and 2-block debt SQL."""

    supports_thinking = False
    SamplingParams = llm.ChatParams

    def __init__(self, view_sql: str, debt_block1: str, debt_block2: str) -> None:
        self._view_sql = view_sql
        self._debt_reply = f"```sql\n{debt_block1}\n```\n\n```sql\n{debt_block2}\n```"

    def params(self, **kw):
        return llm.ChatParams(**kw)

    def chat(self, chats, params, *, thinking=False, lora=False, prefill=False):
        n = getattr(params, "n", 1) if params is not None else 1
        out = []
        for ch in chats:
            sys_prompt = ch[0]["content"] if ch else ""
            if "two canonical debt tables" in sys_prompt:
                reply = self._debt_reply
            else:
                reply = f"```sql\n{self._view_sql}\n```"
            choices = [llm.ChatChoice(text=reply, content=reply) for _ in range(n)]
            out.append(llm.ChatOutput(outputs=choices))
        return out


# ---------------------------------------------------------------------------
# 1. Persistence, verbatim rulebook & fast reopen
# ---------------------------------------------------------------------------


def test_workspace_create_persist_close_and_reopen_readonly(tmp_path):
    shop_dir, cal_path = _make_sample_shop(tmp_path / "inputs")
    ws_root = tmp_path / "workspaces"
    mgr = workspace.WorkspaceManager(ws_root)

    rulebook_text = "# Rulebook Cua Toi\n- Chỉ tính đơn hoàn thành.\n- Giữ nguyên nguyên văn 100%.\n"
    ws = mgr.create(
        "demo_shop",
        [shop_dir],
        rulebook_text=rulebook_text,
        calendar_path=cal_path,
        build_views=False,
    )
    try:
        ws_dir = mgr.workspace_dir("demo_shop")
        assert (ws_dir / "shop.duckdb").is_file()
        assert (ws_dir / "meta.json").is_file()
        assert (ws_dir / "traps.json").is_file()
        assert (ws_dir / "rulebook.md").is_file()
        # Rulebook stored verbatim without modification
        assert (ws_dir / "rulebook.md").read_text(encoding="utf-8") == rulebook_text
        assert ws.rulebook == rulebook_text
        assert any(t.code == "EXCLUDED_SUMMARY_ROWS" for t in ws.traps)

        # Provenance & __excluded table persisted in DuckDB
        src_rows = ws.execute_readonly(
            'SELECT "Mã đơn", "__source_file", "__source_row" FROM orders ORDER BY "__source_row"'
        )
        assert src_rows[1] == [
            ("DH01", "orders.csv", 3),
            ("DH02", "orders.csv", 4),
            ("DH03", "orders.csv", 5),
            ("DH04", "orders.csv", 6),
        ]
        excl = ws.execute_readonly('SELECT "__source_row", "__excluded_reason" FROM orders__excluded')
        assert excl[1][0][0] == 7
        assert ws.execute_readonly("SELECT count(*) FROM calendar")[1][0][0] == 2
    finally:
        ws.close()

    # Overwrite guard
    with pytest.raises(FileExistsError):
        mgr.create("demo_shop", [shop_dir], build_views=False, overwrite=False)

    # Reopen read-only and verify speed & metadata
    with mgr.open("demo_shop") as ws2:
        assert ws2.opened_ms < 500
        assert mgr.exists("demo_shop") is True
        assert mgr.list_workspaces() == ["demo_shop"]
        assert ws2.execute_readonly("SELECT count(*) FROM orders")[1][0][0] == 4
        assert json.loads((ws2.workspace_dir / "meta.json").read_text(encoding="utf-8"))["has_rulebook"] is True

    # Overwrite=True replaces cleanly, delete removes directory
    with mgr.create("demo_shop", [shop_dir], build_views=False, overwrite=True) as ws3:
        assert ws3.rulebook == ""
    assert mgr.delete("demo_shop") is True
    assert mgr.exists("demo_shop") is False
    assert mgr.delete("demo_shop") is False


# ---------------------------------------------------------------------------
# 2. Read-only sandbox enforcement (Guard 2)
# ---------------------------------------------------------------------------


def test_workspace_readonly_sandbox_blocks_dangerous_sql(tmp_path):
    shop_dir, _ = _make_sample_shop(tmp_path / "inputs")
    mgr = workspace.WorkspaceManager(tmp_path / "workspaces")

    with mgr.create("sec_shop", [shop_dir], build_views=False) as ws:
        # Engine-level sandbox settings active
        assert ws.db.execute("SELECT current_setting('enable_external_access')").fetchone()[0] is False
        max_temp = str(ws.db.execute("SELECT current_setting('max_temp_directory_size')").fetchone()[0])
        assert "3.7 GiB" in max_temp or "4" in max_temp

        # Layer A: execute_readonly blocks all dangerous statements & smuggling
        blocked_queries = [
            "ATTACH ':memory:' AS m2",
            "DETACH sec_shop",
            "COPY orders TO '/tmp/out.csv'",
            "LOAD httpfs",
            "INSTALL httpfs",
            "EXPORT DATABASE '/tmp/exp'",
            "IMPORT DATABASE '/tmp/exp'",
            "PRAGMA database_list",
            "INSERT INTO orders VALUES ('X', NULL, 'Y', 1, 1, 'Hoàn thành', 99, 'a', '')",
            "UPDATE orders SET \"Thành tiền\" = 0",
            "DELETE FROM orders",
            "DROP TABLE orders",
            "CREATE TABLE evil(a INT)",
            "SELECT * FROM read_csv('/etc/hosts')",
            "SELECT * FROM read_parquet('/tmp/x.parquet')",
            "SELECT * FROM glob('/etc/*')",
            "SELECT 1; DROP TABLE orders",
            "/* harmless comment */ PRAGMA database_list",
            "-- line comment\nCOPY orders TO '/tmp/x.csv'",
            "SET enable_external_access = true",
            "INSERT OR REPLACE INTO orders VALUES ('X', NULL, 'Y', 1, 1, 'Hoàn thành', 99, 'a', '')",
            "CREATE OR REPLACE TABLE evil AS SELECT 1",
        ]
        for q in blocked_queries:
            with pytest.raises(ValueError):
                ws.execute_readonly(q)

        # Layer B: raw DuckDB connection also blocks writes / ATTACH / COPY / LOAD / read_csv
        for q in [
            "ATTACH ':memory:' AS m2",
            "COPY orders TO '/tmp/out.csv'",
            "LOAD httpfs",
            "INSERT INTO orders VALUES ('X', NULL, 'Y', 1, 1, 'Hoàn thành', 99, 'a', '')",
            "CREATE TABLE evil(a INT)",
            "SELECT * FROM read_csv('/etc/hosts')",
        ]:
            with pytest.raises(Exception):  # noqa: B017
                ws.db.execute(q)

        # Benign SELECT containing string literals 'Set trà sữa' / 'Update ghi chú' must PASS
        cols, rows = ws.execute_readonly(
            "SELECT \"Tên hàng\" FROM orders WHERE \"Tên hàng\" IN ('Set trà sữa', 'Update ghi chú') ORDER BY 1"
        )
        assert cols == ["Tên hàng"]
        assert rows == [("Set trà sữa",), ("Update ghi chú",)]

        # Vietnamese accent-stripping with replace(...) must work directly via execute_readonly
        cols_vn, rows_vn = ws.execute_readonly(
            "SELECT replace(strip_accents(lower(\"Tên hàng\")), 'đ', 'd') AS ten "
            "FROM orders WHERE \"Mã đơn\" = 'DH04'"
        )
        assert cols_vn == ["ten"]
        assert rows_vn == [("tra dao",)]


# ---------------------------------------------------------------------------
# 3. Cached semantic layer (views + debt macros) persists across reopen
# ---------------------------------------------------------------------------


def test_workspace_semantic_layer_cache_persists_views_and_debt_macros(tmp_path):
    shop_dir = tmp_path / "inputs" / "credit_shop"
    shop_dir.mkdir(parents=True)
    _write_csv(
        shop_dir / "orders.csv",
        """
        Mã đơn,Ngày,Khách hàng,Tên hàng,Số lượng,Thành tiền,Thanh toán,Trạng thái
        DH01,05/01/2026,Anh An,Bia lon,2,50000,Ghi nợ,Hoàn thành
        DH02,06/01/2026,Chị Bình,Nước ngọt,1,20000,Tiền mặt,Hoàn thành
        """,
    )
    _write_csv(
        shop_dir / "payments.csv",
        """
        Mã đơn,Ngày trả,Số tiền trả
        DH01,10/01/2026,20000
        DH02,06/01/2026,20000
        """,
    )

    view_sql = (
        'SELECT "Mã đơn" AS order_id, CAST("Ngày" AS DATE) AS order_date, NULL::TIMESTAMP AS order_ts, '
        'NULL::VARCHAR AS product_code, NULL::VARCHAR AS product_group, "Tên hàng" AS product_name, '
        'CAST("Số lượng" AS DOUBLE) AS qty, \'cái\' AS unit, CAST("Thành tiền" AS DOUBLE) AS amount, '
        'NULL::VARCHAR AS customer_id, "Khách hàng" AS customer_name, NULL::VARCHAR AS staff, '
        'NULL::VARCHAR AS channel, "Thanh toán" AS payment, '
        'false AS is_cancelled, false AS is_returned, \'item\' AS line_kind FROM orders'
    )
    debt_b1 = (
        'SELECT "Mã đơn" AS order_id, CAST("Ngày" AS DATE) AS order_date, NULL::VARCHAR AS customer_id, '
        '"Khách hàng" AS customer_name, CAST("Thành tiền" AS DOUBLE) AS total_due, '
        'false AS is_cancelled, false AS no_debt, ("Thanh toán" = \'Ghi nợ\') AS is_credit FROM orders'
    )
    debt_b2 = (
        'SELECT "Mã đơn" AS order_id, CAST("Ngày trả" AS DATE) AS pay_date, '
        'CAST("Số tiền trả" AS DOUBLE) AS amount FROM payments'
    )

    eng = _MockSemanticEngine(view_sql, debt_b1, debt_b2)
    mgr = workspace.WorkspaceManager(tmp_path / "workspaces")

    with mgr.create("credit_ws", [shop_dir], engine=eng, build_views=True, build_debts=True, k=2) as ws:
        assert ws.meta["semantic_layer"]["has_views"] is True
        assert ws.meta["semantic_layer"]["has_debts"] is True

    # Reopen read-only WITHOUT passing any LLM engine; views & debt macros must still work
    with mgr.open("credit_ws") as ws_ro:
        rev = ws_ro.execute_readonly("SELECT SUM(amount) FROM v_sales")[1][0][0]
        assert rev == 70000.0
        debt_remaining = ws_ro.execute_readonly("SELECT SUM(debt) FROM debt_at(DATE '2026-01-31')")[1][0][0]
        assert debt_remaining == 30000.0
        repaid = ws_ro.execute_readonly(
            "SELECT SUM(amount) FROM debt_repaid(DATE '2026-01-01', DATE '2026-02-01')"
        )[1][0][0]
        assert repaid == 20000.0
        new_debt = ws_ro.execute_readonly(
            "SELECT SUM(new_debt) FROM debt_new(DATE '2026-01-01', DATE '2026-02-01')"
        )[1][0][0]
        assert new_debt == 50000.0


# ---------------------------------------------------------------------------
# 4. Path traversal & invalid workspace IDs
# ---------------------------------------------------------------------------


def test_workspace_id_path_traversal_rejected(tmp_path):
    shop_dir, _ = _make_sample_shop(tmp_path / "inputs")
    mgr = workspace.WorkspaceManager(tmp_path / "workspaces")
    for bad_id in ("", "../escape", "a/b", ".hidden", "bad..id"):
        with pytest.raises(ValueError):
            mgr.create(bad_id, [shop_dir], build_views=False)
        with pytest.raises(ValueError):
            mgr.open(bad_id)
        with pytest.raises(ValueError):
            mgr.delete(bad_id)


def test_workspace_rename_updates_meta_only(tmp_path):
    shop_dir, _ = _make_sample_shop(tmp_path / "inputs")
    mgr = workspace.WorkspaceManager(tmp_path / "workspaces")
    rulebook_text = "# Rulebook nguyên văn\n- Giữ nguyên.\n"

    with mgr.create("raw_id", [shop_dir], rulebook_text=rulebook_text, build_views=False):
        pass

    ws_dir = mgr.workspace_dir("raw_id")
    db_before = (ws_dir / "shop.duckdb").read_bytes()
    rb_before = (ws_dir / "rulebook.md").read_bytes()
    traps_before = (ws_dir / "traps.json").read_bytes()

    updated = mgr.rename("raw_id", "  Bảng giá 2026  ")
    assert updated["display_name"] == "Bảng giá 2026"
    assert updated["workspace_id"] == "raw_id"
    assert ws_dir.is_dir()
    assert (ws_dir / "shop.duckdb").read_bytes() == db_before
    assert (ws_dir / "rulebook.md").read_bytes() == rb_before
    assert (ws_dir / "traps.json").read_bytes() == traps_before

    with mgr.open("raw_id") as ws_ro:
        assert ws_ro.meta["display_name"] == "Bảng giá 2026"
        assert ws_ro.workspace_id == "raw_id"

    for bad_name in ("", "   ", "Line1\nLine2", "Tab\x00Null", "x" * 81):
        with pytest.raises(ValueError):
            mgr.rename("raw_id", bad_name)

    with pytest.raises(FileNotFoundError):
        mgr.rename("missing_ws", "Valid Name")


def test_workspace_rejects_dot_and_symlink_escape(tmp_path):
    base = tmp_path / "ws_root"
    base.mkdir()
    outside = tmp_path / "outside"
    outside.mkdir()
    sentinel = base / "keep.txt"
    sentinel.write_text("safe", encoding="utf-8")

    mgr = workspace.WorkspaceManager(base)
    csv_file = tmp_path / "orders.csv"
    csv_file.write_text("id,amount\n1,100\n", encoding="utf-8")

    for bad_id in (".", "..", "./ws", "a/b", "a\\b", ".hidden"):
        with pytest.raises(ValueError):
            mgr.workspace_dir(bad_id)
        with pytest.raises(ValueError):
            mgr.create(bad_id, csv_file, overwrite=True, build_views=False, build_debts=False)
        with pytest.raises(ValueError):
            mgr.delete(bad_id)

    assert sentinel.read_text(encoding="utf-8") == "safe"

    sym = base / "escape_link"
    sym.symlink_to(outside, target_is_directory=True)
    with pytest.raises(ValueError):
        mgr.workspace_dir("escape_link")
    with pytest.raises(ValueError):
        mgr.delete("escape_link")
    assert outside.is_dir()


def test_workspace_overwrite_failure_preserves_existing_data(tmp_path):
    base = tmp_path / "ws_root"
    mgr = workspace.WorkspaceManager(base)
    good_csv = tmp_path / "orders.csv"
    good_csv.write_text("order_id,amount\nDH01,100\nDH02,200\n", encoding="utf-8")

    with mgr.create("safe_ws", good_csv, build_views=False, build_debts=False, canon=False) as ws:
        assert ws.workspace_id == "safe_ws"

    bad_dir = tmp_path / "empty_bad"
    bad_dir.mkdir()
    with pytest.raises(ValueError):
        mgr.create("safe_ws", bad_dir, overwrite=True, build_views=False, build_debts=False, canon=False)

    # Original workspace and its DuckDB data must remain completely intact.
    with mgr.open("safe_ws") as ws_after:
        cols, rows = ws_after.execute_readonly("SELECT COUNT(*) FROM orders")
        assert cols and rows == [(2,)]
    assert not any(p.name.startswith(".staging_") or p.name.startswith(".backup_") for p in base.iterdir())
