"""Thin, stateless FastAPI backend wrapping SheetProof's WorkspaceManager and ProofEngine."""
from __future__ import annotations

import json
import tempfile
import threading
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from . import sqlexec, workspace
from .contracts import FAST_BUDGET, SqlExecutionProof
from .engine import ProofEngine
from .llm import LLMError, LLMTimeoutError, create_engine
from .workspace import Workspace, WorkspaceManager

_DATA_EXTS = frozenset({".xlsx", ".csv", ".db", ".sqlite", ".sqlite3"})
_ALLOWED_UPLOAD_EXTS = _DATA_EXTS | {".md"}
_RULEBOOK_EXTS = frozenset({".md", ".txt"})
_CALENDAR_EXTS = frozenset({".csv"})
_CHUNK_SIZE = 65536


class SheetProofSettings(BaseSettings):
    """Runtime settings loaded from environment variables and optional `.env` file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    openai_base_url: str = ""
    openai_api_key: str = ""
    model_name: str = ""
    sheetproof_llm_backend: str = "openai"
    sheetproof_workspaces_dir: str = "workspaces"
    sheetproof_fewshot_path: str = "assets/fewshot_bank.jsonl"
    sheetproof_max_upload_mb: int = 50
    sheetproof_max_upload_bytes: int | None = None
    sheetproof_max_files_per_upload: int = 20
    sheetproof_cors_origins: str = "http://localhost:3000,http://localhost:5173,http://127.0.0.1:5173"

    @property
    def max_upload_bytes(self) -> int:
        if self.sheetproof_max_upload_bytes is not None:
            return int(self.sheetproof_max_upload_bytes)
        return int(self.sheetproof_max_upload_mb) * 1024 * 1024

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.sheetproof_cors_origins.split(",") if o.strip()]

    def is_llm_configured(self) -> bool:
        backend = self.sheetproof_llm_backend.strip().lower()
        if backend == "vllm":
            return bool(self.model_name.strip())
        return bool(self.openai_base_url.strip() and self.model_name.strip())


class AskRequest(BaseModel):
    """Request body for interactive proof Q&A."""

    question: str = Field(..., min_length=1, max_length=2000)
    as_of_date: str | None = None
    mode: Literal["fast", "thorough"] = "fast"
    question_id: str | None = Field(default=None, max_length=64)
    use_history: bool = True


class SqlRequest(BaseModel):
    """Request body for the read-only SQL Playground."""

    sql: str = Field(..., min_length=1, max_length=20000)
    timeout_s: float = Field(default=20.0, gt=0.0, le=30.0)
    max_rows: int = Field(default=2000, ge=1, le=2000)


class BuildSemanticRequest(BaseModel):
    """Request body for on-demand semantic layer build on an existing workspace."""

    build_views: bool = True
    build_debts: bool = False
    as_of_date: str | None = None


def _validate_ws_id_or_400(workspace_id: str) -> str:
    try:
        return workspace._validate_workspace_id(workspace_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _validate_iso_date_or_400(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    try:
        date.fromisoformat(cleaned)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid as_of_date {value!r}: expected YYYY-MM-DD",
        ) from exc
    return cleaned


def _sanitize_filename(filename: str | None) -> str:
    if not filename or "\x00" in filename:
        raise HTTPException(status_code=400, detail="Invalid upload filename")
    name = Path(filename.replace("\\", "/")).name.strip()
    if not name or name in (".", "..") or name.startswith("~$") or "\x00" in name:
        raise HTTPException(status_code=400, detail=f"Invalid upload filename: {filename!r}")
    return name


def _save_upload_stream(upload: UploadFile, dest: Path, remaining_bytes: int) -> int:
    written = 0
    dest.parent.mkdir(parents=True, exist_ok=True)
    with open(dest, "wb") as out:
        while True:
            chunk = upload.file.read(_CHUNK_SIZE)
            if not chunk:
                break
            written += len(chunk)
            if written > remaining_bytes:
                raise HTTPException(
                    status_code=413,
                    detail="Uploaded files exceed the maximum allowed size",
                )
            out.write(chunk)
    return written


def _read_upload_utf8(upload: UploadFile, remaining_bytes: int) -> tuple[str, int]:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = upload.file.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > remaining_bytes:
            raise HTTPException(
                status_code=413,
                detail="Uploaded files exceed the maximum allowed size",
            )
        chunks.append(chunk)
    try:
        return b"".join(chunks).decode("utf-8"), total
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="Rulebook file must be valid UTF-8") from exc


def _serialize_workspace(ws: Workspace) -> dict[str, Any]:
    semantic = ws.meta.get("semantic_layer") or {"has_views": False, "has_debts": False}
    return {
        "workspace_id": ws.workspace_id,
        "meta": ws.meta,
        "traps": [t.to_dict() for t in ws.traps],
        "rulebook": ws.rulebook,
        "semantic_layer": semantic,
        "opened_ms": round(ws.opened_ms, 2),
    }


def _summarize_workspace(mgr: WorkspaceManager, ws_id: str) -> dict[str, Any]:
    ws_dir = mgr.workspace_dir(ws_id)
    meta = json.loads((ws_dir / "meta.json").read_text(encoding="utf-8"))
    traps_path = ws_dir / "traps.json"
    raw_traps = json.loads(traps_path.read_text(encoding="utf-8")) if traps_path.is_file() else []
    high_count = sum(1 for t in raw_traps if isinstance(t, dict) and t.get("severity") == "high")
    return {
        "workspace_id": ws_id,
        "table_count": len(meta.get("tables") or []),
        "trap_count": len(raw_traps),
        "high_trap_count": high_count,
        "has_rulebook": bool(meta.get("has_rulebook")),
        "semantic_layer": meta.get("semantic_layer") or {"has_views": False, "has_debts": False},
    }


def create_app(
    *,
    settings: SheetProofSettings | None = None,
    workspace_manager: WorkspaceManager | None = None,
    engine: Any | None = None,
    proof_engine: ProofEngine | None = None,
) -> FastAPI:
    """Build a stateless SheetProof FastAPI application."""
    cfg = settings if settings is not None else SheetProofSettings()
    mgr = workspace_manager if workspace_manager is not None else WorkspaceManager(cfg.sheetproof_workspaces_dir)

    fewshot_candidate = Path(cfg.sheetproof_fewshot_path)
    fewshot_path: Path | None = fewshot_candidate if fewshot_candidate.is_file() else None

    state_lock = threading.Lock()
    state: dict[str, Any] = {
        "engine": engine,
        "proof_engine": proof_engine
        if proof_engine is not None
        else ProofEngine(engine=engine, fewshot_path=fewshot_path),
    }

    def _get_llm_engine() -> Any:
        with state_lock:
            if state["engine"] is not None:
                return state["engine"]
            if not cfg.is_llm_configured():
                raise HTTPException(
                    status_code=503,
                    detail=(
                        "LLM provider is not configured. Set OPENAI_BASE_URL and MODEL_NAME "
                        "(and OPENAI_API_KEY if required) in .env."
                    ),
                )
            backend = cfg.sheetproof_llm_backend.strip().lower()
            if backend == "vllm":
                eng = create_engine("vllm", model=cfg.model_name.strip())
            else:
                eng = create_engine(
                    backend,
                    base_url=cfg.openai_base_url.strip(),
                    api_key=cfg.openai_api_key.strip() or None,
                    model=cfg.model_name.strip(),
                )
            state["engine"] = eng
            state["proof_engine"].engine = eng
            return eng

    def _get_proof_engine(*, require_llm: bool) -> ProofEngine:
        if require_llm:
            eng = _get_llm_engine()
            with state_lock:
                pe: ProofEngine = state["proof_engine"]
                if pe.engine is None:
                    pe.engine = eng
                return pe
        with state_lock:
            return state["proof_engine"]

    def _invalidate_workspace_cache(ws_id: str) -> None:
        with state_lock:
            pe: ProofEngine = state["proof_engine"]
            pe._known_cache.pop(ws_id, None)

    app = FastAPI(title="SheetProof API", version="0.1.0")
    # FastAPI 0.136+ ignores openapi_version kwarg in __init__; assign attribute for Swagger /docs Choose File UI.
    app.openapi_version = "3.0.3"

    @app.exception_handler(LLMTimeoutError)
    def _handle_llm_timeout(_request: Any, exc: LLMTimeoutError) -> JSONResponse:
        return JSONResponse(status_code=504, content={"detail": str(exc)})

    @app.exception_handler(LLMError)
    def _handle_llm_error(_request: Any, exc: LLMError) -> JSONResponse:
        return JSONResponse(status_code=502, content={"detail": str(exc)})
    if cfg.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=cfg.cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        with state_lock:
            has_injected = state["engine"] is not None
        llm_configured = has_injected or cfg.is_llm_configured()
        return {
            "status": "ok",
            "service": "sheetproof-api",
            "llm_configured": llm_configured,
            "llm_backend": cfg.sheetproof_llm_backend.strip().lower(),
            "model_name": cfg.model_name.strip() or None,
            "workspaces_count": len(mgr.list_workspaces()),
            "fast_budget": FAST_BUDGET.to_dict(),
        }

    @app.get("/api/workspaces")
    def list_workspaces() -> dict[str, Any]:
        items = [_summarize_workspace(mgr, ws_id) for ws_id in mgr.list_workspaces()]
        return {"workspaces": items}

    @app.post("/api/workspaces", status_code=201)
    def create_workspace(
        files: list[UploadFile] = File(...),
        workspace_id: str | None = Form(default=None),
        rulebook_file: UploadFile | None = File(default=None),
        rulebook_text: str | None = Form(default=None),
        calendar_file: UploadFile | None = File(default=None),
        overwrite: bool = Form(default=False),
        build_views: bool = Form(default=False),
        build_debts: bool = Form(default=False),
        as_of_date: str | None = Form(default=None),
    ) -> dict[str, Any]:
        if not files:
            raise HTTPException(status_code=400, detail="At least one data file is required")
        if len(files) > cfg.sheetproof_max_files_per_upload:
            raise HTTPException(
                status_code=400,
                detail=f"Too many files (max {cfg.sheetproof_max_files_per_upload})",
            )

        ws_id = (
            _validate_ws_id_or_400(workspace_id)
            if (workspace_id is not None and workspace_id.strip())
            else f"ws_{uuid.uuid4().hex[:8]}"
        )
        resolved_date = _validate_iso_date_or_400(as_of_date)

        has_rb_file = rulebook_file is not None and bool(rulebook_file.filename)
        has_rb_text = rulebook_text is not None and bool(rulebook_text)
        if has_rb_file and has_rb_text:
            raise HTTPException(
                status_code=400,
                detail="Provide either rulebook_file or rulebook_text, not both",
            )

        # Fail fast before writing files when semantic view building needs an unconfigured LLM.
        llm_engine = _get_llm_engine() if build_views else None

        remaining = cfg.max_upload_bytes
        if remaining <= 0:
            raise HTTPException(status_code=413, detail="Upload size limit is set to 0 bytes")

        with tempfile.TemporaryDirectory(prefix="sheetproof_upload_") as tmp:
            tmp_dir = Path(tmp)
            data_dir = tmp_dir / "data"
            data_dir.mkdir(parents=True, exist_ok=True)
            saved_data_paths: list[Path] = []
            used_names: set[str] = set()
            has_tabular = False
            dup_idx = 0

            for upload in files:
                safe_name = _sanitize_filename(upload.filename)
                ext = Path(safe_name).suffix.lower()
                if ext not in _ALLOWED_UPLOAD_EXTS:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Unsupported file extension {ext!r} for {safe_name!r}",
                    )
                if ext in _DATA_EXTS:
                    has_tabular = True
                target_name = safe_name.lower()
                if target_name in used_names:
                    dup_idx += 1
                    dest = data_dir / f"dup_{dup_idx}" / safe_name
                else:
                    used_names.add(target_name)
                    dest = data_dir / safe_name
                written = _save_upload_stream(upload, dest, remaining)
                remaining -= written
                saved_data_paths.append(dest)

            if not has_tabular:
                raise HTTPException(
                    status_code=400,
                    detail="At least one tabular file (.xlsx, .csv, .db, .sqlite, .sqlite3) is required",
                )

            resolved_rulebook: str | None = None
            if has_rb_file and rulebook_file is not None:
                rb_name = _sanitize_filename(rulebook_file.filename)
                rb_ext = Path(rb_name).suffix.lower()
                if rb_ext not in _RULEBOOK_EXTS:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Unsupported rulebook extension {rb_ext!r}; allowed: .md, .txt",
                    )
                resolved_rulebook, rb_bytes = _read_upload_utf8(rulebook_file, remaining)
                remaining -= rb_bytes
            elif rulebook_text is not None and rulebook_text != "":
                rb_bytes = len(rulebook_text.encode("utf-8"))
                if rb_bytes > remaining:
                    raise HTTPException(
                        status_code=413,
                        detail="Uploaded files exceed the maximum allowed size",
                    )
                resolved_rulebook = rulebook_text
                remaining -= rb_bytes

            saved_cal_path: Path | None = None
            if calendar_file is not None and calendar_file.filename:
                cal_name = _sanitize_filename(calendar_file.filename)
                cal_ext = Path(cal_name).suffix.lower()
                if cal_ext not in _CALENDAR_EXTS:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Unsupported calendar extension {cal_ext!r}; allowed: .csv",
                    )
                saved_cal_path = tmp_dir / "calendar.csv"
                cal_bytes = _save_upload_stream(calendar_file, saved_cal_path, remaining)
                remaining -= cal_bytes

            try:
                if overwrite:
                    _invalidate_workspace_cache(ws_id)
                with mgr.create(
                    ws_id,
                    saved_data_paths,
                    rulebook_text=resolved_rulebook,
                    calendar_path=saved_cal_path,
                    engine=llm_engine,
                    build_views=build_views,
                    build_debts=build_debts,
                    as_of_date=resolved_date,
                    overwrite=overwrite,
                ) as ws:
                    return _serialize_workspace(ws)
            except FileExistsError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/workspaces/{workspace_id}")
    def get_workspace(workspace_id: str) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id)
        try:
            with mgr.open(ws_id) as ws:
                return _serialize_workspace(ws)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc

    @app.delete("/api/workspaces/{workspace_id}")
    def delete_workspace(workspace_id: str) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id)
        deleted = mgr.delete(ws_id)
        if not deleted:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found")
        _invalidate_workspace_cache(ws_id)
        return {"workspace_id": ws_id, "deleted": True}

    @app.post("/api/workspaces/{workspace_id}/build-semantic")
    def build_workspace_semantic(workspace_id: str, body: BuildSemanticRequest) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id)
        if not body.build_views and not body.build_debts:
            raise HTTPException(
                status_code=400,
                detail="Select at least one of build_views or build_debts",
            )
        resolved_date = _validate_iso_date_or_400(body.as_of_date)
        if not mgr.exists(ws_id):
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found")
        llm_engine = _get_llm_engine()
        try:
            with mgr.build_semantic(
                ws_id,
                engine=llm_engine,
                build_views=body.build_views,
                build_debts=body.build_debts,
                as_of_date=resolved_date,
            ) as ws:
                _invalidate_workspace_cache(ws_id)
                return _serialize_workspace(ws)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc

    @app.get("/api/workspaces/{workspace_id}/history")
    def get_workspace_history(workspace_id: str) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id)
        try:
            turns = mgr.read_history(ws_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc
        return {"workspace_id": ws_id, "turns": turns}

    @app.delete("/api/workspaces/{workspace_id}/history")
    def clear_workspace_history(workspace_id: str) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id)
        try:
            mgr.clear_history(ws_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc
        return {"workspace_id": ws_id, "deleted": True}

    @app.post("/api/workspaces/{workspace_id}/ask")
    def ask_workspace(workspace_id: str, body: AskRequest) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id)
        question = body.question.strip()
        if not question:
            raise HTTPException(status_code=400, detail="Question must not be empty")
        resolved_date = _validate_iso_date_or_400(body.as_of_date)
        if not mgr.exists(ws_id):
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found")
        pe = _get_proof_engine(require_llm=True)
        try:
            recent_history = mgr.read_history(ws_id)[-3:] if body.use_history else None
            with mgr.open(ws_id) as ws:
                resp = pe.ask(
                    ws,
                    question,
                    as_of_date=resolved_date,
                    mode=body.mode,
                    question_id=body.question_id,
                    history=recent_history,
                )
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc
        payload = resp.to_dict()
        mgr.append_history(
            ws_id,
            {
                "id": resp.question_id,
                "created_at": datetime.now(timezone.utc).isoformat(),
                "question": question,
                "resolved_question": resp.resolved_question,
                "mode": body.mode,
                "as_of_date": resp.as_of_date,
                "response": payload,
            },
        )
        return payload

    @app.post("/api/workspaces/{workspace_id}/sql")
    def run_sql_playground(workspace_id: str, body: SqlRequest) -> Any:
        ws_id = _validate_ws_id_or_400(workspace_id)
        if not mgr.exists(ws_id):
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found")

        # Explicitly enforce Guard 2 before execution to return HTTP 400 cleanly.
        try:
            sqlexec.validate_readonly_sql(body.sql, allow_from_first=False)
        except ValueError as exc:
            proof = SqlExecutionProof(sql=body.sql.strip(), error=str(exc), elapsed_ms=0.0)
            return JSONResponse(
                status_code=400,
                content={"detail": str(exc), "proof": proof.to_dict()},
            )

        pe = _get_proof_engine(require_llm=False)
        try:
            with mgr.open(ws_id) as ws:
                proof = pe.run_custom_sql(
                    ws,
                    body.sql,
                    timeout=body.timeout_s,
                    max_rows=body.max_rows,
                )
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc
        return proof.to_dict()

    return app


app = create_app()
