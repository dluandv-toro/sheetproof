"""Tests for SQLite control-plane store (`src/store.py`) and WorkspaceManager integration."""
from __future__ import annotations

import json
import sqlite3
import textwrap

from src.store import ControlPlaneStore
from src.workspace import WorkspaceManager

SAMPLE_CSV = textwrap.dedent(
    """\
    Mã đơn,Ngày,Tên hàng,Số lượng,Thành tiền,Trạng thái
    DH01,05/01/2026,Cà phê đen,2,50000,Hoàn thành
    DH02,06/01/2026,Trà sữa,1,40000,Hủy
    """
).encode("utf-8")


def _create_legacy_disk_workspace(root, ws_id: str) -> None:
    src_dir = root / f"in_{ws_id}"
    src_dir.mkdir(parents=True, exist_ok=True)
    (src_dir / "orders.csv").write_bytes(SAMPLE_CSV)
    # Use a temp manager just to build the DuckDB + meta.json + traps.json, then delete app.db
    mgr = WorkspaceManager(root / "workspaces")
    with mgr.create(ws_id, [src_dir], rulebook_text="# Legacy Rulebook\n", build_views=False):
        pass
    app_db = root / "workspaces" / "app.db"
    for suffix in ("", "-wal", "-shm"):
        p = root / "workspaces" / f"app.db{suffix}"
        if p.exists():
            p.unlink()
    ws_dir = root / "workspaces" / ws_id
    legacy_turns = [
        {
            "id": "q_old_1",
            "created_at": "2026-12-01T10:00:00+00:00",
            "question": "Tổng doanh thu?",
            "resolved_question": None,
            "mode": "fast",
            "as_of_date": "2026-01-31",
            "response": {"question_id": "q_old_1", "question": "Tổng doanh thu?", "status": "answered", "answer": 50000},
        },
        {
            "id": "q_old_2",
            "created_at": "2026-12-01T10:01:00+00:00",
            "question": "Còn đơn hủy?",
            "resolved_question": "Tổng doanh thu đơn hủy?",
            "mode": "fast",
            "as_of_date": "2026-01-31",
            "response": {"question_id": "q_old_2", "question": "Còn đơn hủy?", "status": "answered", "answer": 40000},
        },
    ]
    (ws_dir / "history.jsonl").write_text(
        "\n".join(json.dumps(t, ensure_ascii=False) for t in legacy_turns) + "\n",
        encoding="utf-8",
    )


def test_store_wal_mode_and_foreign_keys_cascade(tmp_path):
    store = ControlPlaneStore(tmp_path / "app.db")
    store.upsert_workspace("ws_a", display_name="Shop A", table_count=1, row_count=20)
    store.upsert_workspace("ws_b", display_name="Shop B", table_count=1, row_count=10)

    c_a = store.create_conversation("ws_a", title="Thread A")
    c_b = store.create_conversation("ws_b", title="Thread B")
    store.append_turn(
        "ws_a",
        {"question": "Q1", "response": {"question_id": "q1", "status": "answered", "answer": 1}},
        conversation_id=c_a["id"],
    )
    store.append_turn(
        "ws_b",
        {"question": "Q2", "response": {"question_id": "q2", "status": "answered", "answer": 2}},
        conversation_id=c_b["id"],
    )

    conn = sqlite3.connect(str(tmp_path / "app.db"))
    try:
        mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        assert str(mode).lower() == "wal"
    finally:
        conn.close()

    # Delete ws_a cascades its conversations & messages without affecting ws_b
    assert store.delete_workspace("ws_a") is True
    assert store.get_conversation(c_a["id"]) is None
    assert store.list_messages(c_a["id"]) == []
    assert len(store.list_messages(c_b["id"])) == 2


def test_legacy_import_is_idempotent_and_clear_does_not_reimport(tmp_path):
    _create_legacy_disk_workspace(tmp_path, "legacy_shop")
    ws_root = tmp_path / "workspaces"
    ws_dir = ws_root / "legacy_shop"
    db_before = (ws_dir / "shop.duckdb").read_bytes()
    rb_before = (ws_dir / "rulebook.md").read_bytes()

    mgr = WorkspaceManager(ws_root)
    assert mgr.list_workspaces() == ["legacy_shop"]
    assert (ws_root / "app.db").is_file()

    # Verify imported turns and workspace summary
    summary = mgr.get_workspace_summary("legacy_shop")
    assert summary["row_count"] == 2
    assert summary["has_rulebook"] is True
    turns1 = mgr.read_history("legacy_shop")
    assert [t["id"] for t in turns1] == ["q_old_1", "q_old_2"]

    # Calling sync / list repeatedly MUST NOT duplicate messages
    assert mgr.store.import_legacy_workspace("legacy_shop", ws_dir) is False
    assert mgr.list_workspaces() == ["legacy_shop"]
    assert len(mgr.read_history("legacy_shop")) == 2

    # Clearing history MUST NOT resurrect legacy history.jsonl on subsequent reopen/sync
    mgr.clear_history("legacy_shop")
    assert mgr.read_history("legacy_shop") == []
    assert mgr.store.import_legacy_workspace("legacy_shop", ws_dir) is False
    assert mgr.read_history("legacy_shop") == []

    # DuckDB data file and verbatim rulebook remain byte-for-byte untouched
    assert (ws_dir / "shop.duckdb").read_bytes() == db_before
    assert (ws_dir / "rulebook.md").read_bytes() == rb_before


def test_multithread_conversations_rename_and_delete_sync(tmp_path):
    src_dir = tmp_path / "in_mt"
    src_dir.mkdir(parents=True)
    (src_dir / "orders.csv").write_bytes(SAMPLE_CSV)
    mgr = WorkspaceManager(tmp_path / "workspaces")
    with mgr.create("mt_shop", [src_dir], build_views=False):
        pass

    c1 = mgr.create_conversation("mt_shop")
    c2 = mgr.create_conversation("mt_shop", title="Audit thread")
    mgr.append_history(
        "mt_shop",
        {"question": "Thread 1 question", "response": {"question_id": "t1", "status": "answered", "answer": 50000}},
        conversation_id=c1["id"],
    )
    mgr.append_history(
        "mt_shop",
        {"question": "Thread 2 question", "response": {"question_id": "t2", "status": "answered", "answer": 40000}},
        conversation_id=c2["id"],
    )

    # Auto-title populated on c1 from first question
    assert mgr.get_conversation(c1["id"])["title"] == "Thread 1 question"
    assert len(mgr.read_history("mt_shop", conversation_id=c1["id"])) == 1
    assert len(mgr.read_history("mt_shop", conversation_id=c2["id"])) == 1
    assert mgr.read_history("mt_shop") == []  # default conversation unaffected

    # Rename updates both meta.json and app.db summary
    mgr.rename("mt_shop", "Cửa hàng MT")
    assert mgr.get_workspace_summary("mt_shop")["display_name"] == "Cửa hàng MT"

    # Delete conversation removes only that thread
    assert mgr.delete_conversation(c1["id"]) is True
    assert mgr.get_conversation(c1["id"]) is None
    assert mgr.get_conversation(c2["id"]) is not None

    # Delete workspace cascades remaining conversations
    assert mgr.delete("mt_shop") is True
    assert mgr.store.get_workspace("mt_shop") is None
    assert mgr.store.get_conversation(c2["id"]) is None
