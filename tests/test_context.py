"""Unit tests for SheetProof multi-turn standalone question rewrite (`src/context.py`)."""
from __future__ import annotations

import pytest

from src import context, llm


class _MockRewriteEngine:
    """Mock LLM engine recording rewrite requests."""

    supports_thinking = False
    SamplingParams = llm.ChatParams

    def __init__(self, reply_text: str | Exception, *, content: str | None = None) -> None:
        self._reply_text = reply_text
        self._content = content
        self.calls: list[dict] = []

    def params(self, **kw):
        return llm.ChatParams(**kw)

    def chat(self, chats, params, *, thinking=False, timeout_s=None, total_timeout_s=None):
        self.calls.append(
            {
                "chats": chats,
                "params": params,
                "thinking": thinking,
                "timeout_s": timeout_s,
                "total_timeout_s": total_timeout_s,
            }
        )
        if isinstance(self._reply_text, Exception):
            raise self._reply_text
        txt = str(self._reply_text)
        cnt = txt if self._content is None else self._content
        return [llm.ChatOutput(outputs=[llm.ChatChoice(text=txt, content=cnt)])]


@pytest.mark.parametrize(
    "q",
    [
        "còn C?",
        "Còn trạng thái đã xong thì sao?",
        "con trang thai da xong thi sao?",
        "Thế còn tháng 7?",
        "so với tháng trước thì sao?",
        "so voi thang truoc?",
        "Tách theo từng tháng?",
        "chia theo nhom hang?",
        "Nhóm theo kênh bán hàng",
        "của món đó là bao nhiêu?",
        "Trong số đó có bao nhiêu đơn bị hủy?",
        "Kết quả vừa rồi là của ai?",
        "Top 10?",
        "Tháng 7?",
        "trong tháng vừa rồi",
        "what about last month?",
        "excluding cancelled orders",
    ],
)
def test_looks_followup_detects_continuations(q: str):
    assert context.looks_followup(q) is True


@pytest.mark.parametrize(
    "q",
    [
        "",
        "   ",
        "Có bao nhiêu đơn hàng có trạng thái Hoàn thành?",
        "Doanh thu món hàng A trong tháng 6 là bao nhiêu?",
        "Tổng Đơn giá theo từng tháng dựa trên Ngày?",
        "Top 5 mặt hàng xuất hiện nhiều nhất?",
        "Tỉ lệ bảo hành của sản phẩm X là bao nhiêu?",
        "Khách hàng nào mua nhiều nhất năm 2025?",
        "ai là người mua nhiều nhất tháng vừa rồi",
        "doanh thu tuần vừa rồi là bao nhiêu?",
    ],
)
def test_looks_followup_bypasses_standalone_questions(q: str):
    assert context.looks_followup(q) is False


def test_summarize_history_turns_filters_noise_and_truncates_tables():
    big_rows = [[f"Mặt hàng {i}", i * 1000, "Ghi chú rất dài " * 5] for i in range(50)]
    history = [
        # Turn 1: should be dropped because > max_turns=3 valid turns follow
        {
            "question": "Câu rất cũ số 1?",
            "response": {"status": "answered", "answer": 1, "winning_proof": {"sql": "SELECT 1"}},
        },
        # Empty error turn -> skipped
        {
            "question": "Câu lỗi trống",
            "response": {"status": "error", "answer": None, "winning_proof": None},
        },
        # Unanswerable without SQL -> skipped (per user note)
        {
            "question": "Tỉ lệ bảo hành là bao nhiêu?",
            "response": {"status": "unanswerable", "answer": None, "winning_proof": None},
        },
        # Valid turn 2 (with resolved_question chaining)
        {
            "question": "Còn món B?",
            "resolved_question": "Doanh thu món B trong tháng 6 là bao nhiêu?",
            "response": {
                "status": "answered",
                "answer": 1250000,
                "winning_proof": {"sql": "SELECT SUM(amount) FROM orders WHERE item = 'B'"},
            },
        },
        # Valid turn 3 (large table -> must NOT dump all 50 rows)
        {
            "question": "Tách doanh thu theo mặt hàng?",
            "response": {
                "status": "answered",
                "answer": {"columns": ["item", "revenue", "note"], "rows": big_rows},
                "winning_proof": {"sql": "SELECT item, SUM(amount), note FROM orders GROUP BY 1, 3"},
            },
        },
        # Valid turn 4 (flat list shape)
        {
            "question": "Top 6 khách hàng?",
            "sql": "SELECT customer FROM orders LIMIT 6",
            "answer": ["KH1", "KH2", "KH3", "KH4", "KH5", "KH6"],
            "status": "answered",
        },
    ]

    summary = context.summarize_history_turns(history, max_turns=3)
    assert "Câu rất cũ số 1?" not in summary
    assert "Câu lỗi trống" not in summary
    assert "Tỉ lệ bảo hành là bao nhiêu?" not in summary
    assert "Doanh thu món B trong tháng 6 là bao nhiêu?" in summary
    assert "Bảng 50 dòng" in summary
    assert "Mặt hàng 49" not in summary  # must NOT dump raw large table
    assert "tổng 6 mục" in summary
    assert "Lượt 1:" in summary
    assert "Lượt 2:" in summary
    assert "Lượt 3:" in summary


def test_rewrite_question_success_bypass_and_failsafe():
    history = [
        {
            "question": "Có bao nhiêu đơn hàng có trạng thái Hoàn thành?",
            "response": {
                "status": "answered",
                "answer": 19773,
                "winning_proof": {
                    "sql": "SELECT COUNT(DISTINCT \"Mã đơn\") FROM orders WHERE \"Trạng thái\" = 'Hoàn thành'"
                },
            },
        }
    ]

    # 1) Standalone question -> 0 LLM calls
    eng_unused = _MockRewriteEngine("Should never be called")
    rewritten, called = context.rewrite_question(
        eng_unused,
        "Tổng Đơn giá theo từng tháng dựa trên Ngày?",
        history,
    )
    assert rewritten == "Tổng Đơn giá theo từng tháng dựa trên Ngày?"
    assert called is False
    assert eng_unused.calls == []

    # 2) Empty history -> 0 LLM calls
    rewritten_empty, called_empty = context.rewrite_question(eng_unused, "còn C?", [])
    assert rewritten_empty == "còn C?"
    assert called_empty is False
    assert eng_unused.calls == []

    # 3) Successful rewrite with <think> tag, prefix, and quotes cleaned
    eng_ok = _MockRewriteEngine(
        "<think>giữ nguyên số đơn hàng</think>\nCâu hỏi độc lập: \"Có bao nhiêu đơn hàng có trạng thái 'đã xong'?\"",
        content="",
    )
    rewritten_ok, called_ok = context.rewrite_question(
        eng_ok,
        "Còn trạng thái đã xong thì sao?",
        history,
        as_of_date="2026-07-08",
        call_timeout_s=10.0,
        remaining_s=25.0,
    )
    assert called_ok is True
    assert rewritten_ok == "Có bao nhiêu đơn hàng có trạng thái 'đã xong'?"
    assert eng_ok.calls[0]["timeout_s"] == 10.0
    assert eng_ok.calls[0]["total_timeout_s"] == 25.0
    assert eng_ok.calls[0]["params"].temperature == 0.0

    # 4) Timeout -> fail-safe returns original question, llm_called=True
    eng_to = _MockRewriteEngine(llm.LLMTimeoutError("timed out"))
    rewritten_to, called_to = context.rewrite_question(eng_to, "Còn món C?", history)
    assert rewritten_to == "Còn món C?"
    assert called_to is True

    # 5) Malformed SQL output -> fail-safe returns original question
    eng_sql = _MockRewriteEngine("SELECT COUNT(*) FROM orders WHERE status = 'đã xong'")
    rewritten_sql, called_sql = context.rewrite_question(eng_sql, "Còn món C?", history)
    assert rewritten_sql == "Còn món C?"
    assert called_sql is True

    # 6) Unanswerable-only history without SQL -> 0 LLM calls
    noisy_only = [
        {
            "question": "Tỉ lệ bảo hành?",
            "response": {"status": "unanswerable", "answer": None, "winning_proof": None},
        }
    ]
    eng_noisy = _MockRewriteEngine("Should skip")
    rewritten_n, called_n = context.rewrite_question(eng_noisy, "còn tháng 7?", noisy_only)
    assert rewritten_n == "còn tháng 7?"
    assert called_n is False
    assert eng_noisy.calls == []


def test_same_question_text_ignores_case_and_trailing_punct():
    assert context.same_question_text(
        "ai là người mua nhiều nhất tháng vừa rồi",
        "Ai là người mua nhiều nhất tháng vừa rồi?",
    ) is True
    assert context.same_question_text(
        "Còn trạng thái đã xong?",
        "Có bao nhiêu đơn hàng có trạng thái đã xong?",
    ) is False
