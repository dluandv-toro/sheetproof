"""SQLite control-plane store (`workspaces/app.db`) for workspaces, conversations, and messages."""
from __future__ import annotations

import json
import re
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .contracts import _json_safe

_CONV_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS workspaces (
    workspace_id TEXT PRIMARY KEY,
    display_name TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    has_rulebook INTEGER NOT NULL DEFAULT 0,
    rulebook_sha256 TEXT,
    has_views INTEGER NOT NULL DEFAULT 0,
    has_debts INTEGER NOT NULL DEFAULT 0,
    table_count INTEGER NOT NULL DEFAULT 0,
    row_count INTEGER NOT NULL DEFAULT 0,
    trap_count INTEGER NOT NULL DEFAULT 0,
    high_trap_count INTEGER NOT NULL DEFAULT 0,
    history_imported INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversations_ws_updated
    ON conversations(workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    resolved_question TEXT,
    mode TEXT,
    as_of_date TEXT,
    proof_json TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(conversation_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_messages_conv_seq
    ON messages(conversation_id, seq ASC);
"""


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def validate_conversation_id(conv_id: str) -> str:
    cleaned = str(conv_id or "").strip()
    if not cleaned or ".." in cleaned or not _CONV_ID_RE.fullmatch(cleaned):
        raise ValueError(
            f"Invalid conversation_id {conv_id!r}: must match {_CONV_ID_RE.pattern} without '..'"
        )
    return cleaned


def _format_title(text: str, limit: int = 60) -> str:
    clean = " ".join(str(text or "").split()).strip()
    if len(clean) <= limit:
        return clean
    return clean[: max(1, limit - 1)].rstrip() + "…"


def _workspace_row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "workspace_id": row["workspace_id"],
        "display_name": row["display_name"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "has_rulebook": bool(row["has_rulebook"]),
        "rulebook_sha256": row["rulebook_sha256"],
        "has_views": bool(row["has_views"]),
        "has_debts": bool(row["has_debts"]),
        "table_count": int(row["table_count"]),
        "row_count": int(row["row_count"]),
        "trap_count": int(row["trap_count"]),
        "high_trap_count": int(row["high_trap_count"]),
        "history_imported": bool(row["history_imported"]),
    }


def _conv_row_to_dict(row: sqlite3.Row, message_count: int | None = None) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": row["id"],
        "workspace_id": row["workspace_id"],
        "title": row["title"],
        "is_default": bool(row["is_default"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }
    if message_count is not None:
        data["message_count"] = int(message_count)
    return data


def _compute_row_count(meta: dict[str, Any]) -> int:
    total = 0
    for tbl in meta.get("tables") or []:
        if isinstance(tbl, dict):
            try:
                total += int(tbl.get("rows") or 0)
            except (TypeError, ValueError):
                continue
    return total


def _extract_answer_text(resp: dict[str, Any] | None) -> str:
    if not isinstance(resp, dict):
        return ""
    status = str(resp.get("status") or "")
    ans = resp.get("answer")
    if ans is None:
        return status
    if isinstance(ans, (dict, list)):
        return json.dumps(_json_safe(ans), ensure_ascii=False, allow_nan=False)
    return str(ans)


class ControlPlaneStore:
    """Thread-safe SQLite WAL control-plane store for workspaces and multi-turn threads."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self._lock = threading.RLock()
        self._initialized = False

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=5.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA busy_timeout = 5000;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        return conn

    def _ensure_schema(self) -> None:
        if self._initialized and self.db_path.is_file():
            return
        with self._lock:
            if self._initialized and self.db_path.is_file():
                return
            conn = self._connect()
            try:
                conn.executescript(_SCHEMA_SQL)
                conn.commit()
            finally:
                conn.close()
            self._initialized = True

    def _open_conn(self) -> sqlite3.Connection:
        self._ensure_schema()
        return self._connect()

    # ------------------------------------------------------------------
    # Workspaces
    # ------------------------------------------------------------------

    def upsert_workspace(
        self,
        workspace_id: str,
        *,
        display_name: str | None = None,
        has_rulebook: bool = False,
        rulebook_sha256: str | None = None,
        has_views: bool = False,
        has_debts: bool = False,
        table_count: int = 0,
        row_count: int = 0,
        trap_count: int = 0,
        high_trap_count: int = 0,
        created_at: str | None = None,
        history_imported: bool | None = None,
    ) -> dict[str, Any]:
        now = _utc_now()
        with self._lock:
            conn = self._open_conn()
            try:
                existing = conn.execute(
                    "SELECT created_at, history_imported FROM workspaces WHERE workspace_id = ?",
                    (workspace_id,),
                ).fetchone()
                eff_created = created_at or (existing["created_at"] if existing else now)
                eff_imported = (
                    int(bool(history_imported))
                    if history_imported is not None
                    else (int(existing["history_imported"]) if existing else 0)
                )
                conn.execute(
                    """
                    INSERT INTO workspaces (
                        workspace_id, display_name, created_at, updated_at,
                        has_rulebook, rulebook_sha256, has_views, has_debts,
                        table_count, row_count, trap_count, high_trap_count,
                        history_imported
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(workspace_id) DO UPDATE SET
                        display_name = excluded.display_name,
                        updated_at = excluded.updated_at,
                        has_rulebook = excluded.has_rulebook,
                        rulebook_sha256 = excluded.rulebook_sha256,
                        has_views = excluded.has_views,
                        has_debts = excluded.has_debts,
                        table_count = excluded.table_count,
                        row_count = excluded.row_count,
                        trap_count = excluded.trap_count,
                        high_trap_count = excluded.high_trap_count,
                        history_imported = excluded.history_imported
                    """,
                    (
                        workspace_id,
                        display_name,
                        eff_created,
                        now,
                        int(bool(has_rulebook)),
                        rulebook_sha256,
                        int(bool(has_views)),
                        int(bool(has_debts)),
                        int(table_count),
                        int(row_count),
                        int(trap_count),
                        int(high_trap_count),
                        eff_imported,
                    ),
                )
                conn.commit()
                row = conn.execute(
                    "SELECT * FROM workspaces WHERE workspace_id = ?",
                    (workspace_id,),
                ).fetchone()
                return _workspace_row_to_dict(row)
            finally:
                conn.close()

    def get_workspace(self, workspace_id: str) -> dict[str, Any] | None:
        with self._lock:
            conn = self._open_conn()
            try:
                row = conn.execute(
                    "SELECT * FROM workspaces WHERE workspace_id = ?",
                    (workspace_id,),
                ).fetchone()
                return _workspace_row_to_dict(row) if row else None
            finally:
                conn.close()

    def list_workspaces(self) -> list[dict[str, Any]]:
        with self._lock:
            conn = self._open_conn()
            try:
                rows = conn.execute(
                    "SELECT * FROM workspaces ORDER BY workspace_id ASC"
                ).fetchall()
                return [_workspace_row_to_dict(r) for r in rows]
            finally:
                conn.close()

    def update_display_name(self, workspace_id: str, display_name: str | None) -> bool:
        now = _utc_now()
        with self._lock:
            conn = self._open_conn()
            try:
                cur = conn.execute(
                    "UPDATE workspaces SET display_name = ?, updated_at = ? WHERE workspace_id = ?",
                    (display_name, now, workspace_id),
                )
                conn.commit()
                return cur.rowcount > 0
            finally:
                conn.close()

    def delete_workspace(self, workspace_id: str) -> bool:
        with self._lock:
            conn = self._open_conn()
            try:
                cur = conn.execute(
                    "DELETE FROM workspaces WHERE workspace_id = ?",
                    (workspace_id,),
                )
                conn.commit()
                return cur.rowcount > 0
            finally:
                conn.close()

    def import_legacy_workspace(self, workspace_id: str, ws_dir: Path) -> bool:
        """One-time idempotent import from `meta.json`, `traps.json`, and `history.jsonl`."""
        meta_path = ws_dir / "meta.json"
        if not meta_path.is_file():
            return False

        with self._lock:
            conn = self._open_conn()
            try:
                existing = conn.execute(
                    "SELECT history_imported FROM workspaces WHERE workspace_id = ?",
                    (workspace_id,),
                ).fetchone()
                if existing is not None and int(existing["history_imported"]) == 1:
                    return False

                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                traps_path = ws_dir / "traps.json"
                raw_traps = (
                    json.loads(traps_path.read_text(encoding="utf-8"))
                    if traps_path.is_file()
                    else []
                )
                if not isinstance(raw_traps, list):
                    raw_traps = []
                semantic = meta.get("semantic_layer") or {}
                high_count = sum(
                    1
                    for t in raw_traps
                    if isinstance(t, dict) and t.get("severity") == "high"
                )
                now = _utc_now()
                stat_mtime = datetime.fromtimestamp(meta_path.stat().st_mtime, tz=timezone.utc).isoformat()

                conn.execute("BEGIN")
                if existing is None:
                    conn.execute(
                        """
                        INSERT INTO workspaces (
                            workspace_id, display_name, created_at, updated_at,
                            has_rulebook, rulebook_sha256, has_views, has_debts,
                            table_count, row_count, trap_count, high_trap_count,
                            history_imported
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
                        """,
                        (
                            workspace_id,
                            meta.get("display_name") or None,
                            stat_mtime,
                            now,
                            int(bool(meta.get("has_rulebook"))),
                            meta.get("rulebook_sha256"),
                            int(bool(semantic.get("has_views"))),
                            int(bool(semantic.get("has_debts"))),
                            len(meta.get("tables") or []),
                            _compute_row_count(meta),
                            len(raw_traps),
                            high_count,
                        ),
                    )

                history_path = ws_dir / "history.jsonl"
                if history_path.is_file():
                    entries: list[dict[str, Any]] = []
                    for line in history_path.read_text(encoding="utf-8").splitlines():
                        if not line.strip():
                            continue
                        try:
                            item = json.loads(line)
                            if isinstance(item, dict):
                                entries.append(item)
                        except json.JSONDecodeError:
                            continue

                    if entries:
                        def_row = conn.execute(
                            "SELECT id FROM conversations WHERE workspace_id = ? AND is_default = 1 LIMIT 1",
                            (workspace_id,),
                        ).fetchone()
                        if def_row is not None:
                            conv_id = str(def_row["id"])
                        else:
                            conv_id = f"conv_{uuid.uuid4().hex[:10]}"
                            first_q = str(entries[0].get("question") or "")
                            first_ts = str(entries[0].get("created_at") or now)
                            conn.execute(
                                """
                                INSERT INTO conversations (id, workspace_id, title, is_default, created_at, updated_at)
                                VALUES (?, ?, ?, 1, ?, ?)
                                """,
                                (conv_id, workspace_id, _format_title(first_q), first_ts, now),
                            )

                        seq_row = conn.execute(
                            "SELECT COALESCE(MAX(seq), 0) AS max_seq FROM messages WHERE conversation_id = ?",
                            (conv_id,),
                        ).fetchone()
                        seq = int(seq_row["max_seq"])
                        # Avoid duplicating if a default conversation already has messages.
                        if seq == 0:
                            last_ts = now
                            for entry in entries:
                                created_at = str(entry.get("created_at") or now)
                                last_ts = created_at
                                resp = entry.get("response") if isinstance(entry.get("response"), dict) else None
                                q_text = str(entry.get("question") or (resp.get("question") if resp else "") or "")
                                resolved_q = entry.get("resolved_question")
                                if resolved_q is None and resp is not None:
                                    resolved_q = resp.get("resolved_question")
                                mode = entry.get("mode") or (resp.get("mode") if resp else None)
                                as_of = entry.get("as_of_date") or (resp.get("as_of_date") if resp else None)
                                turn_id = str(entry.get("id") or (resp.get("question_id") if resp else "") or uuid.uuid4().hex[:8])
                                seq += 1
                                user_msg_id = f"msg_{uuid.uuid4().hex[:12]}"
                                conn.execute(
                                    """
                                    INSERT INTO messages (
                                        id, conversation_id, workspace_id, seq, role,
                                        content, resolved_question, mode, as_of_date, proof_json, created_at
                                    ) VALUES (?, ?, ?, ?, 'user', ?, ?, ?, ?, NULL, ?)
                                    """,
                                    (user_msg_id, conv_id, workspace_id, seq, q_text, resolved_q, mode, as_of, created_at),
                                )
                                seq += 1
                                asst_msg_id = f"msg_{turn_id}_{uuid.uuid4().hex[:8]}"
                                proof_json = (
                                    json.dumps(_json_safe(resp), ensure_ascii=False, allow_nan=False)
                                    if resp is not None
                                    else None
                                )
                                conn.execute(
                                    """
                                    INSERT INTO messages (
                                        id, conversation_id, workspace_id, seq, role,
                                        content, resolved_question, mode, as_of_date, proof_json, created_at
                                    ) VALUES (?, ?, ?, ?, 'assistant', ?, ?, ?, ?, ?, ?)
                                    """,
                                    (
                                        asst_msg_id,
                                        conv_id,
                                        workspace_id,
                                        seq,
                                        _extract_answer_text(resp),
                                        resolved_q,
                                        mode,
                                        as_of,
                                        proof_json,
                                        created_at,
                                    ),
                                )
                            conn.execute(
                                "UPDATE conversations SET updated_at = ? WHERE id = ?",
                                (last_ts, conv_id),
                            )

                conn.execute(
                    "UPDATE workspaces SET history_imported = 1, updated_at = ? WHERE workspace_id = ?",
                    (now, workspace_id),
                )
                conn.commit()
                return True
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    # ------------------------------------------------------------------
    # Conversations & Messages
    # ------------------------------------------------------------------

    def _get_or_create_default_locked(self, conn: sqlite3.Connection, workspace_id: str) -> dict[str, Any]:
        row = conn.execute(
            """
            SELECT * FROM conversations
            WHERE workspace_id = ? AND is_default = 1
            ORDER BY created_at ASC
            LIMIT 1
            """,
            (workspace_id,),
        ).fetchone()
        if row is not None:
            return _conv_row_to_dict(row)
        conv_id = f"conv_{uuid.uuid4().hex[:10]}"
        now = _utc_now()
        conn.execute(
            """
            INSERT INTO conversations (id, workspace_id, title, is_default, created_at, updated_at)
            VALUES (?, ?, '', 1, ?, ?)
            """,
            (conv_id, workspace_id, now, now),
        )
        created = conn.execute("SELECT * FROM conversations WHERE id = ?", (conv_id,)).fetchone()
        return _conv_row_to_dict(created)

    def get_or_create_default_conversation(self, workspace_id: str) -> dict[str, Any]:
        with self._lock:
            conn = self._open_conn()
            try:
                conv = self._get_or_create_default_locked(conn, workspace_id)
                conn.commit()
                return conv
            finally:
                conn.close()

    def create_conversation(
        self,
        workspace_id: str,
        title: str = "",
        *,
        is_default: bool = False,
    ) -> dict[str, Any]:
        conv_id = f"conv_{uuid.uuid4().hex[:10]}"
        now = _utc_now()
        clean_title = _format_title(title, limit=120) if title else ""
        with self._lock:
            conn = self._open_conn()
            try:
                conn.execute(
                    """
                    INSERT INTO conversations (id, workspace_id, title, is_default, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (conv_id, workspace_id, clean_title, int(bool(is_default)), now, now),
                )
                conn.commit()
                row = conn.execute("SELECT * FROM conversations WHERE id = ?", (conv_id,)).fetchone()
                return _conv_row_to_dict(row, message_count=0)
            finally:
                conn.close()

    def list_conversations(self, workspace_id: str) -> list[dict[str, Any]]:
        with self._lock:
            conn = self._open_conn()
            try:
                rows = conn.execute(
                    """
                    SELECT c.*, COUNT(m.id) AS message_count
                    FROM conversations c
                    LEFT JOIN messages m ON m.conversation_id = c.id
                    WHERE c.workspace_id = ?
                    GROUP BY c.id
                    ORDER BY c.updated_at DESC, c.created_at DESC
                    """,
                    (workspace_id,),
                ).fetchall()
                return [_conv_row_to_dict(r, message_count=r["message_count"]) for r in rows]
            finally:
                conn.close()

    def get_conversation(self, conv_id: str) -> dict[str, Any] | None:
        cleaned = validate_conversation_id(conv_id)
        with self._lock:
            conn = self._open_conn()
            try:
                row = conn.execute(
                    """
                    SELECT c.*, COUNT(m.id) AS message_count
                    FROM conversations c
                    LEFT JOIN messages m ON m.conversation_id = c.id
                    WHERE c.id = ?
                    GROUP BY c.id
                    """,
                    (cleaned,),
                ).fetchone()
                return _conv_row_to_dict(row, message_count=row["message_count"]) if row else None
            finally:
                conn.close()

    def delete_conversation(self, conv_id: str) -> bool:
        cleaned = validate_conversation_id(conv_id)
        with self._lock:
            conn = self._open_conn()
            try:
                cur = conn.execute("DELETE FROM conversations WHERE id = ?", (cleaned,))
                conn.commit()
                return cur.rowcount > 0
            finally:
                conn.close()

    def append_turn(
        self,
        workspace_id: str,
        entry: dict[str, Any],
        *,
        conversation_id: str | None = None,
        max_turns: int = 100,
    ) -> dict[str, Any]:
        safe_entry = _json_safe(entry)
        created_at = str(safe_entry.get("created_at") or _utc_now())
        resp = safe_entry.get("response") if isinstance(safe_entry.get("response"), dict) else None
        q_text = str(safe_entry.get("question") or (resp.get("question") if resp else "") or "")
        resolved_q = safe_entry.get("resolved_question")
        if resolved_q is None and resp is not None:
            resolved_q = resp.get("resolved_question")
        mode = safe_entry.get("mode") or (resp.get("mode") if resp else None)
        as_of = safe_entry.get("as_of_date") or (resp.get("as_of_date") if resp else None)
        turn_id = str(safe_entry.get("id") or (resp.get("question_id") if resp else "") or uuid.uuid4().hex[:8])
        proof_json = (
            json.dumps(resp, ensure_ascii=False, allow_nan=False)
            if resp is not None
            else None
        )

        with self._lock:
            conn = self._open_conn()
            try:
                conn.execute("BEGIN")
                if conversation_id is not None:
                    cid = validate_conversation_id(conversation_id)
                    c_row = conn.execute(
                        "SELECT * FROM conversations WHERE id = ? AND workspace_id = ?",
                        (cid, workspace_id),
                    ).fetchone()
                    if c_row is None:
                        raise KeyError(f"Conversation {cid!r} not found in workspace {workspace_id!r}")
                    conv_title = str(c_row["title"] or "")
                else:
                    def_conv = self._get_or_create_default_locked(conn, workspace_id)
                    cid = str(def_conv["id"])
                    conv_title = str(def_conv["title"] or "")

                seq_row = conn.execute(
                    "SELECT COALESCE(MAX(seq), 0) AS max_seq FROM messages WHERE conversation_id = ?",
                    (cid,),
                ).fetchone()
                seq = int(seq_row["max_seq"])

                user_msg_id = f"msg_{uuid.uuid4().hex[:12]}"
                conn.execute(
                    """
                    INSERT INTO messages (
                        id, conversation_id, workspace_id, seq, role,
                        content, resolved_question, mode, as_of_date, proof_json, created_at
                    ) VALUES (?, ?, ?, ?, 'user', ?, ?, ?, ?, NULL, ?)
                    """,
                    (user_msg_id, cid, workspace_id, seq + 1, q_text, resolved_q, mode, as_of, created_at),
                )
                asst_msg_id = f"msg_{turn_id}_{uuid.uuid4().hex[:8]}"
                conn.execute(
                    """
                    INSERT INTO messages (
                        id, conversation_id, workspace_id, seq, role,
                        content, resolved_question, mode, as_of_date, proof_json, created_at
                    ) VALUES (?, ?, ?, ?, 'assistant', ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        asst_msg_id,
                        cid,
                        workspace_id,
                        seq + 2,
                        _extract_answer_text(resp),
                        resolved_q,
                        mode,
                        as_of,
                        proof_json,
                        created_at,
                    ),
                )

                new_title = conv_title if conv_title.strip() else _format_title(q_text)
                conn.execute(
                    "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?",
                    (new_title, created_at, cid),
                )

                max_rows = max(2, int(max_turns) * 2)
                count_row = conn.execute(
                    "SELECT COUNT(*) AS cnt FROM messages WHERE conversation_id = ?",
                    (cid,),
                ).fetchone()
                total_rows = int(count_row["cnt"])
                if total_rows > max_rows:
                    trim = total_rows - max_rows
                    conn.execute(
                        """
                        DELETE FROM messages WHERE id IN (
                            SELECT id FROM messages
                            WHERE conversation_id = ?
                            ORDER BY seq ASC
                            LIMIT ?
                        )
                        """,
                        (cid, trim),
                    )
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()
        return safe_entry

    def list_messages(self, conv_id: str) -> list[dict[str, Any]]:
        cleaned = validate_conversation_id(conv_id)
        with self._lock:
            conn = self._open_conn()
            try:
                rows = conn.execute(
                    "SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq ASC",
                    (cleaned,),
                ).fetchall()
                out: list[dict[str, Any]] = []
                for r in rows:
                    proof = None
                    if r["proof_json"]:
                        try:
                            proof = json.loads(r["proof_json"])
                        except json.JSONDecodeError:
                            proof = None
                    out.append(
                        {
                            "id": r["id"],
                            "conversation_id": r["conversation_id"],
                            "workspace_id": r["workspace_id"],
                            "seq": int(r["seq"]),
                            "role": r["role"],
                            "content": r["content"],
                            "resolved_question": r["resolved_question"],
                            "mode": r["mode"],
                            "as_of_date": r["as_of_date"],
                            "proof": proof,
                            "created_at": r["created_at"],
                        }
                    )
                return out
            finally:
                conn.close()

    def read_turns(
        self,
        workspace_id: str,
        *,
        conversation_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """Reconstruct legacy turn dicts ordered chronologically."""
        with self._lock:
            conn = self._open_conn()
            try:
                if conversation_id is not None:
                    cid = validate_conversation_id(conversation_id)
                    exists = conn.execute(
                        "SELECT id FROM conversations WHERE id = ? AND workspace_id = ?",
                        (cid, workspace_id),
                    ).fetchone()
                    if exists is None:
                        raise KeyError(f"Conversation {cid!r} not found in workspace {workspace_id!r}")
                else:
                    row = conn.execute(
                        """
                        SELECT id FROM conversations
                        WHERE workspace_id = ? AND is_default = 1
                        ORDER BY created_at ASC
                        LIMIT 1
                        """,
                        (workspace_id,),
                    ).fetchone()
                    if row is None:
                        return []
                    cid = str(row["id"])

                rows = conn.execute(
                    "SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq ASC",
                    (cid,),
                ).fetchall()
            finally:
                conn.close()

        turns: list[dict[str, Any]] = []
        pending_user: sqlite3.Row | None = None
        for r in rows:
            if r["role"] == "user":
                pending_user = r
                continue
            proof = None
            if r["proof_json"]:
                try:
                    proof = json.loads(r["proof_json"])
                except json.JSONDecodeError:
                    proof = None
            q_text = str(
                (pending_user["content"] if pending_user is not None else "")
                or (proof.get("question") if isinstance(proof, dict) else "")
                or ""
            )
            turn_id = (
                str(proof.get("question_id"))
                if isinstance(proof, dict) and proof.get("question_id")
                else str(r["id"])
            )
            turns.append(
                {
                    "id": turn_id,
                    "created_at": r["created_at"],
                    "question": q_text,
                    "resolved_question": r["resolved_question"]
                    if r["resolved_question"] is not None
                    else (pending_user["resolved_question"] if pending_user is not None else None),
                    "mode": r["mode"] or (pending_user["mode"] if pending_user is not None else None),
                    "as_of_date": r["as_of_date"]
                    or (pending_user["as_of_date"] if pending_user is not None else None),
                    "response": proof,
                }
            )
            pending_user = None
        return turns

    def clear_default_conversation(self, workspace_id: str) -> None:
        now = _utc_now()
        with self._lock:
            conn = self._open_conn()
            try:
                row = conn.execute(
                    "SELECT id FROM conversations WHERE workspace_id = ? AND is_default = 1 LIMIT 1",
                    (workspace_id,),
                ).fetchone()
                if row is not None:
                    cid = str(row["id"])
                    conn.execute("DELETE FROM messages WHERE conversation_id = ?", (cid,))
                    conn.execute(
                        "UPDATE conversations SET title = '', updated_at = ? WHERE id = ?",
                        (now, cid),
                    )
                conn.execute(
                    "UPDATE workspaces SET history_imported = 1, updated_at = ? WHERE workspace_id = ?",
                    (now, workspace_id),
                )
                conn.commit()
            finally:
                conn.close()
