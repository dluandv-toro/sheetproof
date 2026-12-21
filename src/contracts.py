"""Structured data contracts and Guard 1 inference budgets for SheetProof."""
from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from typing import Any

TRAP_SEVERITIES = ("info", "warning", "high")
TRAP_SCOPES = ("workspace", "view", "query", "answer")
RESPONSE_STATUSES = ("answered", "abstain", "unanswerable", "error")
ABSTAIN_REASONS = ("conflicting", "empty_result", "insufficient_samples", "timeout")


def _json_safe(value: Any) -> Any:
    """Recursively convert DuckDB/Python objects into strictly JSON-safe primitives."""
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return None if not math.isfinite(value) else value
    if isinstance(value, Decimal):
        if not value.is_finite():
            return None
        f = float(value)
        if not math.isfinite(f):
            return None
        return int(f) if f.is_integer() else f
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (bytes, bytearray)):
        return bytes(value).decode("utf-8", errors="replace")
    if isinstance(value, dict):
        return {str(k): _json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(v) for v in value]
    if hasattr(value, "item") and callable(value.item):
        try:
            return _json_safe(value.item())
        except Exception:
            pass
    return str(value)


@dataclass(frozen=True)
class InferenceBudget:
    """Hard latency and LLM call caps enforcing Guard 1."""

    mode: str
    wave1_samples: int
    wave2_samples: int
    max_llm_calls: int
    max_repairs: int
    call_timeout_s: float
    total_timeout_s: float

    def __post_init__(self) -> None:
        if self.mode not in ("fast", "thorough"):
            raise ValueError(f"Invalid budget mode: {self.mode!r}")
        if self.wave1_samples < 1:
            raise ValueError(f"wave1_samples must be >= 1, got {self.wave1_samples}")
        if self.wave2_samples < 0:
            raise ValueError(f"wave2_samples must be >= 0, got {self.wave2_samples}")
        if self.max_llm_calls < self.wave1_samples:
            raise ValueError(
                f"max_llm_calls ({self.max_llm_calls}) must be >= wave1_samples ({self.wave1_samples})"
            )
        if self.max_repairs < 0:
            raise ValueError(f"max_repairs must be >= 0, got {self.max_repairs}")
        if self.call_timeout_s <= 0:
            raise ValueError(f"call_timeout_s must be > 0, got {self.call_timeout_s}")
        if self.total_timeout_s < self.call_timeout_s:
            raise ValueError(
                f"total_timeout_s ({self.total_timeout_s}) must be >= call_timeout_s ({self.call_timeout_s})"
            )

    def to_dict(self) -> dict[str, Any]:
        return {
            "mode": self.mode,
            "wave1_samples": self.wave1_samples,
            "wave2_samples": self.wave2_samples,
            "max_llm_calls": self.max_llm_calls,
            "max_repairs": self.max_repairs,
            "call_timeout_s": self.call_timeout_s,
            "total_timeout_s": self.total_timeout_s,
        }


FAST_BUDGET = InferenceBudget(
    mode="fast",
    wave1_samples=2,
    wave2_samples=2,
    max_llm_calls=6,
    max_repairs=1,
    call_timeout_s=30.0,
    total_timeout_s=90.0,
)

THOROUGH_BUDGET = InferenceBudget(
    mode="thorough",
    wave1_samples=8,
    wave2_samples=4,
    max_llm_calls=24,
    max_repairs=2,
    call_timeout_s=60.0,
    total_timeout_s=300.0,
)


def get_budget(mode: str = "fast") -> InferenceBudget:
    """Return the locked InferenceBudget preset for 'fast' or 'thorough'."""
    if mode == "fast":
        return FAST_BUDGET
    if mode == "thorough":
        return THOROUGH_BUDGET
    raise ValueError(f"Unsupported inference mode: {mode!r}")


@dataclass
class TrapWarning:
    """Structured warning for data traps detected during ingest, view checks, or QA."""

    code: str
    severity: str = "warning"
    scope: str = "workspace"
    table: str | None = None
    column: str | None = None
    title: str = ""
    detail: str = ""
    affected_rows: int = 0
    sample_rows: list[dict[str, Any]] = field(default_factory=list)

    def __post_init__(self) -> None:
        if not self.code or not str(self.code).strip():
            raise ValueError("TrapWarning.code must be non-empty")
        if self.severity not in TRAP_SEVERITIES:
            raise ValueError(f"Invalid severity: {self.severity!r}")
        if self.scope not in TRAP_SCOPES:
            raise ValueError(f"Invalid scope: {self.scope!r}")
        if self.affected_rows < 0:
            raise ValueError(f"affected_rows must be >= 0, got {self.affected_rows}")

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "severity": self.severity,
            "scope": self.scope,
            "table": self.table,
            "column": self.column,
            "title": self.title,
            "detail": self.detail,
            "affected_rows": int(self.affected_rows),
            "sample_rows": _json_safe(self.sample_rows),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> TrapWarning:
        return cls(
            code=str(data["code"]),
            severity=str(data.get("severity", "warning")),
            scope=str(data.get("scope", "workspace")),
            table=data.get("table"),
            column=data.get("column"),
            title=str(data.get("title", "")),
            detail=str(data.get("detail", "")),
            affected_rows=int(data.get("affected_rows", 0)),
            sample_rows=list(data.get("sample_rows") or []),
        )


@dataclass
class SqlExecutionProof:
    """Recorded SQL execution evidence, result table, and diagnostics."""

    sql: str
    columns: list[str] = field(default_factory=list)
    rows: list[list[Any]] = field(default_factory=list)
    total_rows_returned: int = 0
    elapsed_ms: float = 0.0
    error: str | None = None
    missing_filter_values: list[dict[str, Any]] = field(default_factory=list)
    sample_index: int | None = None
    lineage: dict[str, list[str]] | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "sql": self.sql,
            "columns": [str(c) for c in self.columns],
            "rows": _json_safe(self.rows),
            "total_rows_returned": int(self.total_rows_returned),
            "elapsed_ms": float(self.elapsed_ms),
            "error": self.error,
            "missing_filter_values": _json_safe(self.missing_filter_values),
            "sample_index": self.sample_index,
            "lineage": _json_safe(self.lineage),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> SqlExecutionProof:
        raw_lineage = data.get("lineage")
        lineage = (
            {
                "tables": [str(t) for t in (raw_lineage.get("tables") or [])],
                "columns": [str(c) for c in (raw_lineage.get("columns") or [])],
            }
            if isinstance(raw_lineage, dict)
            else None
        )
        return cls(
            sql=str(data["sql"]),
            columns=[str(c) for c in (data.get("columns") or [])],
            rows=[list(r) for r in (data.get("rows") or [])],
            total_rows_returned=int(data.get("total_rows_returned", 0)),
            elapsed_ms=float(data.get("elapsed_ms", 0.0)),
            error=data.get("error"),
            missing_filter_values=list(data.get("missing_filter_values") or []),
            sample_index=data.get("sample_index"),
            lineage=lineage,
        )


@dataclass
class ProofResponse:
    """Complete SheetProof interactive QA payload ready for FastAPI JSON responses."""

    question_id: str
    question: str
    as_of_date: str | None
    answer: Any
    confidence: float
    status: str
    vote_groups: list[dict[str, Any]] = field(default_factory=list)
    winning_proof: SqlExecutionProof | None = None
    alternative_proofs: list[SqlExecutionProof] = field(default_factory=list)
    applied_rules: list[str] = field(default_factory=list)
    trap_warnings: list[TrapWarning] = field(default_factory=list)
    thinking: str | None = None
    elapsed_ms: float = 0.0
    llm_calls_used: int = 0
    mode: str = "fast"
    resolved_question: str | None = None
    abstain_reason: str | None = None
    total_samples: int = 0

    def __post_init__(self) -> None:
        if self.status not in RESPONSE_STATUSES:
            raise ValueError(f"Invalid status: {self.status!r}")
        if self.abstain_reason is not None and self.abstain_reason not in ABSTAIN_REASONS:
            raise ValueError(f"Invalid abstain_reason: {self.abstain_reason!r}")
        if not (0.0 <= float(self.confidence) <= 1.0):
            raise ValueError(f"confidence must be in [0.0, 1.0], got {self.confidence}")
        if self.llm_calls_used < 0:
            raise ValueError(f"llm_calls_used must be >= 0, got {self.llm_calls_used}")
        if self.total_samples < 0:
            raise ValueError(f"total_samples must be >= 0, got {self.total_samples}")

    def to_dict(self) -> dict[str, Any]:
        return {
            "question_id": self.question_id,
            "question": self.question,
            "as_of_date": self.as_of_date,
            "answer": _json_safe(self.answer),
            "confidence": float(self.confidence),
            "status": self.status,
            "vote_groups": _json_safe(self.vote_groups),
            "winning_proof": self.winning_proof.to_dict() if self.winning_proof is not None else None,
            "alternative_proofs": [p.to_dict() for p in self.alternative_proofs],
            "applied_rules": [str(r) for r in self.applied_rules],
            "trap_warnings": [w.to_dict() for w in self.trap_warnings],
            "thinking": self.thinking,
            "elapsed_ms": float(self.elapsed_ms),
            "llm_calls_used": int(self.llm_calls_used),
            "mode": self.mode,
            "resolved_question": self.resolved_question,
            "abstain_reason": self.abstain_reason,
            "total_samples": int(self.total_samples),
        }

    def to_json(self, *, indent: int | None = None) -> str:
        return json.dumps(self.to_dict(), ensure_ascii=False, allow_nan=False, indent=indent)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> ProofResponse:
        wp = data.get("winning_proof")
        return cls(
            question_id=str(data["question_id"]),
            question=str(data["question"]),
            as_of_date=data.get("as_of_date"),
            answer=data.get("answer"),
            confidence=float(data["confidence"]),
            status=str(data["status"]),
            vote_groups=list(data.get("vote_groups") or []),
            winning_proof=SqlExecutionProof.from_dict(wp) if wp is not None else None,
            alternative_proofs=[
                SqlExecutionProof.from_dict(p) for p in (data.get("alternative_proofs") or [])
            ],
            applied_rules=[str(r) for r in (data.get("applied_rules") or [])],
            trap_warnings=[TrapWarning.from_dict(w) for w in (data.get("trap_warnings") or [])],
            thinking=data.get("thinking"),
            elapsed_ms=float(data.get("elapsed_ms", 0.0)),
            llm_calls_used=int(data.get("llm_calls_used", 0)),
            mode=str(data.get("mode", "fast")),
            resolved_question=data.get("resolved_question"),
            abstain_reason=data.get("abstain_reason"),
            total_samples=int(data.get("total_samples", 0)),
        )

    @classmethod
    def from_json(cls, raw: str) -> ProofResponse:
        return cls.from_dict(json.loads(raw))
