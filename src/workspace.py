"""Persistent SheetProof workspace manager: ingest once, cache semantic layer, reopen read-only."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import threading
import time
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable

import duckdb

from . import debts, ingest, traps, views
from .contracts import TrapWarning, _json_safe
from .utils import norm, quote

_WORKSPACE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
# Keep bare `replace` out of the denylist so Vietnamese `replace(strip_accents(...), 'đ', 'd')` works.
# Standalone `SET ...` statements are still rejected by `^(?:with|select)\b` and multi-statement `;` checks.
_READONLY_DENYLIST = re.compile(
    r"(?i)\b("
    r"insert|update|delete|create|drop|alter|merge|truncate|"
    r"copy|attach|detach|install|load|pragma|export|import|call|"
    r"read_csv|read_csv_auto|read_parquet|read_json|read_json_auto|"
    r"read_blob|read_text|parquet_scan|scan_csv|glob"
    r")\b"
)
_SUPPORTED_DATA_EXTS = frozenset({".xlsx", ".csv", ".db", ".sqlite", ".sqlite3"})


def _validate_workspace_id(workspace_id: str) -> str:
    ws_id = str(workspace_id or "").strip()
    if not ws_id or ".." in ws_id or not _WORKSPACE_ID_RE.fullmatch(ws_id):
        raise ValueError(
            f"Invalid workspace_id {workspace_id!r}: must match {_WORKSPACE_ID_RE.pattern} without '..'"
        )
    return ws_id


def _validate_display_name(display_name: str) -> str:
    if not isinstance(display_name, str):
        raise ValueError("display_name must be a string")
    if any(ch in display_name for ch in ("\r", "\n", "\x00")):
        raise ValueError("display_name must not contain control characters")
    cleaned = display_name.strip()
    if not cleaned:
        raise ValueError("display_name must not be empty")
    if len(cleaned) > 80:
        raise ValueError("display_name must be at most 80 characters")
    return cleaned


def _strip_comments_and_mask_strings(sql: str) -> tuple[str, str]:
    """Return `(sql_without_comments, sql_without_comments_and_masked_string_literals)`."""
    no_comments: list[str] = []
    masked: list[str] = []
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        nxt = sql[i + 1] if i + 1 < n else ""
        # Line comment: -- ... \n
        if ch == "-" and nxt == "-":
            i += 2
            while i < n and sql[i] != "\n":
                i += 1
            no_comments.append(" ")
            masked.append(" ")
            continue
        # Block comment: /* ... */
        if ch == "/" and nxt == "*":
            i += 2
            while i + 1 < n and not (sql[i] == "*" and sql[i + 1] == "/"):
                i += 1
            i += 2 if i + 1 < n else n - i
            no_comments.append(" ")
            masked.append(" ")
            continue
        # Single-quoted string literal ('' escaped quote)
        if ch == "'":
            start = i
            i += 1
            while i < n:
                if sql[i] == "'":
                    if i + 1 < n and sql[i + 1] == "'":
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            literal = sql[start:i]
            no_comments.append(literal)
            masked.append("''")
            continue
        # Double-quoted identifier ("" escaped quote)
        if ch == '"':
            start = i
            i += 1
            while i < n:
                if sql[i] == '"':
                    if i + 1 < n and sql[i + 1] == '"':
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            ident = sql[start:i]
            no_comments.append(ident)
            masked.append(ident)
            continue
        no_comments.append(ch)
        masked.append(ch)
        i += 1
    return "".join(no_comments), "".join(masked)


def validate_readonly_sql(sql: str) -> str:
    """Validate that `sql` is a single read-only SELECT/WITH statement (Guard 2)."""
    if not isinstance(sql, str) or not sql.strip():
        raise ValueError("SQL query must be a non-empty string")
    no_comments, masked = _strip_comments_and_mask_strings(sql)
    clean_masked = masked.strip().rstrip(";").strip()
    clean_sql = no_comments.strip().rstrip(";").strip()
    if not clean_masked:
        raise ValueError("SQL query must be a non-empty SELECT/WITH statement")
    if ";" in clean_masked:
        raise ValueError("Multiple SQL statements are not allowed in read-only sandbox")
    if not re.match(r"(?is)^(?:with|select)\b", clean_masked):
        raise ValueError("Only read-only SELECT or WITH statements are allowed")
    bad = _READONLY_DENYLIST.search(clean_masked)
    if bad:
        raise ValueError(f"Blocked forbidden SQL keyword/function in read-only sandbox: {bad.group(1)}")
    return clean_sql


def _run_readonly_sql(
    db: duckdb.DuckDBPyConnection,
    sql: str,
    *,
    timeout: float = 20.0,
    max_rows: int = 2000,
) -> tuple[list[str], list[tuple]]:
    clean_sql = validate_readonly_sql(sql)
    done = threading.Event()
    timed_out = False

    def _watchdog() -> None:
        nonlocal timed_out
        if not done.wait(timeout):
            timed_out = True
            while not done.is_set():
                try:
                    db.interrupt()
                except Exception:
                    pass
                if done.wait(0.1):
                    break

    watcher = threading.Thread(target=_watchdog, daemon=True)
    watcher.start()
    try:
        cur = db.execute(clean_sql)
        names = [c[0] for c in cur.description] if cur.description else []
        rows = cur.fetchmany(max_rows + 1)
        if timed_out:
            raise TimeoutError(f"SQL query timed out after {timeout}s")
    finally:
        done.set()
        watcher.join(timeout=0.5)
    if len(rows) > max_rows:
        raise ValueError(f"Result too large (>{max_rows} rows)")
    return names, rows


@dataclass
class Workspace:
    """Opened read-only, sandboxed SheetProof workspace handle."""

    workspace_id: str
    workspace_dir: Path
    db_path: Path
    db: duckdb.DuckDBPyConnection
    meta: dict[str, Any]
    traps: list[TrapWarning]
    rulebook: str
    opened_ms: float
    _sandbox_meta: dict[str, Any] = field(default_factory=dict, repr=False)
    _closed: bool = field(default=False, repr=False)

    def execute_readonly(
        self,
        sql: str,
        *,
        timeout: float = 20.0,
        max_rows: int = 2000,
    ) -> tuple[list[str], list[tuple]]:
        if self._closed:
            raise RuntimeError(f"Workspace {self.workspace_id!r} is closed")
        return _run_readonly_sql(self.db, sql, timeout=timeout, max_rows=max_rows)

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        ingest.cleanup_db(self.db, self._sandbox_meta)

    def __enter__(self) -> Workspace:
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()


class WorkspaceManager:
    """Creates persistent DuckDB workspaces and reopens them in read-only sandbox mode."""

    def __init__(self, base_dir: str | Path = "workspaces") -> None:
        self.base_dir = Path(base_dir)
        self._history_lock = threading.Lock()
        self._meta_lock = threading.Lock()

    def workspace_dir(self, workspace_id: str) -> Path:
        return self.base_dir / _validate_workspace_id(workspace_id)

    def exists(self, workspace_id: str) -> bool:
        ws_dir = self.workspace_dir(workspace_id)
        return (ws_dir / "shop.duckdb").is_file() and (ws_dir / "meta.json").is_file()

    def list_workspaces(self) -> list[str]:
        if not self.base_dir.is_dir():
            return []
        found: list[str] = []
        for entry in sorted(self.base_dir.iterdir()):
            if entry.is_dir() and _WORKSPACE_ID_RE.fullmatch(entry.name) and ".." not in entry.name:
                if (entry / "shop.duckdb").is_file() and (entry / "meta.json").is_file():
                    found.append(entry.name)
        return found

    def delete(self, workspace_id: str) -> bool:
        ws_dir = self.workspace_dir(workspace_id)
        if not ws_dir.exists():
            return False
        shutil.rmtree(ws_dir)
        return True

    def rename(self, workspace_id: str, display_name: str) -> dict[str, Any]:
        """Update only `meta.json['display_name']` without modifying ID, folder, DB, or rulebook."""
        ws_id = _validate_workspace_id(workspace_id)
        cleaned = _validate_display_name(display_name)
        ws_dir = self.base_dir / ws_id
        db_path = ws_dir / "shop.duckdb"
        meta_path = ws_dir / "meta.json"
        if not db_path.is_file() or not meta_path.is_file():
            raise FileNotFoundError(f"Workspace {ws_id!r} not found in {self.base_dir}")
        with self._meta_lock:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            meta["display_name"] = cleaned
            tmp_path = ws_dir / "meta.json.tmp"
            tmp_path.write_text(
                json.dumps(_json_safe(meta), ensure_ascii=False, allow_nan=False, indent=2),
                encoding="utf-8",
            )
            tmp_path.replace(meta_path)
        return meta

    def _collect_source_files(self, source_paths: str | Path | Iterable[str | Path]) -> list[Path]:
        raw_list = [source_paths] if isinstance(source_paths, (str, Path)) else list(source_paths)
        if not raw_list:
            raise ValueError("source_paths must contain at least one file or directory")
        collected: list[Path] = []
        seen: set[Path] = set()
        for item in raw_list:
            p = Path(item)
            if not p.exists():
                raise FileNotFoundError(p)
            candidates = sorted(f for f in p.rglob("*") if f.is_file()) if p.is_dir() else [p]
            for f in candidates:
                if f.name.startswith("~$"):
                    continue
                resolved = f.resolve()
                if resolved not in seen:
                    seen.add(resolved)
                    collected.append(f)
        return collected

    def _build_semantic_layer(
        self,
        db: duckdb.DuckDBPyConnection,
        meta: dict[str, Any],
        workspace_id: str,
        *,
        rulebook_text: str | None,
        engine: Any,
        build_views: bool = True,
        build_debts: bool,
        existing_semantic: dict[str, Any] | None = None,
        as_of_date: str | None,
        k: int,
        view_think: int,
        seed: int,
        timeout_s: float,
    ) -> tuple[dict[str, Any], list[TrapWarning]]:
        semantic: dict[str, Any] = dict(existing_semantic) if existing_semantic else {
            "has_views": False,
            "has_debts": False,
        }
        view_traps: list[TrapWarning] = []
        rb = rulebook_text or ""

        # --- Canonical sales/orders views ---
        if build_views:
            for stale_name in ("v_sales", "v_orders"):
                try:
                    db.execute(f"DROP TABLE IF EXISTS {quote(stale_name)}")
                except duckdb.Error:
                    pass
                try:
                    db.execute(f"DROP VIEW IF EXISTS {quote(stale_name)}")
                except duckdb.Error:
                    pass

            vchat = [
                {"role": "system", "content": views.VIEW_SYSTEM + (f"\n\nRULEBOOK:\n{rb}" if rb else "")},
                {
                    "role": "user",
                    "content": "README:\n" + meta.get("readme", "") + "\n\nSCHEMA:\n" + ingest.schema_text(meta),
                },
            ]
            vsp = engine.params(
                n=k,
                temperature=0.6 if view_think else 0.0,
                top_p=0.95,
                max_tokens=(view_think + 2048) if view_think else 2048,
                seed=seed,
            )
            vouts = engine.chat([vchat], vsp, thinking=bool(view_think))
            draft_texts = [x.text for x in vouts[0].outputs] if vouts else []
            checked = views.check(db, draft_texts, timeout=timeout_s)
            view_sql, n_agree = views.pick(db, checked, timeout=timeout_s)
            if not view_sql:
                view_sql, n_agree = views.pick_soft(db, draft_texts, timeout=timeout_s)

            if view_sql:
                try:
                    sp = views.unit_spread(db, view_sql)
                    need_qbp = (sp[0] is not None and sp[0] > 1.5) or len(views.mixed_price_items(db, "v_sales")) >= 2
                except Exception:
                    need_qbp = False
                if need_qbp:
                    try:
                        fixed_sql = views.qty_by_price(view_sql)
                        views.build(db, fixed_sql, prefix="v_")
                        view_sql = fixed_sql
                    except Exception:
                        views.build(db, view_sql, prefix="v_")

                order_cols = views.add_order_level(db, view_sql, prefix="v_")
                catalog_cols = views.add_catalog(db, prefix="v_")
                semantic.update(
                    {
                        "has_views": True,
                        "view_sql": view_sql,
                        "view_agree": int(n_agree),
                        "view_k": int(k),
                        "order_cols": [order_cols[0], list(order_cols[1])] if order_cols else None,
                        "catalog_cols": [catalog_cols[0], list(catalog_cols[1])] if catalog_cols else None,
                        "view_description": views.describe(
                            db,
                            view_sql,
                            n_agree,
                            k,
                            order_cols=order_cols,
                            catalog_cols=catalog_cols,
                        ),
                        "view_tables": [ingest.profile(db, v, "canonical view") for v in ("v_sales", "v_orders")],
                    }
                )
                view_traps = traps.scan_view_traps(db, meta, view_sql=view_sql, as_of_date=as_of_date, prefix="v_")
        elif semantic.get("has_views") and semantic.get("view_sql"):
            view_traps = traps.scan_view_traps(
                db,
                meta,
                view_sql=str(semantic["view_sql"]),
                as_of_date=as_of_date,
                prefix="v_",
            )

        # --- Optional debt macros ---
        if build_debts:
            dres = debts.draft(
                lambda cs, sp, th, **kw: engine.chat(cs, sp, thinking=th, **kw),
                engine.SamplingParams,
                {workspace_id: (db, meta)},
                rb,
                ingest.schema_text,
                k=k,
                think=view_think,
                temperature=0.6 if view_think else 0.0,
                repairs=1,
                seed=seed,
            )
            dchecked = dres[workspace_id][1] if workspace_id in dres else []
            dsqls, dn = debts.pick(dchecked) if dchecked else (None, 0)
            if dsqls is not None and debts.accept([fp for fp, _ in dchecked], dn, len(dchecked)):
                debts.build(db, dsqls)
                semantic.update(
                    {
                        "has_debts": True,
                        "debt_sqls": list(dsqls),
                        "debt_agree": int(dn),
                        "debt_k": int(len(dchecked)),
                        "debt_description": debts.describe(dn, len(dchecked)),
                    }
                )

        return semantic, view_traps

    def create(
        self,
        workspace_id: str,
        source_paths: str | Path | Iterable[str | Path],
        *,
        rulebook_text: str | None = None,
        calendar_path: str | Path | None = None,
        engine: Any | None = None,
        build_views: bool = True,
        build_debts: bool = True,
        canon: bool = True,
        as_of_date: str | None = None,
        overwrite: bool = False,
        k: int = 2,
        view_think: int = 0,
        seed: int = 0,
        timeout_s: float = 60.0,
    ) -> Workspace:
        ws_id = _validate_workspace_id(workspace_id)
        ws_dir = self.base_dir / ws_id
        if ws_dir.exists():
            if not overwrite:
                raise FileExistsError(f"Workspace {ws_id!r} already exists at {ws_dir}")
            shutil.rmtree(ws_dir)

        files = self._collect_source_files(source_paths)
        cal_p = Path(calendar_path) if calendar_path is not None else None
        if cal_p is not None and not cal_p.is_file():
            raise FileNotFoundError(cal_p)

        ws_dir.mkdir(parents=True, exist_ok=True)
        db_path = ws_dir / "shop.duckdb"
        try:
            db = duckdb.connect(str(db_path))
            try:
                tables: dict[str, str] = {}
                groups: dict[Any, list[tuple[str, str]]] = defaultdict(list)
                excluded_tables: dict[str, Any] = {}
                ingest_stats: dict[str, Any] = {}
                used: set[str] = {"calendar"} if cal_p is not None else set()
                readme_parts: list[str] = []

                for f in files:
                    ext = f.suffix.lower()
                    if ext == ".md":
                        readme_parts.append(f.read_text(encoding="utf-8-sig"))
                        continue
                    if ext not in _SUPPORTED_DATA_EXTS:
                        continue
                    for name, sheet, rows in ingest.read_rows(f):
                        indexed = [
                            (i + 1, r)
                            for i, r in enumerate(rows)
                            if any(v is not None and str(v).strip() for v in r)
                        ]
                        if len(indexed) < 2:
                            continue
                        year = re.search(r"20\d{2}", str(sheet or "")) or re.search(r"20\d{2}", f.stem)
                        df = ingest.fix_header(
                            [r for _, r in indexed],
                            row_numbers=[rn for rn, _ in indexed],
                        )
                        columns = tuple(c for c in df.columns if not str(c).startswith("__"))
                        df["__source_file"] = f.name
                        df["__source_sheet"] = sheet if sheet is not None else ""
                        df, excluded_df = ingest.prepare(
                            df,
                            int(year.group()) if year else None,
                            return_excluded=True,
                        )
                        if df.empty:
                            continue
                        if sheet is not None:
                            df["_sheet"] = sheet
                        base = norm(name) or "table"
                        table = ingest.available_name(base, used)
                        db.register("_src", df)
                        try:
                            db.execute(f"CREATE TABLE {quote(table)} AS SELECT * FROM _src")
                        finally:
                            db.unregister("_src")
                        tables[table] = f.name + (f"#{sheet}" if sheet else "")
                        if not excluded_df.empty:
                            excl_name = f"{table}__excluded"
                            excl_safe = ingest._stringify_excluded(excluded_df)
                            db.register("_excl", excl_safe)
                            try:
                                db.execute(f"CREATE TABLE {quote(excl_name)} AS SELECT * FROM _excl")
                            finally:
                                db.unregister("_excl")
                            reasons = {
                                str(rk): int(rv)
                                for rk, rv in excluded_df["__excluded_reason"].value_counts().items()
                            }
                            excluded_tables[excl_name] = {
                                "source_table": table,
                                "rows": int(len(excluded_df)),
                                "reasons": reasons,
                            }
                        stats = dict(df.attrs.get("ingest_stats") or {})
                        if stats.get("continuation_filled_rows") or stats.get("excluded_counts"):
                            ingest_stats[table] = stats
                        member = sheet if sheet is not None else (name if name != f.stem else "")
                        key = (
                            f.parent,
                            ext,
                            ingest.source_series(f.stem),
                            ingest.source_series(member),
                            columns,
                        )
                        groups[key].append((table, base))

                if not tables:
                    raise ValueError(f"No usable tabular files found in {source_paths!r}")

                if canon:
                    ingest.canon_spellings(db, list(tables))
                    ingest.canon_staff(db, list(tables))

                if cal_p is not None:
                    db.execute(
                        "CREATE TABLE calendar AS SELECT * FROM read_csv_auto(?, header=true)",
                        [str(cal_p)],
                    )
                    tables["calendar"] = cal_p.name

                hidden: set[str] = set()
                view_info: list[dict[str, Any]] = []
                fallback_views: dict[str, list[str]] = {}
                for members in groups.values():
                    if len(members) < 2:
                        continue
                    names = [tbl for tbl, _ in members]
                    base = members[0][1]
                    view_name = ingest.available_name((ingest.union_key(base) or base) + "_all", used)
                    sources = [tables[n] for n in names]
                    parts = [
                        f"SELECT *, '{src.replace(chr(39), chr(39) * 2)}' AS _source FROM {quote(n)}"
                        for n, src in zip(names, sources)
                    ]
                    try:
                        db.execute(f"CREATE VIEW {quote(view_name)} AS " + " UNION ALL BY NAME ".join(parts))
                        view_info.append(
                            ingest.profile(db, view_name, f"UNION of {len(names)} tables: " + ", ".join(sources))
                        )
                    except duckdb.Error:
                        fallback_views[view_name] = names
                        continue
                    hidden.update(names)

                info = [ingest.profile(db, n, tables[n]) for n in tables if n not in hidden] + view_info
                for t_info in info:
                    if t_info["name"] != "calendar":
                        lv = ingest.detect_order_level_columns(db, t_info["name"])
                        if lv:
                            t_info["order_level"] = lv

                meta: dict[str, Any] = {
                    "workspace_id": ws_id,
                    "tables": info,
                    "readme": "\n\n".join(readme_parts),
                    "has_rulebook": rulebook_text is not None,
                    "rulebook_sha256": (
                        hashlib.sha256(rulebook_text.encode("utf-8")).hexdigest()
                        if rulebook_text is not None
                        else None
                    ),
                }
                if fallback_views:
                    meta["fallback_views"] = fallback_views
                if excluded_tables:
                    meta["excluded_tables"] = excluded_tables
                if ingest_stats:
                    meta["ingest_stats"] = ingest_stats

                all_traps = traps.scan_raw_traps(db, meta)
                if build_views and engine is not None:
                    semantic, view_traps = self._build_semantic_layer(
                        db,
                        meta,
                        ws_id,
                        rulebook_text=rulebook_text,
                        engine=engine,
                        build_debts=build_debts,
                        as_of_date=as_of_date,
                        k=k,
                        view_think=view_think,
                        seed=seed,
                        timeout_s=timeout_s,
                    )
                    meta["semantic_layer"] = semantic
                    all_traps.extend(view_traps)
                else:
                    meta["semantic_layer"] = {"has_views": False, "has_debts": False}
            finally:
                db.close()

            # Save user rulebook verbatim without any automatic rewriting.
            if rulebook_text is not None:
                with open(ws_dir / "rulebook.md", "w", encoding="utf-8", newline="") as fh:
                    fh.write(rulebook_text)

            (ws_dir / "meta.json").write_text(
                json.dumps(_json_safe(meta), ensure_ascii=False, allow_nan=False, indent=2),
                encoding="utf-8",
            )
            (ws_dir / "traps.json").write_text(
                json.dumps([w.to_dict() for w in all_traps], ensure_ascii=False, allow_nan=False, indent=2),
                encoding="utf-8",
            )
        except Exception:
            shutil.rmtree(ws_dir, ignore_errors=True)
            raise

        return self.open(ws_id)

    def build_semantic(
        self,
        workspace_id: str,
        *,
        engine: Any,
        build_views: bool = True,
        build_debts: bool = False,
        as_of_date: str | None = None,
        k: int = 2,
        view_think: int = 0,
        seed: int = 0,
        timeout_s: float = 60.0,
    ) -> Workspace:
        """Build or refresh canonical views and/or debt macros on an existing workspace.

        Never modifies `rulebook.md` or raw ingested tables.
        """
        ws_id = _validate_workspace_id(workspace_id)
        ws_dir = self.base_dir / ws_id
        db_path = ws_dir / "shop.duckdb"
        meta_path = ws_dir / "meta.json"
        if not db_path.is_file() or not meta_path.is_file():
            raise FileNotFoundError(f"Workspace {ws_id!r} not found in {self.base_dir}")

        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        rulebook_path = ws_dir / "rulebook.md"
        rulebook_text = rulebook_path.read_text(encoding="utf-8") if rulebook_path.is_file() else ""
        existing_semantic = meta.get("semantic_layer") or {"has_views": False, "has_debts": False}

        db = duckdb.connect(str(db_path))
        try:
            semantic, view_traps = self._build_semantic_layer(
                db,
                meta,
                ws_id,
                rulebook_text=rulebook_text or None,
                engine=engine,
                build_views=build_views,
                build_debts=build_debts,
                existing_semantic=existing_semantic,
                as_of_date=as_of_date,
                k=k,
                view_think=view_think,
                seed=seed,
                timeout_s=timeout_s,
            )
            meta["semantic_layer"] = semantic
            all_traps = traps.scan_raw_traps(db, meta)
            all_traps.extend(view_traps)
        finally:
            db.close()

        meta_path.write_text(
            json.dumps(_json_safe(meta), ensure_ascii=False, allow_nan=False, indent=2),
            encoding="utf-8",
        )
        (ws_dir / "traps.json").write_text(
            json.dumps([w.to_dict() for w in all_traps], ensure_ascii=False, allow_nan=False, indent=2),
            encoding="utf-8",
        )
        return self.open(ws_id)

    def read_history(self, workspace_id: str) -> list[dict[str, Any]]:
        ws_dir = self.workspace_dir(workspace_id)
        if not (ws_dir / "meta.json").is_file():
            raise FileNotFoundError(f"Workspace {workspace_id!r} not found in {self.base_dir}")
        history_path = ws_dir / "history.jsonl"
        if not history_path.is_file():
            return []
        turns: list[dict[str, Any]] = []
        with self._history_lock:
            for line in history_path.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                try:
                    item = json.loads(line)
                    if isinstance(item, dict):
                        turns.append(item)
                except json.JSONDecodeError:
                    continue
        return turns

    def append_history(
        self,
        workspace_id: str,
        entry: dict[str, Any],
        *,
        max_entries: int = 100,
    ) -> dict[str, Any]:
        ws_dir = self.workspace_dir(workspace_id)
        if not (ws_dir / "meta.json").is_file():
            raise FileNotFoundError(f"Workspace {workspace_id!r} not found in {self.base_dir}")
        history_path = ws_dir / "history.jsonl"
        safe_entry = _json_safe(entry)
        with self._history_lock:
            items: list[dict[str, Any]] = []
            if history_path.is_file():
                for line in history_path.read_text(encoding="utf-8").splitlines():
                    if not line.strip():
                        continue
                    try:
                        parsed = json.loads(line)
                        if isinstance(parsed, dict):
                            items.append(parsed)
                    except json.JSONDecodeError:
                        continue
            items.append(safe_entry)
            if len(items) > max_entries:
                items = items[-max_entries:]
            history_path.write_text(
                "\n".join(json.dumps(x, ensure_ascii=False, allow_nan=False) for x in items) + "\n",
                encoding="utf-8",
            )
        return safe_entry

    def clear_history(self, workspace_id: str) -> None:
        ws_dir = self.workspace_dir(workspace_id)
        if not (ws_dir / "meta.json").is_file():
            raise FileNotFoundError(f"Workspace {workspace_id!r} not found in {self.base_dir}")
        history_path = ws_dir / "history.jsonl"
        with self._history_lock:
            if history_path.is_file():
                history_path.unlink()

    def open(
        self,
        workspace_id: str,
        *,
        memory_limit: str = "6GB",
        max_temp_directory_size: str = "4GB",
    ) -> Workspace:
        ws_id = _validate_workspace_id(workspace_id)
        ws_dir = self.base_dir / ws_id
        db_path = ws_dir / "shop.duckdb"
        meta_path = ws_dir / "meta.json"
        if not db_path.is_file() or not meta_path.is_file():
            raise FileNotFoundError(f"Workspace {ws_id!r} not found in {self.base_dir}")

        t0 = time.perf_counter()
        db = duckdb.connect(str(db_path), read_only=True)
        sandbox_meta: dict[str, Any] = {}
        try:
            ingest.sandbox_db(
                db,
                ws_id,
                meta=sandbox_meta,
                memory_limit=memory_limit,
                max_temp_directory_size=max_temp_directory_size,
            )
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            traps_path = ws_dir / "traps.json"
            raw_traps = json.loads(traps_path.read_text(encoding="utf-8")) if traps_path.is_file() else []
            trap_objs = [TrapWarning.from_dict(item) for item in raw_traps]
            rulebook_path = ws_dir / "rulebook.md"
            rulebook = rulebook_path.read_text(encoding="utf-8") if rulebook_path.is_file() else ""
        except Exception:
            ingest.cleanup_db(db, sandbox_meta)
            raise

        opened_ms = (time.perf_counter() - t0) * 1000.0
        return Workspace(
            workspace_id=ws_id,
            workspace_dir=ws_dir,
            db_path=db_path,
            db=db,
            meta=meta,
            traps=trap_objs,
            rulebook=rulebook,
            opened_ms=opened_ms,
            _sandbox_meta=sandbox_meta,
        )
