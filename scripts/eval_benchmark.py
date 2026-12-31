#!/usr/bin/env python3
"""Reproducible SheetProof evaluation harness & benchmark CLI (0 extra deps).

Reuses `WorkspaceManager`, `ProofEngine.ask()`, `get_budget()`, `OpenAICompatEngine`,
and `src.scoring.answers_match` against local datasets (e.g. `data/train/`).

Raw questions, gold answers, and API keys are NEVER written to JSONL outputs or
Markdown reports.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import re
import sys
import time
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from src.contracts import ProofResponse, get_budget  # noqa: E402
from src.llm import LLMHTTPError, OpenAICompatEngine  # noqa: E402
from src.scoring import answers_match  # noqa: E402
from src.workspace import WorkspaceManager  # noqa: E402

ALL_ANSWER_TYPES: tuple[str, ...] = (
    "number",
    "percent",
    "string",
    "date",
    "list",
    "table",
    "boolean",
    "unanswerable",
)

_SECRET_TOKEN_RE = re.compile(r"\b(?:AIza[0-9A-Za-z_-]{16,}|sk-[0-9A-Za-z_-]{16,})\b")
_BEARER_HEADER_RE = re.compile(r"(?i)\b(bearer\s+)[A-Za-z0-9._~+/-]+=*")
_API_KEY_PARAM_RE = re.compile(r"(?i)\b((?:api_?key|access_?token|key)\s*[=:]\s*)[^\s&\"',;]+")
_RETRY_HINT_RE = re.compile(r"(?i)(?:retry[-_ ]?after|retry\s+in)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*s?")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}")


@dataclass(frozen=True)
class EvalItem:
    """Single question joined with its ground-truth label."""

    id: str
    business_id: str
    question: str
    as_of_date: str | None
    gold: dict[str, Any]

    @property
    def gold_type(self) -> str:
        return str(self.gold.get("type") or "unknown")


def load_dotenv_defaults(path: Path = Path(".env")) -> dict[str, str]:
    """Load simple KEY=VALUE entries from `.env` using `os.environ.setdefault`."""
    loaded: dict[str, str] = {}
    if not path.is_file():
        return loaded
    for raw_line in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:].strip()
        if "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip()
        if not key:
            continue
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ('"', "'"):
            val = val[1:-1]
        if key not in os.environ:
            os.environ[key] = val
            loaded[key] = val
    return loaded


def redact_secrets(text: str, secrets: Iterable[str] = ()) -> str:
    """Redact configured secrets and common API key/Bearer token shapes."""
    out = str(text or "")
    for secret in secrets:
        cleaned = (secret or "").strip()
        if cleaned:
            out = out.replace(cleaned, "***")
    out = _SECRET_TOKEN_RE.sub("***", out)
    out = _BEARER_HEADER_RE.sub(r"\1***", out)
    return _API_KEY_PARAM_RE.sub(r"\1***", out)


def _load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        stripped = line.strip()
        if stripped:
            rows.append(json.loads(stripped))
    return rows


def load_dataset(dataset_dir: Path) -> tuple[list[EvalItem], str | None, Path | None]:
    """Load `questions.jsonl`, `answers.jsonl`, optional `rulebook.md`, and `calendar.csv`."""
    q_path = dataset_dir / "questions.jsonl"
    a_path = dataset_dir / "answers.jsonl"
    if not q_path.is_file():
        raise FileNotFoundError(f"questions.jsonl not found in {dataset_dir}")
    if not a_path.is_file():
        raise FileNotFoundError(f"answers.jsonl not found in {dataset_dir}")

    questions = _load_jsonl(q_path)
    answers_by_id = {str(row["id"]): row for row in _load_jsonl(a_path) if "id" in row}

    items: list[EvalItem] = []
    for q in questions:
        qid = str(q.get("id") or "")
        gold = answers_by_id.get(qid)
        if not qid or gold is None:
            continue
        biz = str(q.get("business_id") or "").strip()
        if not biz:
            continue
        as_of = q.get("as_of_date")
        items.append(
            EvalItem(
                id=qid,
                business_id=biz,
                question=str(q.get("question") or ""),
                as_of_date=str(as_of) if as_of else None,
                gold=gold,
            )
        )

    rb_path = dataset_dir / "rulebook.md"
    rulebook_text = rb_path.read_text(encoding="utf-8-sig") if rb_path.is_file() else None
    cal_path = dataset_dir / "calendar.csv"
    calendar_path = cal_path if cal_path.is_file() else None
    return items, rulebook_text, calendar_path


def _shop_diverse_order(items: Sequence[EvalItem], rng: random.Random) -> list[EvalItem]:
    """Shuffle items within each shop and round-robin across shops for maximum coverage."""
    by_shop: dict[str, list[EvalItem]] = defaultdict(list)
    for item in items:
        by_shop[item.business_id].append(item)
    shop_ids = list(by_shop.keys())
    rng.shuffle(shop_ids)
    for sid in shop_ids:
        rng.shuffle(by_shop[sid])

    ordered: list[EvalItem] = []
    idx = 0
    while True:
        added = False
        for sid in shop_ids:
            bucket = by_shop[sid]
            if idx < len(bucket):
                ordered.append(bucket[idx])
                added = True
        if not added:
            break
        idx += 1
    return ordered


def _allocate_proportional(counts: dict[str, int], limit: int) -> dict[str, int]:
    """Allocate `limit` samples proportionally across types using largest-remainder."""
    total = sum(counts.values())
    if limit >= total:
        return dict(counts)
    types = sorted(counts.keys())
    alloc: dict[str, int] = {t: 0 for t in types}
    remaining = limit

    if remaining >= len(types):
        for t in types:
            if counts[t] > 0:
                alloc[t] = 1
                remaining -= 1

    if remaining <= 0:
        return alloc

    pool_rem = {t: counts[t] - alloc[t] for t in types}
    rem_total = sum(pool_rem.values())
    if rem_total <= 0:
        return alloc

    raw = {t: remaining * (pool_rem[t] / rem_total) for t in types}
    for t in types:
        add = min(pool_rem[t], int(math.floor(raw[t])))
        alloc[t] += add
        remaining -= add

    if remaining > 0:
        order = sorted(types, key=lambda t: (raw[t] - math.floor(raw[t]), pool_rem[t]), reverse=True)
        while remaining > 0:
            progressed = False
            for t in order:
                if alloc[t] < counts[t]:
                    alloc[t] += 1
                    remaining -= 1
                    progressed = True
                    if remaining == 0:
                        break
            if not progressed:
                break
    return alloc


def select_stratified_sample(
    items: Sequence[EvalItem],
    *,
    limit: int = 24,
    seed: int = 42,
    strategy: str = "balanced",
    types: Sequence[str] | None = None,
    shops: Sequence[str] | None = None,
) -> list[EvalItem]:
    """Select a deterministic, shop-diverse stratified sample across `answer_type`s."""
    if strategy not in ("balanced", "proportional"):
        raise ValueError(f"Unsupported stratification strategy: {strategy!r}")

    type_filter = {t.strip() for t in types if t.strip()} if types else None
    shop_filter = {s.strip() for s in shops if s.strip()} if shops else None
    filtered = [
        item
        for item in items
        if (type_filter is None or item.gold_type in type_filter)
        and (shop_filter is None or item.business_id in shop_filter)
    ]
    if not filtered:
        return []

    rng = random.Random(seed)
    by_type: dict[str, list[EvalItem]] = defaultdict(list)
    for item in filtered:
        by_type[item.gold_type].append(item)

    sorted_types = sorted(by_type.keys())
    pools: dict[str, list[EvalItem]] = {
        t: _shop_diverse_order(by_type[t], rng) for t in sorted_types
    }

    if limit <= 0 or limit >= len(filtered):
        out: list[EvalItem] = []
        for t in sorted_types:
            out.extend(pools[t])
        return out

    selected: list[EvalItem] = []
    if strategy == "balanced":
        cursor = 0
        while len(selected) < limit:
            progressed = False
            for t in sorted_types:
                pool = pools[t]
                if cursor < len(pool):
                    selected.append(pool[cursor])
                    progressed = True
                    if len(selected) >= limit:
                        break
            if not progressed:
                break
            cursor += 1
        return selected

    alloc = _allocate_proportional({t: len(pools[t]) for t in sorted_types}, limit)
    for t in sorted_types:
        selected.extend(pools[t][: alloc[t]])
    return selected


def estimate_llm_calls(
    sample: Sequence[EvalItem],
    *,
    mode: str = "fast",
    build_views: bool = False,
) -> dict[str, int]:
    """Estimate min / typical / max LLM calls using Guard 1 budgets."""
    budget = get_budget(mode)
    n = len(sample)
    shops = len({item.business_id for item in sample})
    view_calls = shops * 3 if build_views else 0
    typical_per_q = budget.wave1_samples + max(1, budget.wave2_samples // 2)
    return {
        "questions": n,
        "unique_shops": shops,
        "view_build_calls_est": view_calls,
        "min_calls": n * budget.wave1_samples + view_calls,
        "typical_calls": n * min(typical_per_q, budget.max_llm_calls) + view_calls,
        "max_calls": n * budget.max_llm_calls + view_calls,
    }


def _infer_answer_type(answer: Any) -> str:
    if answer is None:
        return "unanswerable"
    if isinstance(answer, bool):
        return "boolean"
    if isinstance(answer, (int, float)):
        return "number"
    if isinstance(answer, list):
        return "list"
    if isinstance(answer, dict):
        if "columns" in answer and "rows" in answer:
            return "table"
        return "string"
    if isinstance(answer, str) and _DATE_RE.match(answer.strip()):
        return "date"
    return "string"


def proof_to_prediction(resp: ProofResponse) -> dict[str, Any]:
    """Convert a `ProofResponse` into the dict format accepted by `src.scoring.answers_match`."""
    if resp.status == "unanswerable":
        return {"type": "unanswerable", "answer": None}
    if resp.status in ("abstain", "error"):
        return {"type": "abstain"}

    pred_type = ""
    if resp.vote_groups:
        top_group = resp.vote_groups[0]
        if isinstance(top_group, dict) and top_group.get("type"):
            pred_type = str(top_group["type"])
    if not pred_type:
        pred_type = _infer_answer_type(resp.answer)
    return {"type": pred_type, "answer": resp.answer}


def score_proof(
    resp: ProofResponse,
    gold: dict[str, Any],
    *,
    rtol: float = 1e-9,
) -> dict[str, Any]:
    """Score a `ProofResponse` against a gold answer using `src.scoring.answers_match`."""
    pred = proof_to_prediction(resp)
    is_abstain = pred.get("type") in ("abstain", None)
    if is_abstain:
        return {
            "pred_type": "abstain",
            "correct": False,
            "abstained": True,
            "points": 0,
        }
    is_correct = answers_match(pred, gold, rtol=rtol)
    return {
        "pred_type": str(pred.get("type") or "unknown"),
        "correct": is_correct,
        "abstained": False,
        "points": 1 if is_correct else -1,
    }


def _extract_retry_after_s(err: Exception) -> float | None:
    text = str(err)
    match = _RETRY_HINT_RE.search(text)
    if not match:
        return None
    try:
        delay = float(match.group(1))
        return delay if delay > 0 else None
    except ValueError:
        return None


def call_with_429_backoff[T](
    fn: Callable[[], T],
    *,
    max_retries: int = 3,
    base_delay_s: float = 15.0,
    sleep_fn: Callable[[float], None] = time.sleep,
    on_retry: Callable[[int, float, int | None], None] | None = None,
) -> T:
    """Retry transient HTTP 429 / 503 LLM errors with polite exponential backoff."""
    for attempt in range(max_retries + 1):
        try:
            return fn()
        except LLMHTTPError as exc:
            if exc.status_code not in (429, 503) or attempt >= max_retries:
                raise
            hinted = _extract_retry_after_s(exc)
            delay = max(base_delay_s * (2**attempt), hinted or 0.0)
            if on_retry is not None:
                on_retry(attempt + 1, delay, exc.status_code)
            sleep_fn(delay)
    raise AssertionError("unreachable")


def _load_existing_records(out_path: Path) -> list[dict[str, Any]]:
    if not out_path.is_file():
        return []
    records: list[dict[str, Any]] = []
    for line in out_path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        try:
            records.append(json.loads(stripped))
        except json.JSONDecodeError:
            continue
    return records


def _ensure_shop_workspace(
    mgr: WorkspaceManager,
    dataset_dir: Path,
    business_id: str,
    *,
    rulebook_text: str | None,
    calendar_path: Path | None,
    engine: Any | None,
    build_views: bool,
) -> None:
    if mgr.exists(business_id):
        return
    shop_dir = dataset_dir / "data" / business_id
    if not shop_dir.is_dir():
        raise FileNotFoundError(f"Shop data directory not found: {shop_dir}")
    with mgr.create(
        business_id,
        shop_dir,
        rulebook_text=rulebook_text,
        calendar_path=calendar_path,
        engine=engine if build_views else None,
        build_views=build_views,
        build_debts=False,
        overwrite=False,
    ):
        pass


def run_benchmark(
    *,
    dataset_dir: Path,
    sample: Sequence[EvalItem],
    out_path: Path,
    workspaces_dir: Path,
    rulebook_text: str | None,
    calendar_path: Path | None,
    engine: Any,
    model_name: str,
    mode: str = "fast",
    build_views: bool = False,
    sleep_s: float = 4.5,
    resume: bool = False,
    max_429_retries: int = 3,
    backoff_base_s: float = 15.0,
    rtol: float = 1e-9,
    fewshot_path: Path | None = None,
    secrets: Iterable[str] = (),
    sleep_fn: Callable[[float], None] = time.sleep,
    log_fn: Callable[[str], None] = print,
) -> list[dict[str, Any]]:
    """Run (or resume) a benchmark batch and append sanitized JSONL records."""
    from src.engine import ProofEngine

    out_path.parent.mkdir(parents=True, exist_ok=True)
    workspaces_dir.mkdir(parents=True, exist_ok=True)

    existing_records: list[dict[str, Any]] = []
    done_ids: set[str] = set()
    if resume and out_path.is_file():
        existing_records = _load_existing_records(out_path)
        done_ids = {str(r.get("id") or "") for r in existing_records if r.get("id")}
    elif not resume and out_path.is_file():
        out_path.unlink()

    pending = [item for item in sample if item.id not in done_ids]
    if resume and done_ids:
        log_fn(f"Resuming: {len(done_ids)} completed, {len(pending)} remaining.")

    if not pending:
        return existing_records

    mgr = WorkspaceManager(workspaces_dir)
    pe = ProofEngine(
        engine=engine,
        fewshot_path=fewshot_path if (fewshot_path and fewshot_path.is_file()) else None,
    )

    by_shop: dict[str, list[EvalItem]] = defaultdict(list)
    for item in pending:
        by_shop[item.business_id].append(item)

    all_records = list(existing_records)
    completed_this_run = 0
    total_pending = len(pending)
    secret_list = tuple(s for s in secrets if s)

    file_mode = "a" if (resume and out_path.is_file()) else "w"
    with out_path.open(file_mode, encoding="utf-8") as fh:
        for business_id, shop_items in by_shop.items():
            _ensure_shop_workspace(
                mgr,
                dataset_dir,
                business_id,
                rulebook_text=rulebook_text,
                calendar_path=calendar_path,
                engine=engine,
                build_views=build_views,
            )
            with mgr.open(business_id) as ws:
                for item in shop_items:
                    if completed_this_run > 0 and sleep_s > 0:
                        sleep_fn(sleep_s)

                    t0 = time.perf_counter()
                    record: dict[str, Any]
                    try:
                        resp = call_with_429_backoff(
                            lambda q=item: pe.ask(
                                ws,
                                q.question,
                                as_of_date=q.as_of_date,
                                mode=mode,
                                question_id=q.id,
                            ),
                            max_retries=max_429_retries,
                            base_delay_s=backoff_base_s,
                            sleep_fn=sleep_fn,
                            on_retry=lambda att, delay, code: log_fn(
                                f"  [backoff] HTTP {code} retry {att}/{max_429_retries} in {delay:.1f}s"
                            ),
                        )
                        scored = score_proof(resp, item.gold, rtol=rtol)
                        record = {
                            "id": item.id,
                            "business_id": item.business_id,
                            "as_of_date": item.as_of_date,
                            "gold_type": item.gold_type,
                            "pred_type": scored["pred_type"],
                            "status": resp.status,
                            "abstain_reason": resp.abstain_reason,
                            "correct": bool(scored["correct"]),
                            "abstained": bool(scored["abstained"]),
                            "points": int(scored["points"]),
                            "elapsed_ms": round(float(resp.elapsed_ms), 2),
                            "llm_calls_used": int(resp.llm_calls_used),
                            "mode": mode,
                            "build_views": bool(build_views),
                            "model": model_name,
                            "confidence": round(float(resp.confidence), 4),
                            "error": None,
                        }
                    except Exception as exc:
                        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                        safe_err = redact_secrets(f"{type(exc).__name__}: {exc}", secret_list)[:240]
                        record = {
                            "id": item.id,
                            "business_id": item.business_id,
                            "as_of_date": item.as_of_date,
                            "gold_type": item.gold_type,
                            "pred_type": "abstain",
                            "status": "error",
                            "abstain_reason": None,
                            "correct": False,
                            "abstained": True,
                            "points": 0,
                            "elapsed_ms": elapsed_ms,
                            "llm_calls_used": 0,
                            "mode": mode,
                            "build_views": bool(build_views),
                            "model": model_name,
                            "confidence": 0.0,
                            "error": safe_err,
                        }

                    fh.write(json.dumps(record, ensure_ascii=False) + "\n")
                    fh.flush()
                    all_records.append(record)
                    completed_this_run += 1

                    verdict = "OK" if record["correct"] else ("ERR" if record["status"] == "error" else ("ABS" if record["abstained"] else "WRONG"))
                    log_fn(
                        f"[{completed_this_run}/{total_pending}] {item.id} ({item.business_id}, {item.gold_type}) "
                        f"-> {verdict} ({record['elapsed_ms']:.0f}ms, {record['llm_calls_used']} calls)"
                    )

    return all_records


def _percentile(sorted_vals: Sequence[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return float(sorted_vals[0])
    rank = max(1, math.ceil((pct / 100.0) * len(sorted_vals)))
    return float(sorted_vals[min(len(sorted_vals) - 1, rank - 1)])


def compute_metrics(records: Sequence[dict[str, Any]]) -> dict[str, Any]:
    """Compute overall and per-type aggregate metrics from JSONL benchmark records."""
    total = len(records)
    correct = sum(1 for r in records if r.get("correct"))
    abstained = sum(1 for r in records if r.get("abstained"))
    errors = sum(1 for r in records if r.get("status") == "error")
    answered = total - abstained
    wrong = answered - correct

    latencies = sorted(float(r.get("elapsed_ms") or 0.0) for r in records)
    llm_calls = [int(r.get("llm_calls_used") or 0) for r in records]
    shops = sorted({str(r.get("business_id") or "") for r in records if r.get("business_id")})
    models = sorted({str(r.get("model") or "") for r in records if r.get("model")})
    modes = sorted({str(r.get("mode") or "") for r in records if r.get("mode")})
    build_views_vals = sorted({bool(r.get("build_views")) for r in records})

    by_type_buckets: dict[str, Counter[str]] = defaultdict(Counter)
    abstain_reasons: Counter[str] = Counter()
    for r in records:
        t = str(r.get("gold_type") or "unknown")
        b = by_type_buckets[t]
        b["total"] += 1
        if r.get("abstained"):
            b["abstained"] += 1
            reason = str(r.get("abstain_reason") or ("error" if r.get("status") == "error" else "other"))
            abstain_reasons[reason] += 1
        elif r.get("correct"):
            b["correct"] += 1
        else:
            b["wrong"] += 1

    ordered_types = [t for t in ALL_ANSWER_TYPES if t in by_type_buckets] + sorted(
        t for t in by_type_buckets if t not in ALL_ANSWER_TYPES
    )
    by_type: list[dict[str, Any]] = []
    for t in ordered_types:
        b = by_type_buckets[t]
        t_total = b["total"]
        t_answered = b["correct"] + b["wrong"]
        by_type.append(
            {
                "type": t,
                "total": t_total,
                "answered": t_answered,
                "correct": b["correct"],
                "wrong": b["wrong"],
                "abstained": b["abstained"],
                "exact_match": round(b["correct"] / t_total, 4) if t_total else 0.0,
                "answered_precision": round(b["correct"] / t_answered, 4) if t_answered else None,
            }
        )

    return {
        "total": total,
        "answered": answered,
        "correct": correct,
        "wrong": wrong,
        "abstained": abstained,
        "errors": errors,
        "exact_match": round(correct / total, 4) if total else 0.0,
        "answered_precision": round(correct / answered, 4) if answered else None,
        "penalized_accuracy": round((correct - wrong) / total, 4) if total else 0.0,
        "abstain_rate": round(abstained / total, 4) if total else 0.0,
        "median_latency_ms": round(_percentile(latencies, 50), 1),
        "p95_latency_ms": round(_percentile(latencies, 95), 1),
        "avg_llm_calls": round(sum(llm_calls) / total, 2) if total else 0.0,
        "total_llm_calls": sum(llm_calls),
        "distinct_shops": len(shops),
        "models": models,
        "modes": modes,
        "build_views": build_views_vals,
        "by_type": by_type,
        "abstain_reasons": dict(sorted(abstain_reasons.items())),
    }


def _fmt_pct(value: float | None) -> str:
    return "—" if value is None else f"{value * 100:.1f}%"


def _fmt_latency(ms: float) -> str:
    return f"{ms / 1000.0:.2f} s" if ms >= 1000.0 else f"{ms:.0f} ms"


def render_markdown_report(
    records: Sequence[dict[str, Any]],
    *,
    run_id: str = "benchmark",
    title: str | None = None,
) -> str:
    """Render a sanitized Markdown summary containing zero raw questions/answers/secrets."""
    m = compute_metrics(records)
    heading = title or f"SheetProof Evaluation Report — `{run_id}`"
    model_str = ", ".join(m["models"]) if m["models"] else "unknown"
    mode_str = ", ".join(m["modes"]) if m["modes"] else "unknown"
    views_str = ", ".join("true" if v else "false" for v in m["build_views"]) if m["build_views"] else "false"

    lines: list[str] = [
        f"# {heading}",
        "",
        f"- **Model**: `{model_str}`",
        f"- **Mode**: `{mode_str}` (`build_views={views_str}`)",
        f"- **Coverage**: `{m['total']}` questions across `{m['distinct_shops']}` shops",
        f"- **Generated (UTC)**: `{datetime.now(UTC).strftime('%Y-%m-%d %H:%M UTC')}`",
        "",
        "## Overall Summary",
        "",
        "| Metric | Value |",
        "| :--- | ---: |",
        f"| Total | {m['total']} |",
        f"| Answered | {m['answered']} |",
        f"| Correct / Wrong / Abstained | {m['correct']} / {m['wrong']} / {m['abstained']} |",
        f"| Exact Match (overall) | {_fmt_pct(m['exact_match'])} |",
        f"| Answered Precision | {_fmt_pct(m['answered_precision'])} |",
        f"| Penalized Accuracy ((C-W)/N) | {m['penalized_accuracy']:+.4f} |",
        f"| Abstain Rate | {_fmt_pct(m['abstain_rate'])} |",
        f"| Errors (subset of Abstained) | {m['errors']} |",
        f"| Median / P95 Latency | {_fmt_latency(m['median_latency_ms'])} / {_fmt_latency(m['p95_latency_ms'])} |",
        f"| Avg LLM Calls (Total) | {m['avg_llm_calls']:.2f} ({m['total_llm_calls']}) |",
        "",
        "## Breakdown by Answer Type",
        "",
        "| Answer Type | Total | Answered | Correct | Wrong | Abstain | Exact Match | Answered Precision |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for row in m["by_type"]:
        lines.append(
            f"| `{row['type']}` | {row['total']} | {row['answered']} | {row['correct']} | "
            f"{row['wrong']} | {row['abstained']} | {_fmt_pct(row['exact_match'])} | "
            f"{_fmt_pct(row['answered_precision'])} |"
        )

    if m["abstain_reasons"]:
        lines.extend(
            [
                "",
                "## Abstain Reasons",
                "",
                "| Reason | Count |",
                "| :--- | ---: |",
            ]
        )
        for reason, count in m["abstain_reasons"].items():
            lines.append(f"| `{reason}` | {count} |")

    lines.append("")
    return "\n".join(lines)


def _format_dry_run_summary(
    sample: Sequence[EvalItem],
    *,
    mode: str,
    build_views: bool,
    strategy: str,
    seed: int,
) -> str:
    est = estimate_llm_calls(sample, mode=mode, build_views=build_views)
    type_counts = Counter(item.gold_type for item in sample)
    lines = [
        f"Dry run — {est['questions']} questions across {est['unique_shops']} shops "
        f"(mode={mode}, strategy={strategy}, seed={seed}, build_views={build_views})",
        f"Estimated LLM calls: min={est['min_calls']}, typical={est['typical_calls']}, max={est['max_calls']}"
        + (f" (includes ~{est['view_build_calls_est']} view-build calls)" if build_views else ""),
        "Type counts:",
    ]
    for t in sorted(type_counts.keys()):
        lines.append(f"  - {t}: {type_counts[t]}")
    sample_ids = ", ".join(item.id for item in sample)
    lines.append(f"Question IDs: {sample_ids}")
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="SheetProof Evaluation Harness & Benchmark CLI")
    p.add_argument("--dataset", type=Path, default=Path("data/train"), help="Path to local dataset directory")
    p.add_argument("--run-id", type=str, default=None, help="Run identifier for benchmarks/<run_id>.jsonl")
    p.add_argument("--out", type=Path, default=None, help="Explicit output JSONL path")
    p.add_argument("--workspaces-dir", type=Path, default=None, help="Isolated DuckDB cache directory")
    p.add_argument("--mode", choices=("fast", "thorough"), default="fast", help="Guard 1 inference mode")
    p.add_argument("--build-views", action="store_true", help="Build semantic views before answering")
    p.add_argument("--limit", type=int, default=24, help="Number of questions to sample (<=0 for all)")
    p.add_argument("--seed", type=int, default=42, help="Random seed for deterministic sampling")
    p.add_argument("--stratify", choices=("balanced", "proportional"), default="balanced", help="Sampling strategy")
    p.add_argument("--types", type=str, default=None, help="Comma-separated gold answer_type filter")
    p.add_argument("--shops", type=str, default=None, help="Comma-separated business_id filter")
    p.add_argument("--sleep", type=float, default=4.5, help="Seconds to pause between questions")
    p.add_argument("--resume", action="store_true", help="Resume from existing output JSONL")
    p.add_argument("--max-429-retries", type=int, default=3, help="Max retries on HTTP 429/503")
    p.add_argument("--backoff-base", type=float, default=15.0, help="Base delay (seconds) for 429 backoff")
    p.add_argument("--rtol", type=float, default=1e-9, help="Relative float tolerance for answers_match")
    p.add_argument("--dry-run", action="store_true", help="Preview sample and call estimate without calling LLM")
    p.add_argument("--report", type=Path, default=None, help="Render Markdown report from an existing JSONL")
    p.add_argument("--report-out", type=Path, default=None, help="Optional file path to write the Markdown report")
    p.add_argument("--dotenv", type=Path, default=Path(".env"), help="Optional .env file path")
    return p


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.report is not None:
        if not args.report.is_file():
            print(f"Error: report JSONL not found: {args.report}", file=sys.stderr)
            return 2
        records = _load_existing_records(args.report)
        md = render_markdown_report(records, run_id=args.run_id or args.report.stem)
        if args.report_out is not None:
            args.report_out.parent.mkdir(parents=True, exist_ok=True)
            args.report_out.write_text(md, encoding="utf-8")
        print(md)
        return 0

    types_filter = [t.strip() for t in args.types.split(",")] if args.types else None
    shops_filter = [s.strip() for s in args.shops.split(",")] if args.shops else None

    items, rulebook_text, calendar_path = load_dataset(args.dataset)
    sample = select_stratified_sample(
        items,
        limit=args.limit,
        seed=args.seed,
        strategy=args.stratify,
        types=types_filter,
        shops=shops_filter,
    )

    if args.dry_run:
        print(
            _format_dry_run_summary(
                sample,
                mode=args.mode,
                build_views=args.build_views,
                strategy=args.stratify,
                seed=args.seed,
            )
        )
        return 0

    load_dotenv_defaults(args.dotenv)
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    model_name = (os.environ.get("MODEL_NAME") or os.environ.get("OPENAI_MODEL") or "").strip()
    base_url = (os.environ.get("OPENAI_BASE_URL") or "").strip() or None
    if not api_key or not model_name:
        print(
            "Error: OPENAI_API_KEY and MODEL_NAME must be configured (via environment or .env).",
            file=sys.stderr,
        )
        return 2

    run_id = args.run_id or f"{args.dataset.name}_{args.mode}_{len(sample)}"
    out_path = args.out if args.out is not None else Path("benchmarks") / f"{run_id}.jsonl"
    default_ws_name = ".workspaces_cache_views" if args.build_views else ".workspaces_cache"
    workspaces_dir = args.workspaces_dir if args.workspaces_dir is not None else Path("benchmarks") / default_ws_name
    budget = get_budget(args.mode)

    engine = OpenAICompatEngine(
        model=model_name,
        base_url=base_url,
        api_key=api_key,
        timeout_s=budget.call_timeout_s,
        max_retries=1,
        retry_backoff_s=1.0,
        max_concurrency=min(4, max(1, budget.wave1_samples)),
    )

    fewshot_candidate = _REPO_ROOT / "assets" / "fewshot_bank.jsonl"
    records = run_benchmark(
        dataset_dir=args.dataset,
        sample=sample,
        out_path=out_path,
        workspaces_dir=workspaces_dir,
        rulebook_text=rulebook_text,
        calendar_path=calendar_path,
        engine=engine,
        model_name=model_name,
        mode=args.mode,
        build_views=args.build_views,
        sleep_s=args.sleep,
        resume=args.resume,
        max_429_retries=args.max_429_retries,
        backoff_base_s=args.backoff_base,
        rtol=args.rtol,
        fewshot_path=fewshot_candidate if fewshot_candidate.is_file() else None,
        secrets=(api_key,),
    )

    md = render_markdown_report(records, run_id=run_id)
    if args.report_out is not None:
        args.report_out.parent.mkdir(parents=True, exist_ok=True)
        args.report_out.write_text(md, encoding="utf-8")
    print()
    print(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
