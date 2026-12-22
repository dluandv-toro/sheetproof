"""Standalone question rewrite for multi-turn follow-up context (0-LLM gate + Guard 1 safe)."""
from __future__ import annotations

import inspect
import re
import unicodedata
from collections.abc import Sequence
from typing import Any

from .llm import OpenAICompatEngine

_THINK_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_SPACE_RE = re.compile(r"\s+")
_WORD_RE = re.compile(r"[^\w]+", re.UNICODE)
_PREFIX_RE = re.compile(
    r"^(?:câu hỏi(?: độc lập| viết lại| đã diễn giải)?|cau hoi(?: doc lap| viet lai)?|rewritten(?: question)?|question)\s*:\s*",
    re.IGNORECASE,
)
_SQL_BLOCK_RE = re.compile(r"^\s*(?:SELECT|WITH|INSERT|UPDATE|DELETE|DROP|CREATE|PRAGMA)\s+", re.IGNORECASE)
_SQL_PAIR_RE = re.compile(r"\bSELECT\b.+\bFROM\b", re.IGNORECASE | re.DOTALL)

SYSTEM_REWRITE = (
    "Bạn là bộ viết lại câu hỏi truy vấn dữ liệu bán lẻ tiếng Việt.\n"
    "Nhiệm vụ: dựa vào tối đa 3 lượt hội thoại gần nhất và câu hỏi nối tiếp hiện tại, "
    "viết lại thành DUY NHẤT 1 câu hỏi tiếng Việt ĐỘC LẬP, đầy đủ thực thể, bộ lọc, chỉ số và mốc thời gian.\n"
    "Quy tắc bắt buộc:\n"
    "- CHỈ trả về đúng 1 câu hỏi độc lập, không giải thích, không ngoặc kép, không viết SQL, không trả lời số liệu.\n"
    "- Giữ nguyên giá trị thực thể, tên trạng thái, tên mặt hàng, tên khách hàng và mốc thời gian từ lịch sử/câu mới "
    "(ví dụ giữ nguyên chuỗi trạng thái như 'đã xong', 'Hoàn thành').\n"
    "- Khi câu mới thay thế 1 điều kiện (vd đổi mặt hàng hoặc đổi trạng thái), giữ nguyên các điều kiện còn lại.\n"
    "- Khi câu mới yêu cầu tách/nhóm theo chiều mới (vd 'tách theo từng tháng?'), giữ nguyên chỉ số và bộ lọc của câu trước.\n"
    "- Nếu câu hiện tại đã độc lập và đầy đủ nghĩa, trả lại nguyên văn câu hiện tại."
)

# Continuation / refinement prefixes matched against accent-folded lowercase text.
_FOLLOWUP_PREFIXES: tuple[str, ...] = (
    "the con ",
    "vay con ",
    "con ",
    "so voi ",
    "so sanh voi ",
    "tuong tu ",
    "tuong tu,",
    "tuong tu.",
    "tuong tu?",
    "giong vay",
    "nhu vay",
    "nhu tren",
    "nhu the",
    "ngoai ra",
    "chi tinh ",
    "chi lay ",
    "loc theo ",
    "tach theo ",
    "chia theo ",
    "nhom theo ",
    "gop theo ",
    "bo ",
    "tru ",
    "loai tru ",
    "sap xep ",
    "xep hang ",
    "chi tiet hon",
    "cu the hon",
    "xem chi tiet",
    "tai sao",
    "vi sao",
    "tiep theo",
    "what about ",
    "how about ",
    "and ",
    "also ",
    "compare with ",
    "versus ",
    "vs ",
    "same for ",
    "group by ",
    "breakdown by ",
    "only ",
    "excluding ",
)

# Short-sentence continuation prefixes (only when <= 10 words to avoid false positives on standalone questions).
_SHORT_PREFIXES: tuple[str, ...] = ("vay ", "the ")
_FRAGMENT_PREFIXES: tuple[str, ...] = ("trong thang ", "trong tuan ", "trong quy ", "trong nam ", "cho thang ", "cho nam ", "o thang ")

# Anaphoric / deictic phrases anywhere inside the folded question.
_ANAPHORIC_PHRASES: tuple[str, ...] = (
    "cua no",
    "cua ho",
    "mon do",
    "mon nay",
    "hang do",
    "hang nay",
    "san pham do",
    "san pham nay",
    "khach do",
    "khach nay",
    "khach hang do",
    "khach hang nay",
    "nhan vien do",
    "chi nhanh do",
    "cua hang do",
    "don do",
    "don hang do",
    "nhom do",
    "nhom tren",
    "loai do",
    "kenh do",
    "muc do",
    "danh sach do",
    "danh sach tren",
    "ket qua tren",
    "ket qua vua roi",
    "bang tren",
    "bang do",
    "bang vua roi",
    "so lieu do",
    "so lieu vua roi",
    "con so do",
    "o tren",
    "cau vua roi",
    "luot vua roi",
    "cau truoc",
    "lan truoc",
    "trong so do",
    "dung dau",
    "mon dau tien",
    "thu hai",
    "thu 2",
    "top tren",
    "that one",
    "those ",
    " above",
    " previous",
)

# Exact folded tokens/endings signaling elliptical follow-up questions.
_TAIL_CUES: tuple[str, ...] = ("thi sao", "ra sao")
_EXACT_SHORT: frozenset[str] = frozenset({"con", "tuong tu", "tiep", "chi tiet", "them"})


def _fold_vi(text: str) -> str:
    """Lowercase, map đ/Đ -> d, strip Vietnamese diacritics, and collapse whitespace."""
    norm = unicodedata.normalize("NFD", str(text or "").replace("đ", "d").replace("Đ", "D"))
    stripped = "".join(ch for ch in norm if unicodedata.category(ch) != "Mn")
    return _SPACE_RE.sub(" ", stripped.lower()).strip()


def _words(folded: str) -> list[str]:
    return [w for w in _WORD_RE.split(folded) if w]


def _truncate(text: str, limit: int) -> str:
    clean = _SPACE_RE.sub(" ", str(text or "")).strip()
    if len(clean) <= limit:
        return clean
    return clean[: max(0, limit - 1)].rstrip() + "…"


_TRIM_PUNCT = " \t\r\n?!.,;:…\"'`“”‘’"


def same_question_text(a: str, b: str) -> bool:
    """Case-insensitive, punctuation-trimmed equivalence check for question text."""
    na = _SPACE_RE.sub(" ", unicodedata.normalize("NFC", str(a or "")).casefold()).strip(_TRIM_PUNCT)
    nb = _SPACE_RE.sub(" ", unicodedata.normalize("NFC", str(b or "")).casefold()).strip(_TRIM_PUNCT)
    return na == nb


def _has_phrase(folded: str, phrase: str) -> bool:
    """Check phrase match with word boundaries so short substrings do not over-match."""
    p = phrase.strip()
    if not p:
        return False
    pattern = r"(?:^|\W)" + re.escape(p) + r"(?:$|\W)"
    return re.search(pattern, folded) is not None


def looks_followup(question: str) -> bool:
    """0-LLM heuristic returning True only when a question likely depends on prior turns."""
    raw = str(question or "").strip()
    if not raw:
        return False

    folded = _fold_vi(raw)
    if not folded:
        return False

    words = _words(folded)
    if not words:
        return False

    joined_words = " ".join(words)
    if joined_words in _EXACT_SHORT:
        return True

    # Continuation / refinement prefixes
    for pref in _FOLLOWUP_PREFIXES:
        p = pref.strip()
        if folded.startswith(pref) or (
            joined_words == p or joined_words.startswith(p + " ")
        ):
            return True

    if len(words) <= 10:
        for pref in _SHORT_PREFIXES:
            if folded.startswith(pref):
                return True
        for tail in _TAIL_CUES:
            if joined_words.endswith(" " + tail) or joined_words == tail:
                return True

    if len(words) <= 5:
        for pref in _FRAGMENT_PREFIXES:
            if folded.startswith(pref):
                return True

    # Anaphoric / deictic references
    for phrase in _ANAPHORIC_PHRASES:
        if _has_phrase(folded, phrase):
            return True

    # Elliptical very short fragments (e.g. "tháng 7?", "top 10?", "năm 2025?", "khách lẻ?")
    if len(words) <= 3:
        return True

    return False


def _format_cell(val: Any) -> str:
    if val is None:
        return "null"
    s = _SPACE_RE.sub(" ", str(val)).strip()
    return _truncate(s, 40)


def _summarize_answer(answer: Any, status: str) -> str:
    if answer is None:
        if status == "abstain":
            return "Chưa đồng thuận (từ chối đoán số)"
        if status == "unanswerable":
            return "Không đủ dữ liệu để trả lời"
        if status == "error":
            return "Lỗi thực thi"
        return "(trống)"

    if isinstance(answer, dict) and "columns" in answer and "rows" in answer:
        cols = [str(c) for c in (answer.get("columns") or [])]
        rows = list(answer.get("rows") or [])
        n_rows = len(rows)
        col_txt = ", ".join(cols[:6]) + ("…" if len(cols) > 6 else "")
        head = f"Bảng {n_rows} dòng (cột: {col_txt})" if col_txt else f"Bảng {n_rows} dòng"
        if rows:
            preview_parts = []
            for r in rows[:2]:
                if isinstance(r, (list, tuple)):
                    preview_parts.append("[" + ", ".join(_format_cell(x) for x in r[:6]) + "]")
            if preview_parts:
                head += f"; mẫu: {'; '.join(preview_parts)}"
        return _truncate(head, 220)

    if isinstance(answer, (list, tuple)):
        items = list(answer)
        if not items:
            return "Danh sách rỗng (0 mục)"
        preview = ", ".join(_format_cell(x) for x in items[:5])
        suffix = f" (tổng {len(items)} mục)" if len(items) > 5 else ""
        return _truncate(f"[{preview}]{suffix}", 200)

    return _truncate(str(answer), 120)


def summarize_history_turns(
    history: Sequence[dict[str, Any]] | None,
    *,
    max_turns: int = 3,
) -> str:
    """Format up to `max_turns` recent valid turns compactly without dumping large raw tables."""
    if not history or max_turns <= 0:
        return ""

    valid: list[tuple[str, str, str]] = []
    for turn in history:
        if not isinstance(turn, dict):
            continue
        raw_resp = turn.get("response")
        resp: dict[str, Any] = raw_resp if isinstance(raw_resp, dict) else {}
        status = str(resp.get("status") or turn.get("status") or "").strip().lower()

        raw_winning = resp.get("winning_proof")
        winning: dict[str, Any] = raw_winning if isinstance(raw_winning, dict) else {}
        sql_raw = str(winning.get("sql") or turn.get("sql") or "").strip()
        sql_short = _truncate(sql_raw, 350) if sql_raw else ""

        answer = resp.get("answer") if "answer" in resp else turn.get("answer")

        # Skip empty error turns and unanswerable turns without SQL to avoid polluting rewrite prompts.
        if status == "error" and answer is None and not sql_short:
            continue
        if status == "unanswerable" and not sql_short:
            continue

        resolved_q = str(turn.get("resolved_question") or resp.get("resolved_question") or "").strip()
        raw_q = str(turn.get("question") or resp.get("question") or "").strip()
        q_text = _truncate(resolved_q or raw_q, 300)
        if not q_text:
            continue

        ans_summary = _summarize_answer(answer, status)
        valid.append((q_text, sql_short, ans_summary))

    if not valid:
        return ""

    recent = valid[-max_turns:]
    lines: list[str] = []
    for idx, (q_text, sql_short, ans_summary) in enumerate(recent, start=1):
        lines.append(f"Lượt {idx}:")
        lines.append(f"  Hỏi: {q_text}")
        if sql_short:
            lines.append(f"  SQL: {sql_short}")
        lines.append(f"  Đáp: {ans_summary}")
    return "\n".join(lines)


def _supports_timeout_kwargs(engine: Any) -> bool:
    if isinstance(engine, OpenAICompatEngine):
        return True
    try:
        sig = inspect.signature(engine.chat)
    except (TypeError, ValueError):
        return False
    params = sig.parameters
    return (
        "timeout_s" in params
        and "total_timeout_s" in params
        or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())
    )


def _clean_rewritten_output(raw_content: str, raw_text: str) -> str:
    candidate = (raw_content or "").strip()
    if not candidate:
        stripped = _THINK_RE.sub("", raw_text or "")
        if "</think>" in stripped:
            stripped = stripped.rsplit("</think>", 1)[1]
        candidate = stripped.strip()

    if not candidate:
        return ""

    non_empty_lines = [ln.strip() for ln in candidate.splitlines() if ln.strip()]
    if not non_empty_lines:
        return ""
    line = non_empty_lines[0]
    line = _PREFIX_RE.sub("", line).strip()
    if len(line) >= 2 and line[0] == line[-1] and line[0] in ('"', "'", "`"):
        line = line[1:-1].strip()
    line = _SPACE_RE.sub(" ", line).strip()
    return line


def _is_safe_rewritten(cleaned: str) -> bool:
    if not cleaned or len(cleaned) > 600:
        return False
    if _SQL_BLOCK_RE.match(cleaned) or _SQL_PAIR_RE.search(cleaned):
        return False
    return True


def rewrite_question(
    engine: Any,
    question: str,
    history: Sequence[dict[str, Any]] | None,
    *,
    as_of_date: str | None = None,
    call_timeout_s: float = 15.0,
    remaining_s: float = 30.0,
    max_turns: int = 3,
) -> tuple[str, bool]:
    """Rewrite a follow-up question into a standalone Vietnamese question.

    Returns `(resolved_question, llm_called)`. Never raises — falls back to the original
    `question` on timeout, HTTP error, or malformed/SQL-like model output.
    """
    orig = str(question or "").strip()
    if not orig or not history or not looks_followup(orig) or remaining_s <= 0:
        return question, False

    summary = summarize_history_turns(history, max_turns=max_turns)
    if not summary:
        return question, False

    user_parts = ["Lịch sử hội thoại gần nhất:", summary]
    if as_of_date:
        user_parts.append(f"\nNgày chốt số liệu hiện tại: {as_of_date}")
    user_parts.append(f"\nCâu hỏi mới cần viết lại: {orig}")

    messages = [
        {"role": "system", "content": SYSTEM_REWRITE},
        {"role": "user", "content": "\n".join(user_parts)},
    ]

    try:
        params = engine.params(n=1, temperature=0.0, max_tokens=256)
        if _supports_timeout_kwargs(engine):
            outs = engine.chat(
                [messages],
                params,
                thinking=False,
                timeout_s=min(float(call_timeout_s), float(remaining_s)),
                total_timeout_s=float(remaining_s),
            )
        else:
            outs = engine.chat([messages], params, thinking=False)
    except Exception:
        return question, True

    if not outs or not getattr(outs[0], "outputs", None):
        return question, True

    choice = outs[0].outputs[0]
    raw_content = str(getattr(choice, "content", "") or "")
    raw_text = str(getattr(choice, "text", "") or "")
    cleaned = _clean_rewritten_output(raw_content, raw_text)
    if not _is_safe_rewritten(cleaned):
        return question, True

    return cleaned, True
