"""Unit tests for scripts/backup_workspaces.py."""

from __future__ import annotations

import hashlib
import json
import sqlite3
import sys
from pathlib import Path

from src.workspace import WorkspaceManager

_SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"
if str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

from backup_workspaces import backup_workspaces  # noqa: E402


def test_backup_workspaces_snapshots_wal_db_and_prunes(tmp_path: Path):
    src_dir = tmp_path / "workspaces"
    mgr = WorkspaceManager(src_dir)

    csv_path = tmp_path / "orders.csv"
    csv_path.write_text("order_id,amount\n1,100\n2,200\n", encoding="utf-8")

    with mgr.create("shop_a", [csv_path], rulebook_text="Sample rule"):
        pass

    conv = mgr.create_conversation("shop_a", title="Audit")
    mgr.append_history(
        "shop_a",
        {
            "id": "q1",
            "question": "Total?",
            "mode": "fast",
            "as_of_date": "2026-01-01",
            "response": {"answer": 300, "status": "verified"},
        },
        conversation_id=conv["id"],
    )

    backups_root = tmp_path / "backups"
    out_old_1 = backups_root / "sheetproof_20260101T000000Z"
    out_old_2 = backups_root / "sheetproof_20260102T000000Z"
    out_new = backups_root / "sheetproof_20260103T000000Z"

    out_old_1.mkdir(parents=True)
    out_old_2.mkdir(parents=True)

    manifest = backup_workspaces(src_dir, out_new, keep=2)

    assert manifest["workspace_count"] == 1
    assert manifest["workspaces"] == [{"workspace_id": "shop_a", "files": manifest["workspaces"][0]["files"]}]
    assert manifest["pruned"] == ["sheetproof_20260101T000000Z"]
    assert not out_old_1.exists()
    assert out_old_2.exists()
    assert out_new.exists()

    # Manifest written and SHA-256 matches backed-up app.db
    manifest_file = json.loads((out_new / "backup_manifest.json").read_text(encoding="utf-8"))
    backed_db = out_new / "app.db"
    assert backed_db.is_file()
    digest = hashlib.sha256(backed_db.read_bytes()).hexdigest()
    assert manifest_file["app_db_sha256"] == digest

    # Backed-up workspace artifacts exist
    assert (out_new / "shop_a" / "shop.duckdb").is_file()
    assert (out_new / "shop_a" / "meta.json").is_file()
    assert (out_new / "shop_a" / "rulebook.md").is_file()

    # Backed-up SQLite WAL DB opens cleanly and contains workspace + conversation + messages
    conn = sqlite3.connect(str(backed_db))
    try:
        ws_rows = conn.execute("SELECT workspace_id FROM workspaces").fetchall()
        conv_rows = conn.execute("SELECT id, title FROM conversations").fetchall()
        msg_rows = conn.execute("SELECT role, content FROM messages ORDER BY seq").fetchall()
    finally:
        conn.close()

    assert ws_rows == [("shop_a",)]
    assert conv_rows == [(conv["id"], "Audit")]
    assert len(msg_rows) == 2
    assert msg_rows[0] == ("user", "Total?")
