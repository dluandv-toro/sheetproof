"""Unit tests for scripts/eval_benchmark.py (0 network calls, 0 API keys)."""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import pytest
from src.contracts import ProofResponse
from src.llm import ChatChoice, ChatOutput, ChatParams, LLMHTTPError

_SCRIPTS_DIR = Path(__file__).resolve().parent.parent / "scripts"
if str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

import eval_benchmark as eb  # noqa: E402


def _make_items() -> list[eb.EvalItem]:
    items: list[eb.EvalItem] = []
    counts = {
        "number": 40,
        "percent": 16,
        "list": 8,
        "date": 6,
        "string": 6,
        "unanswerable": 4,
        "boolean": 4,
        "table": 3,
    }
    idx = 0
    for qtype, count in counts.items():
        for i in range(count):
            idx += 1
            items.append(
                eb.EvalItem(
                    id=f"q_{idx:03d}",
                    business_id=f"biz_{(i % 5) + 1}",
                    question=f"Secret question {idx}?",
                    as_of_date="2025-06-01",
                    gold={"id": f"q_{idx:03d}", "type": qtype, "answer": i},
                )
            )
    return items


class _FakeEngine:
    def __init__(self, router: Any) -> None:
        self.router = router
        self.SamplingParams = ChatParams
        self.supports_thinking = False
        self.calls: list[str] = []

    def params(self, **kw: Any) -> ChatParams:
        return ChatParams(**kw)

    def n_tokens(self, _chat: list[dict[str, Any]]) -> int:
        return 32

    def chat(
        self,
        chats: list[list[dict[str, Any]]],
        params: Any,
        *,
        thinking: bool = False,
        **_: Any,
    ) -> list[ChatOutput]:
        del thinking
        n = int(getattr(params, "n", 1) or 1)
        out: list[ChatOutput] = []
        for chat in chats:
            user_text = str(chat[-1].get("content", ""))
            self.calls.append(user_text)
            reply = self.router(user_text, len(self.calls))
            out.append(
                ChatOutput(
                    outputs=[ChatChoice(text=reply, content=reply) for _ in range(n)],
                )
            )
        return out


def test_select_stratified_sample_balanced_and_proportional():
    items = _make_items()
    bal_a = eb.select_stratified_sample(items, limit=24, seed=42, strategy="balanced")
    bal_b = eb.select_stratified_sample(items, limit=24, seed=42, strategy="balanced")
    assert [x.id for x in bal_a] == [x.id for x in bal_b]
    assert len(bal_a) == 24
    bal_counts = Counter(x.gold_type for x in bal_a)
    assert all(bal_counts[t] == 3 for t in eb.ALL_ANSWER_TYPES)
    assert len({x.business_id for x in bal_a}) >= 3

    prop = eb.select_stratified_sample(items, limit=24, seed=42, strategy="proportional")
    assert len(prop) == 24
    prop_counts = Counter(x.gold_type for x in prop)
    assert prop_counts["number"] > prop_counts["table"]
    assert all(prop_counts[t] >= 1 for t in eb.ALL_ANSWER_TYPES)

    filtered = eb.select_stratified_sample(
        items,
        limit=10,
        seed=7,
        types=["table", "boolean"],
        shops=["biz_1", "biz_2"],
    )
    assert filtered
    assert {x.gold_type for x in filtered}.issubset({"table", "boolean"})
    assert {x.business_id for x in filtered}.issubset({"biz_1", "biz_2"})


def test_proof_to_prediction_and_scoring():
    scalar = ProofResponse(
        question_id="q1",
        question="Total?",
        as_of_date=None,
        answer=42,
        confidence=1.0,
        status="answered",
        vote_groups=[{"key": "number:42", "type": "number", "answer": 42, "count": 2}],
    )
    assert eb.score_proof(scalar, {"type": "number", "answer": 42}) == {
        "pred_type": "number",
        "correct": True,
        "abstained": False,
        "points": 1,
    }
    assert eb.score_proof(scalar, {"type": "percent", "answer": 42})["correct"] is True

    tbl = ProofResponse(
        question_id="q2",
        question="Breakdown?",
        as_of_date=None,
        answer={"columns": ["k", "v"], "rows": [["A", 10]]},
        confidence=1.0,
        status="answered",
        vote_groups=[{"key": "table", "type": "table", "answer": {}, "count": 2}],
    )
    assert eb.score_proof(
        tbl,
        {"type": "table", "answer": {"columns": ["v", "k"], "rows": [[10, "A"]]}},
    )["correct"] is True

    unans = ProofResponse(
        question_id="q3",
        question="Missing?",
        as_of_date=None,
        answer=None,
        confidence=1.0,
        status="unanswerable",
    )
    assert eb.score_proof(unans, {"type": "unanswerable", "answer": None})["correct"] is True
    assert eb.score_proof(unans, {"type": "number", "answer": 5})["points"] == -1

    abstain = ProofResponse(
        question_id="q4",
        question="Ambiguous?",
        as_of_date=None,
        answer=None,
        confidence=0.25,
        status="abstain",
        abstain_reason="conflicting",
    )
    assert eb.score_proof(abstain, {"type": "number", "answer": 5}) == {
        "pred_type": "abstain",
        "correct": False,
        "abstained": True,
        "points": 0,
    }


def test_backoff_and_secret_redaction():
    secret = "AIzaTestSecretKey1234567890"
    sleeps: list[float] = []
    attempts = 0

    def flaky() -> str:
        nonlocal attempts
        attempts += 1
        if attempts <= 2:
            raise LLMHTTPError(f"HTTP 429 rate limit ({secret})", status_code=429)
        return "ok"

    assert (
        eb.call_with_429_backoff(
            flaky,
            max_retries=3,
            base_delay_s=15.0,
            sleep_fn=sleeps.append,
        )
        == "ok"
    )
    assert sleeps == [15.0, 30.0]

    assert eb.redact_secrets(f"key={secret} Bearer abc.def", (secret,)) == "key=*** Bearer ***"


def test_run_benchmark_resume_and_report_leak_free(tmp_path: Path, capsys: pytest.CaptureFixture[str]):
    ds = tmp_path / "ds"
    for biz, rows in (
        ("biz_a", "order_id,amount\n1,100\n2,200\n"),
        ("biz_b", "order_id,amount\n1,50\n"),
    ):
        d = ds / "data" / biz
        d.mkdir(parents=True)
        (d / "orders.csv").write_text(rows, encoding="utf-8")

    questions = [
        {"id": "t1", "business_id": "biz_a", "question": "CONFIDENTIAL_TOTAL_A", "as_of_date": "2025-01-01"},
        {"id": "t2", "business_id": "biz_a", "question": "CONFIDENTIAL_WRONG_A", "as_of_date": "2025-01-01"},
        {"id": "t3", "business_id": "biz_b", "question": "CONFIDENTIAL_UNANS_B", "as_of_date": "2025-01-01"},
        {"id": "t4", "business_id": "biz_b", "question": "CONFIDENTIAL_ABS_B", "as_of_date": "2025-01-01"},
    ]
    answers = [
        {"id": "t1", "type": "number", "answer": 300},
        {"id": "t2", "type": "number", "answer": 999},
        {"id": "t3", "type": "unanswerable", "answer": None},
        {"id": "t4", "type": "number", "answer": 50},
    ]
    (ds / "questions.jsonl").write_text(
        "\n".join(json.dumps(q) for q in questions) + "\n",
        encoding="utf-8",
    )
    (ds / "answers.jsonl").write_text(
        "\n".join(json.dumps(a) for a in answers) + "\n",
        encoding="utf-8",
    )
    (ds / "rulebook.md").write_text("# Rulebook\nUse orders table.\n", encoding="utf-8")

    def router(user_text: str, _call_idx: int) -> str:
        if "CONFIDENTIAL_TOTAL_A" in user_text:
            return "TYPE: number\n```sql\nSELECT SUM(amount) AS total FROM orders\n```"
        if "CONFIDENTIAL_WRONG_A" in user_text:
            return "TYPE: number\n```sql\nSELECT COUNT(*) AS n FROM orders\n```"
        if "CONFIDENTIAL_UNANS_B" in user_text:
            return "TYPE: unanswerable\n```sql\nSELECT NULL\n```"
        return "TYPE: number\n```sql\nSELECT * FROM nonexistent_table\n```"

    engine = _FakeEngine(router)
    items, rulebook, cal = eb.load_dataset(ds)
    out_jsonl = tmp_path / "benchmarks" / "mock_run.jsonl"
    ws_dir = tmp_path / "benchmarks" / ".cache"

    # First partial run: 2 items
    part = eb.run_benchmark(
        dataset_dir=ds,
        sample=items[:2],
        out_path=out_jsonl,
        workspaces_dir=ws_dir,
        rulebook_text=rulebook,
        calendar_path=cal,
        engine=engine,
        model_name="mock-model",
        mode="fast",
        sleep_s=0.0,
        resume=False,
        log_fn=lambda _: None,
    )
    assert len(part) == 2
    calls_after_part = len(engine.calls)

    # Resume with full 4 items: must NOT re-execute t1 or t2
    full = eb.run_benchmark(
        dataset_dir=ds,
        sample=items,
        out_path=out_jsonl,
        workspaces_dir=ws_dir,
        rulebook_text=rulebook,
        calendar_path=cal,
        engine=engine,
        model_name="mock-model",
        mode="fast",
        sleep_s=0.0,
        resume=True,
        log_fn=lambda _: None,
    )
    assert len(full) == 4
    assert len({r["id"] for r in full}) == 4
    assert len(engine.calls) > calls_after_part

    raw_jsonl = out_jsonl.read_text(encoding="utf-8")
    assert "CONFIDENTIAL_" not in raw_jsonl

    metrics = eb.compute_metrics(full)
    assert metrics["total"] == 4
    assert metrics["correct"] == 2
    assert metrics["wrong"] == 1
    assert metrics["abstained"] == 1
    assert metrics["answered"] == 3
    assert metrics["exact_match"] == pytest.approx(0.5)
    assert metrics["answered_precision"] == pytest.approx(2 / 3, abs=1e-3)
    assert metrics["abstain_rate"] == pytest.approx(0.25)

    report_path = tmp_path / "report.md"
    assert eb.main(["--dataset", str(ds), "--limit", "4", "--dry-run"]) == 0
    dry_out = capsys.readouterr().out
    assert "Dry run" in dry_out
    assert "Estimated LLM calls" in dry_out

    assert eb.main(["--report", str(out_jsonl), "--report-out", str(report_path)]) == 0
    md = report_path.read_text(encoding="utf-8")
    assert "## Overall Summary" in md
    assert "## Breakdown by Answer Type" in md
    assert "CONFIDENTIAL_" not in md
