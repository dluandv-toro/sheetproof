#!/usr/bin/env python3
"""Safe online backup CLI for SheetProof workspaces and SQLite WAL control-plane (`app.db`)."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

_BACKUP_PREFIX = "sheetproof_"


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _backup_sqlite(src_db: Path, dst_db: Path) -> None:
    dst_db.parent.mkdir(parents=True, exist_ok=True)
    if dst_db.exists():
        dst_db.unlink()
    src_conn = sqlite3.connect(str(src_db), timeout=30.0)
    dst_conn = sqlite3.connect(str(dst_db))
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()


def _ignore_transient(_directory: str, names: list[str]) -> set[str]:
    return {n for n in names if n.endswith(".tmp") or n.endswith(".lock")}


def _prune_old_backups(parent: Path, keep: int) -> list[str]:
    if keep < 1 or not parent.is_dir():
        return []
    candidates = sorted(
        (p for p in parent.iterdir() if p.is_dir() and p.name.startswith(_BACKUP_PREFIX)),
        key=lambda p: p.name,
        reverse=True,
    )
    removed: list[str] = []
    for stale in candidates[keep:]:
        shutil.rmtree(stale)
        removed.append(stale.name)
    return removed


def backup_workspaces(
    source_dir: Path,
    output_dir: Path,
    *,
    keep: int | None = None,
) -> dict[str, Any]:
    """Snapshot `app.db` (WAL-safe) and copy all workspace folders to `output_dir`."""
    if not source_dir.is_dir():
        raise FileNotFoundError(f"Workspaces directory not found: {source_dir}")
    if output_dir.exists():
        raise FileExistsError(f"Backup output directory already exists: {output_dir}")

    output_dir.mkdir(parents=True, exist_ok=False)

    app_db_src = source_dir / "app.db"
    app_db_sha256: str | None = None
    if app_db_src.is_file():
        app_db_dst = output_dir / "app.db"
        _backup_sqlite(app_db_src, app_db_dst)
        app_db_sha256 = _sha256_file(app_db_dst)

    backed_up_workspaces: list[dict[str, Any]] = []
    for entry in sorted(source_dir.iterdir(), key=lambda p: p.name):
        if not entry.is_dir() or entry.name.startswith("."):
            continue
        dst_ws = output_dir / entry.name
        shutil.copytree(entry, dst_ws, ignore=_ignore_transient)
        file_count = sum(1 for p in dst_ws.rglob("*") if p.is_file())
        backed_up_workspaces.append({"workspace_id": entry.name, "files": file_count})

    manifest: dict[str, Any] = {
        "created_at": datetime.now(UTC).isoformat(),
        "source_dir": str(source_dir),
        "output_dir": str(output_dir),
        "app_db_sha256": app_db_sha256,
        "workspace_count": len(backed_up_workspaces),
        "workspaces": backed_up_workspaces,
    }
    (output_dir / "backup_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    if keep is not None:
        manifest["pruned"] = _prune_old_backups(output_dir.parent, keep)

    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Back up SheetProof workspaces and SQLite WAL control-plane (app.db).",
    )
    parser.add_argument(
        "--source",
        type=Path,
        default=Path(os.environ.get("SHEETPROOF_WORKSPACES_DIR", "workspaces")),
        help="Path to SheetProof workspaces directory (default: $SHEETPROOF_WORKSPACES_DIR or workspaces).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Target backup directory (default: backups/sheetproof_<UTC_TIMESTAMP>).",
    )
    parser.add_argument(
        "--keep",
        type=int,
        default=None,
        help="Keep only the newest N sheetproof_* backup directories next to --output.",
    )
    args = parser.parse_args()

    if args.keep is not None and args.keep < 1:
        parser.error("--keep must be a positive integer")

    timestamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    output_dir = args.output if args.output is not None else Path("backups") / f"{_BACKUP_PREFIX}{timestamp}"
    manifest = backup_workspaces(args.source, output_dir, keep=args.keep)
    print(json.dumps(manifest, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
