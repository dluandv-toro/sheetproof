"""Unit tests for Stage 1: src/contracts.py and src/llm.py (OpenAICompatEngine & VLLMEngine)."""
from __future__ import annotations

import json
import sys
import threading
import time
from datetime import date, datetime
from decimal import Decimal

import pytest
import requests
from src import contracts, llm, sqlexec


class _FakeResponse:
    def __init__(self, status_code: int = 200, payload: dict | None = None, text: str = "") -> None:
        self.status_code = status_code
        self._payload = payload
        self.text = text or (json.dumps(payload) if payload is not None else "")

    def json(self) -> dict:
        if self._payload is None:
            raise ValueError("invalid json")
        return self._payload


class _FakeSession:
    def __init__(self, handler) -> None:
        self._handler = handler
        self._lock = threading.Lock()
        self.calls: list[dict] = []

    def post(self, url: str, *, json=None, headers=None, timeout=None):
        with self._lock:
            idx = len(self.calls)
            call = {"url": url, "json": json, "headers": headers, "timeout": timeout}
            self.calls.append(call)
        return self._handler(idx, call)


# ---------------------------------------------------------------------------
# Contracts & Guard 1 Budget tests
# ---------------------------------------------------------------------------


def test_guard1_locked_fast_budget_values():
    assert contracts.FAST_BUDGET.mode == "fast"
    assert contracts.FAST_BUDGET.wave1_samples == 2
    assert contracts.FAST_BUDGET.wave2_samples == 2
    assert contracts.FAST_BUDGET.max_llm_calls == 6
    assert contracts.FAST_BUDGET.max_repairs == 1
    assert contracts.FAST_BUDGET.call_timeout_s == 30.0
    assert contracts.FAST_BUDGET.total_timeout_s == 90.0

    assert contracts.get_budget("fast") is contracts.FAST_BUDGET
    assert contracts.get_budget("thorough") is contracts.THOROUGH_BUDGET
    with pytest.raises(ValueError):
        contracts.get_budget("unknown")


def test_contracts_roundtrip_and_non_json_duckdb_types():
    trap = contracts.TrapWarning(
        code="ORDER_LEVEL_REPEAT",
        severity="high",
        scope="workspace",
        table="orders",
        column="ship_fee",
        title="Phí ship lặp trên dòng hàng",
        detail="Giá trị ship_fee lặp lại theo order_id.",
        affected_rows=12,
        sample_rows=[
            {
                "order_id": "DH01",
                "ship_fee": Decimal("30000.00"),
                "ratio": Decimal("0.125"),
                "order_date": date(2026, 1, 15),
                "bad_float": float("nan"),
            }
        ],
    )
    proof = contracts.SqlExecutionProof(
        sql="SELECT order_date, SUM(amount), AVG(rate) FROM v_orders GROUP BY 1",
        columns=["order_date", "total", "avg_rate"],
        rows=[
            [date(2026, 1, 15), Decimal("125000.00"), Decimal("12.34")],
            [datetime(2026, 1, 16, 9, 30), float("inf"), float("-inf")],
        ],
        total_rows_returned=2,
        elapsed_ms=14.2,
        missing_filter_values=[{"column": "channel", "value": "Shopee"}],
        sample_index=0,
    )
    resp = contracts.ProofResponse(
        question_id="q_001",
        question="Tổng doanh thu ngày 15/01?",
        as_of_date="2026-01-31",
        answer=125000,
        confidence=1.0,
        status="answered",
        vote_groups=[{"answer": 125000, "count": 2}],
        winning_proof=proof,
        alternative_proofs=[],
        applied_rules=["Chỉ tính đơn đã hoàn thành"],
        trap_warnings=[trap],
        thinking="Kiểm tra trạng thái đơn",
        elapsed_ms=320.5,
        llm_calls_used=2,
        mode="fast",
    )

    raw = resp.to_json()
    parsed_json = json.loads(raw)
    assert parsed_json["winning_proof"]["rows"][0] == ["2026-01-15", 125000, 12.34]
    assert parsed_json["winning_proof"]["rows"][1] == ["2026-01-16T09:30:00", None, None]
    assert parsed_json["trap_warnings"][0]["sample_rows"][0]["ship_fee"] == 30000
    assert parsed_json["trap_warnings"][0]["sample_rows"][0]["bad_float"] is None

    restored = contracts.ProofResponse.from_json(raw)
    assert restored.question_id == "q_001"
    assert restored.winning_proof is not None
    assert restored.winning_proof.sql == proof.sql
    assert restored.trap_warnings[0].code == "ORDER_LEVEL_REPEAT"
    assert restored.llm_calls_used == 2


def test_contracts_validation_rejects_invalid_values():
    with pytest.raises(ValueError):
        contracts.TrapWarning(code="", severity="warning", scope="workspace")
    with pytest.raises(ValueError):
        contracts.TrapWarning(code="X", severity="critical", scope="workspace")
    with pytest.raises(ValueError):
        contracts.TrapWarning(code="X", severity="warning", scope="invalid")
    with pytest.raises(ValueError):
        contracts.ProofResponse(
            question_id="q1",
            question="?",
            as_of_date=None,
            answer=None,
            confidence=1.0,
            status="bogus",
        )
    with pytest.raises(ValueError):
        contracts.ProofResponse(
            question_id="q1",
            question="?",
            as_of_date=None,
            answer=None,
            confidence=1.5,
            status="answered",
        )


# ---------------------------------------------------------------------------
# OpenAICompatEngine & VLLMEngine tests
# ---------------------------------------------------------------------------


def test_openai_compat_plain_chat_payload_and_response():
    sess = _FakeSession(
        lambda idx, call: _FakeResponse(
            200,
            {
                "choices": [{"message": {"content": "TYPE: number\n```sql\nSELECT 42\n```"}, "finish_reason": "stop"}],
                "usage": {"total_tokens": 50},
            },
        )
    )
    eng = llm.OpenAICompatEngine(
        "gemini-2.5-flash",
        base_url="https://example.invalid/v1/",
        api_key="test-secret-token",
        timeout_s=15.0,
        session=sess,
    )
    assert eng.endpoint == "https://example.invalid/v1/chat/completions"

    sp = eng.params(n=1, temperature=0.0, top_k=20, max_tokens=512, seed=7)
    outs = eng.chat([[{"role": "user", "content": "Hello"}]], sp, thinking=False)

    assert len(outs) == 1
    assert outs[0].usage == {"total_tokens": 50}
    ch = outs[0].outputs[0]
    assert ch.reasoning == ""
    assert ch.content == "TYPE: number\n```sql\nSELECT 42\n```"
    assert ch.text == ch.content
    assert sqlexec.parse(ch.text) == ("number", "SELECT 42")

    sent = sess.calls[0]
    assert sent["url"] == "https://example.invalid/v1/chat/completions"
    assert sent["headers"]["Authorization"] == "Bearer test-secret-token"
    assert sent["timeout"] == 15.0
    assert "top_k" not in sent["json"]
    assert "chat_template_kwargs" not in sent["json"]
    assert "n" not in sent["json"]
    assert sent["json"]["seed"] == 7


def test_openai_compat_thinking_variants_and_parse_compatibility():
    payloads = [
        # 1. Separate reasoning_content field (vLLM / DeepSeek / OpenRouter style)
        {
            "choices": [
                {
                    "message": {
                        "content": "TYPE: number\n```sql\nSELECT 1\n```",
                        "reasoning_content": "check filter",
                    },
                    "finish_reason": "stop",
                }
            ]
        },
        # 2. Inline <think>...</think>
        {
            "choices": [
                {
                    "message": {"content": "<think>inline step</think>\nTYPE: number\n```sql\nSELECT 2\n```"},
                    "finish_reason": "stop",
                }
            ]
        },
        # 3. Missing open <think> tag (Qwen3.5 template style)
        {
            "choices": [
                {
                    "message": {"content": "only close tag</think>\nTYPE: number\n```sql\nSELECT 3\n```"},
                    "finish_reason": "stop",
                }
            ]
        },
        # 4. Unclosed <think> truncation
        {
            "choices": [
                {
                    "message": {"content": "<think>still thinking without answer"},
                    "finish_reason": "length",
                }
            ]
        },
    ]
    sess = _FakeSession(
        lambda _idx, call: _FakeResponse(200, payloads[int(call["json"]["messages"][0]["content"][1:])])
    )
    eng = llm.OpenAICompatEngine("qwen3.5-9b", base_url="http://localhost:8000/v1", session=sess)
    outs = eng.chat([[{"role": "user", "content": f"q{i}"}] for i in range(4)], eng.params(n=1), thinking=True)

    assert outs[0].outputs[0].reasoning == "check filter"
    assert outs[0].outputs[0].content == "TYPE: number\n```sql\nSELECT 1\n```"
    assert sqlexec.parse(outs[0].outputs[0].text) == ("number", "SELECT 1")

    assert outs[1].outputs[0].reasoning == "inline step"
    assert sqlexec.parse(outs[1].outputs[0].text) == ("number", "SELECT 2")

    assert outs[2].outputs[0].reasoning == "only close tag"
    assert sqlexec.parse(outs[2].outputs[0].text) == ("number", "SELECT 3")

    assert outs[3].outputs[0].content == ""
    assert outs[3].outputs[0].reasoning == "still thinking without answer"
    assert sqlexec.parse(outs[3].outputs[0].text) == (None, None)


def test_openai_compat_fanout_n_preserves_order_and_supports_n_fallback():
    # supports_n=False fan-out: n=2 fans out into 2 requests with seed and seed+1
    def _fanout_handler(idx, call):
        seed = call["json"]["seed"]
        if seed == 10:
            time.sleep(0.02)
        return _FakeResponse(200, {"choices": [{"message": {"content": f"ans_seed_{seed}"}}]})

    sess = _FakeSession(_fanout_handler)
    eng = llm.OpenAICompatEngine("m", base_url="http://localhost:8000/v1", supports_n=False, session=sess)
    outs = eng.chat([[{"role": "user", "content": "hi"}]], eng.params(n=2, seed=10))
    assert eng.call_count == 2
    assert [c.text for c in outs[0].outputs] == ["ans_seed_10", "ans_seed_11"]

    # supports_n=True partial fallback: server returns 1 choice when n=2 requested
    sess2 = _FakeSession(
        lambda idx, call: _FakeResponse(200, {"choices": [{"message": {"content": f"choice_{idx}"}}]})
    )
    eng2 = llm.OpenAICompatEngine("m", base_url="http://localhost:8000/v1", supports_n=True, session=sess2)
    outs2 = eng2.chat([[{"role": "user", "content": "hi"}]], eng2.params(n=2, seed=5))
    assert eng2.call_count == 2
    assert [c.text for c in outs2[0].outputs] == ["choice_0", "choice_1"]


def test_openai_compat_timeouts_and_retries():
    # Hard per-call timeout fails fast without retrying
    def _timeout_handler(idx, call):
        raise requests.Timeout("read timed out")

    sess_to = _FakeSession(_timeout_handler)
    eng_to = llm.OpenAICompatEngine("m", base_url="http://localhost:8000/v1", max_retries=2, timeout_s=5.0, session=sess_to)
    with pytest.raises(llm.LLMTimeoutError):
        eng_to.chat([[{"role": "user", "content": "hi"}]], eng_to.params(n=1))
    assert eng_to.call_count == 1

    # Total deadline expired
    with pytest.raises(llm.LLMTimeoutError):
        eng_to.chat([[{"role": "user", "content": "hi"}]], eng_to.params(n=1), total_timeout_s=0.0)

    # Transient 503 retries and succeeds
    sess_503 = _FakeSession(
        lambda idx, call: _FakeResponse(503, text="busy")
        if idx == 0
        else _FakeResponse(200, {"choices": [{"message": {"content": "ok"}}]})
    )
    eng_503 = llm.OpenAICompatEngine(
        "m",
        base_url="http://localhost:8000/v1",
        max_retries=1,
        retry_backoff_s=0.0,
        session=sess_503,
    )
    outs = eng_503.chat([[{"role": "user", "content": "hi"}]])
    assert outs[0].outputs[0].text == "ok"
    assert eng_503.call_count == 2

    # Non-retryable 400 fails immediately with LLMHTTPError
    sess_400 = _FakeSession(lambda idx, call: _FakeResponse(400, text="bad parameter"))
    eng_400 = llm.OpenAICompatEngine("m", base_url="http://localhost:8000/v1", max_retries=2, session=sess_400)
    with pytest.raises(llm.LLMHTTPError) as exc_info:
        eng_400.chat([[{"role": "user", "content": "hi"}]])
    assert exc_info.value.status_code == 400
    assert eng_400.call_count == 1


def test_env_factory_and_lazy_vllm_alias(monkeypatch):
    monkeypatch.setenv("OPENAI_BASE_URL", "https://api.example.com/v1/chat/completions")
    monkeypatch.setenv("OPENAI_API_KEY", "env-key")
    monkeypatch.setenv("MODEL_NAME", "env-model")
    monkeypatch.delenv("SHEETPROOF_LLM_BACKEND", raising=False)

    eng = llm.create_engine(session=_FakeSession(lambda i, c: _FakeResponse(200, {"choices": []})))
    assert isinstance(eng, llm.OpenAICompatEngine)
    assert eng.model == "env-model"
    assert eng.endpoint == "https://api.example.com/v1/chat/completions"
    assert eng.api_key == "env-key"
    assert eng.n_tokens([{"role": "user", "content": "Doanh thu thang 1"}]) > 8

    assert llm.Engine is llm.VLLMEngine
    assert "vllm" not in sys.modules

    with pytest.raises(ValueError):
        llm.create_engine("nonexistent-backend")


def test_openai_compat_gemini_auto_disables_seed_and_presence_penalty():
    ok_payload = {"choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}]}

    # Gemini OpenAI-compat URL auto-disables seed and presence_penalty
    sess_gem = _FakeSession(lambda idx, call: _FakeResponse(200, ok_payload))
    eng_gem = llm.OpenAICompatEngine(
        "models/gemini-3.5-flash-lite",
        base_url="https://generativelanguage.googleapis.com/v1beta/openai",
        api_key="dummy-key",
        session=sess_gem,
    )
    assert eng_gem.supports_seed is False
    assert eng_gem.supports_presence_penalty is False
    sp = eng_gem.params(n=1, temperature=0.2, top_p=0.95, seed=7, presence_penalty=0.5, stop=["END"])
    eng_gem.chat([[{"role": "user", "content": "hi"}]], sp)
    sent_gem = sess_gem.calls[0]["json"]
    assert "seed" not in sent_gem
    assert "presence_penalty" not in sent_gem
    assert sent_gem["top_p"] == 0.95
    assert sent_gem["stop"] == ["END"]

    # Explicit supports_seed=True override still sends seed even on Gemini URL
    sess_ovr = _FakeSession(lambda idx, call: _FakeResponse(200, ok_payload))
    eng_ovr = llm.OpenAICompatEngine(
        "models/gemini-3.5-flash-lite",
        base_url="https://generativelanguage.googleapis.com/v1beta/openai",
        supports_seed=True,
        supports_presence_penalty=True,
        session=sess_ovr,
    )
    eng_ovr.chat([[{"role": "user", "content": "hi"}]], sp)
    sent_ovr = sess_ovr.calls[0]["json"]
    assert sent_ovr["seed"] == 7
    assert sent_ovr["presence_penalty"] == 0.5

    # Non-Gemini OpenAI-compat URLs keep supports_seed=True by default
    sess_local = _FakeSession(lambda idx, call: _FakeResponse(200, ok_payload))
    eng_local = llm.OpenAICompatEngine(
        "qwen2.5:14b",
        base_url="http://localhost:11434/v1",
        session=sess_local,
    )
    assert eng_local.supports_seed is True
    assert eng_local.supports_presence_penalty is True
    eng_local.chat([[{"role": "user", "content": "hi"}]], sp)
    assert sess_local.calls[0]["json"]["seed"] == 7
    assert sess_local.calls[0]["json"]["presence_penalty"] == 0.5

    # Spoofed URL containing Gemini domain in path/query must NOT match Gemini hostname check
    eng_spoof = llm.OpenAICompatEngine(
        "custom-model",
        base_url="https://evil.example/generativelanguage.googleapis.com/v1",
        session=sess_local,
    )
    assert eng_spoof.supports_seed is True
    assert eng_spoof.supports_presence_penalty is True
