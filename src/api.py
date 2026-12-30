"""Thin, stateless FastAPI backend wrapping SheetProof's WorkspaceManager and ProofEngine."""
from __future__ import annotations

import asyncio
import base64
import hmac
import json
import logging
import re
import tempfile
import threading
import time
import uuid
from collections.abc import Iterable
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, Literal

import requests
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from . import sqlexec, store, workspace
from .contracts import FAST_BUDGET, SqlExecutionProof
from .engine import ProofEngine
from .llm import LLMError, LLMTimeoutError, create_engine
from .workspace import Workspace, WorkspaceManager

_DATA_EXTS = frozenset({".xlsx", ".csv", ".db", ".sqlite", ".sqlite3"})
_ALLOWED_UPLOAD_EXTS = _DATA_EXTS | {".md"}
_RULEBOOK_EXTS = frozenset({".md", ".txt"})
_CALENDAR_EXTS = frozenset({".csv"})
_AUDIO_EXT_TO_MIME: dict[str, str] = {
    ".webm": "audio/webm",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".mp4": "audio/mp4",
    ".m4a": "audio/mp4",
    ".mp3": "audio/mpeg",
}
_AUDIO_MIME_ALIASES: dict[str, str] = {
    "audio/webm": "audio/webm",
    "audio/ogg": "audio/ogg",
    "audio/wav": "audio/wav",
    "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav",
    "audio/mp4": "audio/mp4",
    "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4",
    "audio/mpeg": "audio/mpeg",
    "audio/mp3": "audio/mpeg",
}
_CHUNK_SIZE = 65536
_SECRET_TOKEN_RE = re.compile(r"\b(?:AIza[0-9A-Za-z_-]{16,}|sk-[0-9A-Za-z_-]{16,})\b")
_BEARER_HEADER_RE = re.compile(r"(?i)\b(bearer\s+)[A-Za-z0-9._~+/-]+=*")
_API_KEY_PARAM_RE = re.compile(r"(?i)\b((?:api_?key|access_?token|key)\s*[=:]\s*)[^\s&\"',;]+")
logger = logging.getLogger("sheetproof.api")


def _redact_api_keys(text: str) -> str:
    """Redact common API key, Bearer token, and query-param secret shapes using regex only."""
    redacted = _SECRET_TOKEN_RE.sub("***", str(text or ""))
    redacted = _BEARER_HEADER_RE.sub(r"\1***", redacted)
    return _API_KEY_PARAM_RE.sub(r"\1***", redacted)


def _contains_configured_secret(text: str, secrets: Iterable[str] = ()) -> bool:
    """Return True if any configured secret value appears verbatim in `text`."""
    haystack = str(text or "")
    for secret in secrets:
        cleaned = (secret or "").strip()
        if cleaned and cleaned in haystack:
            return True
    return False


def _mask_secrets(text: str, secrets: Iterable[str] = ()) -> str:
    """Redact configured secrets and common provider API key shapes from HTTP error strings."""
    masked = str(text or "")
    for secret in secrets:
        cleaned = (secret or "").strip()
        if cleaned:
            masked = masked.replace(cleaned, "***")
    return _redact_api_keys(masked)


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
    transcribe_model: str = "models/gemini-transcribe-1"
    sheetproof_llm_backend: str = "openai"
    sheetproof_workspaces_dir: str = "workspaces"
    sheetproof_fewshot_path: str = "assets/fewshot_bank.jsonl"
    sheetproof_max_upload_mb: int = 50
    sheetproof_max_upload_bytes: int | None = None
    sheetproof_max_audio_mb: int = 8
    sheetproof_max_audio_bytes: int | None = None
    sheetproof_max_files_per_upload: int = 20
    sheetproof_cors_origins: str = "http://localhost:3000,http://localhost:5173,http://127.0.0.1:5173"
    sheetproof_api_token: str = ""

    @property
    def max_upload_bytes(self) -> int:
        if self.sheetproof_max_upload_bytes is not None:
            return int(self.sheetproof_max_upload_bytes)
        return int(self.sheetproof_max_upload_mb) * 1024 * 1024

    @property
    def max_audio_bytes(self) -> int:
        if self.sheetproof_max_audio_bytes is not None:
            return int(self.sheetproof_max_audio_bytes)
        return int(self.sheetproof_max_audio_mb) * 1024 * 1024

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
    conversation_id: str | None = Field(default=None, max_length=64)


class CreateConversationRequest(BaseModel):
    """Request body for creating a new conversation thread in a workspace."""

    title: str = Field(default="", max_length=120)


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


class RenameWorkspaceRequest(BaseModel):
    """Request body for updating a workspace's human-readable display name."""

    display_name: str = Field(..., min_length=1, max_length=80)


def _validate_ws_id_or_400(workspace_id: str, mgr: WorkspaceManager | None = None) -> str:
    try:
        ws_id = workspace._validate_workspace_id(workspace_id)
        if mgr is not None:
            mgr.workspace_dir(ws_id)
        return ws_id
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


def _normalize_audio_mime(filename: str | None, content_type: str | None) -> str:
    """Validate audio extension/MIME and strip codec parameters (e.g. audio/webm;codecs=opus -> audio/webm)."""
    ext = Path(filename.replace("\\", "/")).suffix.lower() if filename else ""
    raw_mime = (content_type or "").split(";", 1)[0].strip().lower()
    if raw_mime in _AUDIO_MIME_ALIASES:
        return _AUDIO_MIME_ALIASES[raw_mime]
    if ext in _AUDIO_EXT_TO_MIME:
        return _AUDIO_EXT_TO_MIME[ext]
    raise HTTPException(
        status_code=400,
        detail=(
            f"Unsupported audio format ({filename or content_type or 'unknown'}). "
            "Allowed: .webm, .ogg, .wav, .mp4, .m4a, .mp3."
        ),
    )


def _read_upload_bytes_in_memory(upload: UploadFile, max_bytes: int) -> bytes:
    """Stream uploaded audio strictly in memory (never written to disk)."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = upload.file.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"File âm thanh vượt giới hạn tối đa ({max_bytes // (1024 * 1024) or 1} MB).",
            )
        chunks.append(chunk)
    if total == 0:
        raise HTTPException(status_code=400, detail="File âm thanh rỗng.")
    return b"".join(chunks)


def _build_transcribe_context(mgr: WorkspaceManager, ws_id: str) -> str:
    """Extract a concise (<400 char) list of table/column names for Vietnamese STT disambiguation."""
    ws_dir = mgr.workspace_dir(ws_id)
    meta_path = (ws_dir / "meta.json").resolve()
    if not meta_path.is_relative_to(ws_dir) or not meta_path.is_file():
        return ""
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
    except Exception:
        return ""
    tables: list[str] = []
    cols: list[str] = []
    seen_cols: set[str] = set()
    for tbl in meta.get("tables") or []:
        tname = str(tbl.get("name") or "")
        if not tname or tname.endswith("__excluded") or tname.lower() == "calendar":
            continue
        if len(tables) < 6:
            tables.append(tname)
        for col in tbl.get("columns") or []:
            cname = str(col[0] if isinstance(col, (list, tuple)) and col else (col.get("name") if isinstance(col, dict) else ""))
            if not cname or cname.startswith("_") or cname in seen_cols:
                continue
            seen_cols.add(cname)
            if len(cols) < 25:
                cols.append(cname)
    parts: list[str] = []
    if tables:
        parts.append("Bảng: " + ", ".join(tables))
    if cols:
        parts.append("Cột: " + ", ".join(cols))
    text = "; ".join(parts)
    return text[:397].rstrip() + "…" if len(text) > 400 else text


def _extract_gemini_transcript(data: dict[str, Any]) -> str:
    cands = data.get("candidates")
    if not isinstance(cands, list) or not cands:
        return ""
    first = cands[0] if isinstance(cands[0], dict) else {}
    raw_content = first.get("content")
    content = raw_content if isinstance(raw_content, dict) else {}
    parts = content.get("parts")
    if not isinstance(parts, list):
        return ""
    texts = [str(p.get("text") or "") for p in parts if isinstance(p, dict) and p.get("text")]
    out = " ".join(t.strip() for t in texts if t.strip()).strip()
    if len(out) >= 2 and out[0] == out[-1] and out[0] in ('"', "'"):
        out = out[1:-1].strip()
    return out


def _serialize_workspace(ws: Workspace) -> dict[str, Any]:
    semantic = ws.meta.get("semantic_layer") or {"has_views": False, "has_debts": False}
    return {
        "workspace_id": ws.workspace_id,
        "display_name": ws.meta.get("display_name") or None,
        "meta": ws.meta,
        "traps": [t.to_dict() for t in ws.traps],
        "rulebook": ws.rulebook,
        "semantic_layer": semantic,
        "opened_ms": round(ws.opened_ms, 2),
    }


def _validate_conv_id_or_400(conv_id: str) -> str:
    try:
        return store.validate_conversation_id(conv_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _resolve_conversation_id(mgr: WorkspaceManager, ws_id: str, conv_id: str | None) -> str:
    if conv_id is None or not conv_id.strip():
        return str(mgr.get_or_create_default_conversation(ws_id)["id"])
    clean_cid = _validate_conv_id_or_400(conv_id)
    conv = mgr.get_conversation(clean_cid)
    if conv is None or conv.get("workspace_id") != ws_id:
        raise HTTPException(status_code=404, detail=f"Conversation {clean_cid!r} not found in workspace {ws_id!r}")
    return clean_cid


def _summarize_workspace(mgr: WorkspaceManager, ws_id: str) -> dict[str, Any]:
    return mgr.get_workspace_summary(ws_id)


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
    configured_token = cfg.sheetproof_api_token.strip()

    def _masked(text: str) -> str:
        return _mask_secrets(text, (cfg.openai_api_key, cfg.sheetproof_api_token))

    def _safe_log_detail(text: str) -> str:
        # Regex-redact first and check configured secrets via bool only so secret values never flow into log text.
        redacted = _redact_api_keys(text)
        if _contains_configured_secret(redacted, (cfg.openai_api_key, cfg.sheetproof_api_token)):
            return "[redacted sensitive error detail]"
        return redacted

    @app.exception_handler(LLMTimeoutError)
    def _handle_llm_timeout(_request: Any, exc: LLMTimeoutError) -> JSONResponse:
        detail = _masked(str(exc))
        logger.warning(
            json.dumps(
                {
                    "event": "llm_timeout",
                    "error_type": type(exc).__name__,
                    "detail": _safe_log_detail(str(exc)),
                }
            )
        )
        return JSONResponse(status_code=504, content={"detail": detail})

    @app.exception_handler(LLMError)
    def _handle_llm_error(_request: Any, exc: LLMError) -> JSONResponse:
        detail = _masked(str(exc))
        logger.error(
            json.dumps(
                {
                    "event": "llm_error",
                    "error_type": type(exc).__name__,
                    "detail": _safe_log_detail(str(exc)),
                }
            )
        )
        return JSONResponse(status_code=502, content={"detail": detail})

    # Starlette executes middlewares LIFO (last added = outermost).
    # Register auth first (innermost), structured logging second, and CORSMiddleware LAST (outermost)
    # so OPTIONS preflights AND 401 auth rejections both carry proper CORS headers.
    @app.middleware("http")
    async def _bearer_auth_middleware(request: Request, call_next: Any):
        if (
            configured_token
            and request.url.path.startswith("/api/")
            and request.url.path != "/api/health"
            and request.method.upper() != "OPTIONS"
        ):
            auth_header = request.headers.get("authorization", "")
            scheme, _, provided = auth_header.partition(" ")
            if scheme.lower() != "bearer" or not provided or not hmac.compare_digest(
                provided.strip(), configured_token
            ):
                return JSONResponse(
                    status_code=401,
                    content={"detail": "Invalid or missing bearer token"},
                    headers={"WWW-Authenticate": "Bearer"},
                )
        return await call_next(request)

    @app.middleware("http")
    async def _request_logging_middleware(request: Request, call_next: Any):
        t0 = time.perf_counter()
        status_code = 500
        try:
            response = await call_next(request)
            status_code = response.status_code
            return response
        finally:
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            logger.info(
                json.dumps(
                    {
                        "event": "http_request",
                        "method": request.method,
                        "path": request.url.path,
                        "status": status_code,
                        "elapsed_ms": elapsed_ms,
                    }
                )
            )

    if cfg.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=cfg.cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
            expose_headers=["X-Conversation-Id"],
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
            "auth_required": bool(configured_token),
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
            _validate_ws_id_or_400(workspace_id, mgr)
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
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        try:
            with mgr.open(ws_id) as ws:
                return _serialize_workspace(ws)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc

    @app.patch("/api/workspaces/{workspace_id}")
    def rename_workspace(workspace_id: str, body: RenameWorkspaceRequest) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        try:
            mgr.rename(ws_id, body.display_name)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc
        return _summarize_workspace(mgr, ws_id)

    @app.delete("/api/workspaces/{workspace_id}")
    def delete_workspace(workspace_id: str) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        deleted = mgr.delete(ws_id)
        if not deleted:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found")
        _invalidate_workspace_cache(ws_id)
        return {"workspace_id": ws_id, "deleted": True}

    @app.post("/api/workspaces/{workspace_id}/build-semantic")
    def build_workspace_semantic(workspace_id: str, body: BuildSemanticRequest) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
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
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        try:
            turns = mgr.read_history(ws_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc
        return {"workspace_id": ws_id, "turns": turns}

    @app.delete("/api/workspaces/{workspace_id}/history")
    def clear_workspace_history(workspace_id: str) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        try:
            mgr.clear_history(ws_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc
        return {"workspace_id": ws_id, "deleted": True}

    @app.get("/api/workspaces/{workspace_id}/conversations")
    def list_conversations(workspace_id: str) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        try:
            items = mgr.list_conversations(ws_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc
        return {"workspace_id": ws_id, "conversations": items}

    @app.post("/api/workspaces/{workspace_id}/conversations", status_code=201)
    def create_conversation(workspace_id: str, body: CreateConversationRequest | None = None) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        title = body.title if body is not None else ""
        try:
            return mgr.create_conversation(ws_id, title=title)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found") from exc

    @app.get("/api/conversations/{conv_id}/messages")
    def list_conversation_messages(conv_id: str) -> dict[str, Any]:
        clean_cid = _validate_conv_id_or_400(conv_id)
        conv = mgr.get_conversation(clean_cid)
        if conv is None:
            raise HTTPException(status_code=404, detail=f"Conversation {clean_cid!r} not found")
        return {
            "conversation": conv,
            "messages": mgr.list_messages(clean_cid),
        }

    @app.delete("/api/conversations/{conv_id}")
    def delete_conversation(conv_id: str) -> dict[str, Any]:
        clean_cid = _validate_conv_id_or_400(conv_id)
        deleted = mgr.delete_conversation(clean_cid)
        if not deleted:
            raise HTTPException(status_code=404, detail=f"Conversation {clean_cid!r} not found")
        return {"conversation_id": clean_cid, "deleted": True}

    @app.post("/api/workspaces/{workspace_id}/ask")
    def ask_workspace(workspace_id: str, body: AskRequest) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        question = body.question.strip()
        if not question:
            raise HTTPException(status_code=400, detail="Question must not be empty")
        resolved_date = _validate_iso_date_or_400(body.as_of_date)
        if not mgr.exists(ws_id):
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found")
        conv_id = _resolve_conversation_id(mgr, ws_id, body.conversation_id)
        pe = _get_proof_engine(require_llm=True)
        try:
            recent_history = (
                mgr.read_history(ws_id, conversation_id=conv_id)[-3:]
                if body.use_history
                else None
            )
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
                "created_at": datetime.now(UTC).isoformat(),
                "question": question,
                "resolved_question": resp.resolved_question,
                "mode": body.mode,
                "as_of_date": resp.as_of_date,
                "response": payload,
            },
            conversation_id=conv_id,
        )
        return payload

    @app.post("/api/workspaces/{workspace_id}/ask/stream")
    async def ask_workspace_stream(
        workspace_id: str,
        body: AskRequest,
        request: Request,
    ) -> StreamingResponse:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        question = body.question.strip()
        if not question:
            raise HTTPException(status_code=400, detail="Question must not be empty")
        resolved_date = _validate_iso_date_or_400(body.as_of_date)
        if not mgr.exists(ws_id):
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found")
        conv_id = _resolve_conversation_id(mgr, ws_id, body.conversation_id)
        pe = _get_proof_engine(require_llm=True)
        recent_history = (
            mgr.read_history(ws_id, conversation_id=conv_id)[-3:]
            if body.use_history
            else None
        )

        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[tuple[str, dict[str, Any]] | None] = asyncio.Queue()
        cancel_event = threading.Event()

        def _push(item: tuple[str, dict[str, Any]] | None) -> None:
            try:
                loop.call_soon_threadsafe(queue.put_nowait, item)
            except RuntimeError:
                pass

        def _worker() -> None:
            try:
                with mgr.open(ws_id) as ws:
                    for ev in pe.ask_stream(
                        ws,
                        question,
                        as_of_date=resolved_date,
                        mode=body.mode,
                        question_id=body.question_id,
                        history=recent_history,
                        cancel_event=cancel_event,
                    ):
                        if cancel_event.is_set():
                            break
                        event_name = str(ev.get("event") or "message")
                        raw_data = ev.get("data")
                        data: dict[str, Any] = raw_data if isinstance(raw_data, dict) else {}
                        if event_name == "final" and not cancel_event.is_set():
                            mgr.append_history(
                                ws_id,
                                {
                                    "id": str(data.get("question_id") or body.question_id or f"q_{uuid.uuid4().hex[:8]}"),
                                    "created_at": datetime.now(UTC).isoformat(),
                                    "question": question,
                                    "resolved_question": data.get("resolved_question"),
                                    "mode": body.mode,
                                    "as_of_date": data.get("as_of_date"),
                                    "response": data,
                                },
                                conversation_id=conv_id,
                            )
                        _push((event_name, data))
            except Exception as exc:
                safe_detail = _masked(str(exc))
                logger.error(
                    json.dumps(
                        {
                            "event": "sse_error",
                            "workspace_id": ws_id,
                            "error_type": type(exc).__name__,
                            "detail": _safe_log_detail(str(exc)),
                        }
                    )
                )
                if not cancel_event.is_set():
                    _push(
                        (
                            "error",
                            {"code": "internal_error", "detail": safe_detail, "status_code": 500},
                        )
                    )
            finally:
                _push(None)

        thread = threading.Thread(target=_worker, name=f"sp-sse-{ws_id}", daemon=True)
        thread.start()

        async def _event_stream():
            try:
                while True:
                    try:
                        item = await asyncio.wait_for(queue.get(), timeout=0.5)
                    except TimeoutError:
                        if await request.is_disconnected():
                            cancel_event.set()
                            break
                        continue
                    if item is None:
                        break
                    event_name, data = item
                    payload = json.dumps(data, ensure_ascii=False, allow_nan=False)
                    yield f"event: {event_name}\ndata: {payload}\n\n"
            finally:
                cancel_event.set()

        return StreamingResponse(
            _event_stream(),
            media_type="text/event-stream; charset=utf-8",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
                "X-Conversation-Id": conv_id,
            },
        )

    @app.post("/api/workspaces/{workspace_id}/transcribe")
    def transcribe_audio(workspace_id: str, audio: UploadFile = File(...)) -> dict[str, Any]:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        if not mgr.exists(ws_id):
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found")
        api_key = cfg.openai_api_key.strip()
        if not api_key:
            raise HTTPException(
                status_code=503,
                detail="Chưa cấu hình OPENAI_API_KEY để sử dụng tính năng chuyển giọng nói thành văn bản.",
            )
        clean_mime = _normalize_audio_mime(audio.filename, audio.content_type)
        audio_bytes = _read_upload_bytes_in_memory(audio, cfg.max_audio_bytes)

        raw_model = cfg.transcribe_model.strip() or "models/gemini-transcribe-1"
        model = raw_model if raw_model.startswith("models/") else f"models/{raw_model}"
        endpoint = f"https://generativelanguage.googleapis.com/v1beta/{model}:generateContent"

        schema_ctx = _build_transcribe_context(mgr, ws_id)
        instruction = (
            "Phiên âm chính xác câu hỏi bán lẻ tiếng Việt trong đoạn âm thanh sau. "
            "Chỉ trả về đúng nội dung đã nói, không giải thích, không thêm dấu ngoặc kép. "
            "Nếu đoạn âm thanh im lặng hoặc không có giọng nói, trả về chuỗi rỗng."
        )
        if schema_ctx:
            instruction += f"\nNgữ cảnh tên bảng/cột gợi ý (chỉ để viết đúng chính tả): {schema_ctx}"

        payload: dict[str, Any] = {
            "contents": [
                {
                    "parts": [
                        {"text": instruction},
                        {
                            "inlineData": {
                                "mimeType": clean_mime,
                                "data": base64.b64encode(audio_bytes).decode("ascii"),
                            }
                        },
                    ]
                }
            ],
            "generationConfig": {"temperature": 0.0, "maxOutputTokens": 256},
        }
        try:
            resp = requests.post(
                endpoint,
                headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                json=payload,
                timeout=30.0,
            )
        except (requests.Timeout, TimeoutError) as exc:
            raise HTTPException(
                status_code=504,
                detail="Quá thời gian chờ khi chuyển giọng nói thành văn bản.",
            ) from exc
        except requests.RequestException as exc:
            raise HTTPException(
                status_code=502,
                detail=f"Lỗi kết nối máy chủ phiên âm Gemini: {type(exc).__name__}.",
            ) from exc

        if resp.status_code >= 400:
            body_preview = (getattr(resp, "text", "") or "").replace(api_key, "***")[:240]
            raise HTTPException(
                status_code=502,
                detail=f"Máy chủ phiên âm Gemini trả lỗi HTTP {resp.status_code}: {body_preview}",
            )
        try:
            data = resp.json()
        except ValueError as exc:
            raise HTTPException(
                status_code=502,
                detail="Phản hồi không hợp lệ từ máy chủ phiên âm Gemini.",
            ) from exc

        text = _extract_gemini_transcript(data if isinstance(data, dict) else {})
        return {"text": text, "model": model}

    @app.post("/api/workspaces/{workspace_id}/sql")
    def run_sql_playground(workspace_id: str, body: SqlRequest) -> Any:
        ws_id = _validate_ws_id_or_400(workspace_id, mgr)
        if not mgr.exists(ws_id):
            raise HTTPException(status_code=404, detail=f"Workspace {ws_id!r} not found")

        # Explicitly enforce Guard 2 before execution to return HTTP 400 cleanly.
        try:
            sqlexec.validate_readonly_sql(body.sql, allow_from_first=False)
        except sqlexec.ReadOnlySqlError as exc:
            reason = exc.reason
            proof = SqlExecutionProof(sql=body.sql.strip(), error=reason, elapsed_ms=0.0)
            return JSONResponse(
                status_code=400,
                content={"detail": reason, "proof": proof.to_dict()},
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
