"""Unit tests for local scoring (Penalized Accuracy)."""
import json
import tempfile
from pathlib import Path

import pytest

from src.scoring import answers_match, evaluate


# ---------------------------------------------------------------------------
# answers_match
# ---------------------------------------------------------------------------

def test_number_exact():
    assert answers_match({"type": "number", "answer": 350000}, {"type": "number", "answer": 350000})


def test_number_exact_default_rejects_1pct():
    assert not answers_match({"type": "number", "answer": 350000}, {"type": "number", "answer": 350001})
    assert not answers_match({"type": "number", "answer": 15000000}, {"type": "number", "answer": 15000010})
    assert answers_match({"type": "number", "answer": 350000.0000001}, {"type": "number", "answer": 350000})


def test_number_within_1pct_tolerance():
    assert answers_match({"type": "number", "answer": 350000}, {"type": "number", "answer": 353499}, rtol=0.01)


def test_number_outside_tolerance():
    assert not answers_match({"type": "number", "answer": 350000}, {"type": "number", "answer": 400000})


def test_boolean_false_is_not_zero():
    """False must not be confused with 0."""
    assert answers_match({"type": "boolean", "answer": False}, {"type": "boolean", "answer": False})
    assert not answers_match({"type": "boolean", "answer": False}, {"type": "boolean", "answer": True})
    assert not answers_match({"type": "number", "answer": 0}, {"type": "boolean", "answer": False})


def test_string_case_insensitive():
    assert answers_match({"type": "string", "answer": "Fugacar 500mg"}, {"type": "string", "answer": "fugacar  500mg"})


def test_list_match():
    assert answers_match({"type": "list", "answer": [100, 200, 300]}, {"type": "list", "answer": [100, 200, 300]})


def test_list_order_matters():
    assert not answers_match({"type": "list", "answer": [100, 200]}, {"type": "list", "answer": [200, 100]})


def test_list_alias():
    gold = {"type": "list", "answer": [100, 200], "alias": [[200, 100]]}
    assert answers_match({"type": "list", "answer": [200, 100]}, gold)


def test_abstain_never_correct():
    assert not answers_match({"type": "abstain"}, {"type": "number", "answer": 100})


def test_unanswerable_match():
    assert answers_match({"type": "unanswerable"}, {"type": "unanswerable"})


def test_type_mismatch():
    assert not answers_match({"type": "string", "answer": "abc"}, {"type": "number", "answer": 123})


def test_table_match_with_columns():
    t1 = {"columns": ["Tên KH", "Số tiền"], "rows": [["Nguyễn Văn A", 500000], ["Trần Thị B", 200000]]}
    t2 = {"columns": ["ten_kh", "so_tien"], "rows": [["Trần Thị B", 200000], ["Nguyễn Văn A", 500000]]}
    assert answers_match({"type": "table", "answer": t1}, {"type": "table", "answer": t2})


def test_table_mismatch_different_column_count():
    t1 = {"columns": ["Tên KH"], "rows": [["Nguyễn Văn A"]]}
    t2 = {"columns": ["Tên KH", "Số tiền"], "rows": [["Nguyễn Văn A", 500000]]}
    assert not answers_match({"type": "table", "answer": t1}, {"type": "table", "answer": t2})


def test_table_mismatch_different_cells():
    t1 = {"columns": ["Tên KH", "Số tiền"], "rows": [["Nguyễn Văn A", 500000]]}
    t2 = {"columns": ["Tên KH", "Số tiền"], "rows": [["Nguyễn Văn A", 999999]]}
    assert not answers_match({"type": "table", "answer": t1}, {"type": "table", "answer": t2})


def test_table_per_row_alias_mismatch_no_crash():
    """Reproduces q_0a76d3680594: gold table alias holds per-row IDs/names, not table dicts."""
    gold = {
        "type": "table",
        "answer": {
            "columns": ["khach_hang", "so_tien_no"],
            "rows": [["Đỗ Đức An", 404500], ["Dương Tâm Bích", 158600]],
        },
        "alias": [["KH0124"], ["KH0233"]],
    }
    pred = {
        "type": "table",
        "answer": {
            "columns": ["TenGoi", "remaining_debt"],
            "rows": [["Đỗ Đức An", 1325900], ["Dương Tâm Bích", 158600]],
        },
    }
    assert not answers_match(pred, gold)


def test_table_per_row_alias_matches_code():
    gold = {
        "type": "table",
        "answer": {
            "columns": ["khach_hang", "so_tien_no"],
            "rows": [["Đỗ Đức An", 404500], ["Tạ Hiếu Thu", 1025500]],
        },
        "alias": [["KH0124"], ["KH0203", "Ta Hieu Thu"]],
    }
    pred = {
        "type": "table",
        "answer": {
            "columns": ["khach_hang", "so_tien_no"],
            "rows": [["Ta Hieu Thu", 1025500], ["KH0124", 404500]],
        },
    }
    assert answers_match(pred, gold)


def test_table_dict_alias_still_supported():
    gold = {
        "type": "table",
        "answer": {"columns": ["khach_hang", "so_tien_no"], "rows": [["Đỗ Đức An", 404500]]},
        "alias": [{"columns": ["ma_kh", "no"], "rows": [["KH0124", 404500]]}],
    }
    pred = {"type": "table", "answer": {"columns": ["ma_kh", "no"], "rows": [["KH0124", 404500]]}}
    assert answers_match(pred, gold)




# ---------------------------------------------------------------------------
# evaluate
# ---------------------------------------------------------------------------

def _write_jsonl(path, rows):
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def test_evaluate_perfect_score():
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        qs = [{"id": "q1"}, {"id": "q2"}, {"id": "q3"}]
        gold = [
            {"id": "q1", "type": "number", "answer": 100, "alias": []},
            {"id": "q2", "type": "boolean", "answer": True, "alias": []},
            {"id": "q3", "type": "string", "answer": "Foo", "alias": []},
        ]
        pred = [
            {"id": "q1", "type": "number", "answer": 100},
            {"id": "q2", "type": "boolean", "answer": True},
            {"id": "q3", "type": "string", "answer": "foo"},  # case-insensitive match
        ]
        _write_jsonl(d / "q.jsonl", qs)
        _write_jsonl(d / "a.jsonl", gold)
        _write_jsonl(d / "s.jsonl", pred)
        m, _ = evaluate(d / "s.jsonl", d / "q.jsonl", d / "a.jsonl")
        assert m["correct"] == 3
        assert m["wrong"] == 0
        assert m["penalized_accuracy"] == pytest.approx(1.0)


def test_evaluate_abstain_zero_points():
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        qs = [{"id": "q1"}]
        gold = [{"id": "q1", "type": "number", "answer": 100, "alias": []}]
        pred = [{"id": "q1", "type": "abstain"}]
        _write_jsonl(d / "q.jsonl", qs)
        _write_jsonl(d / "a.jsonl", gold)
        _write_jsonl(d / "s.jsonl", pred)
        m, _ = evaluate(d / "s.jsonl", d / "q.jsonl", d / "a.jsonl")
        assert m["correct"] == 0
        assert m["wrong"] == 0
        assert m["abstained"] == 1
        assert m["penalized_accuracy"] == pytest.approx(0.0)


def test_evaluate_wrong_negative():
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        qs = [{"id": "q1"}]
        gold = [{"id": "q1", "type": "number", "answer": 100, "alias": []}]
        pred = [{"id": "q1", "type": "number", "answer": 999}]
        _write_jsonl(d / "q.jsonl", qs)
        _write_jsonl(d / "a.jsonl", gold)
        _write_jsonl(d / "s.jsonl", pred)
        m, _ = evaluate(d / "s.jsonl", d / "q.jsonl", d / "a.jsonl")
        assert m["wrong"] == 1
        assert m["penalized_accuracy"] == pytest.approx(-1.0)


def test_evaluate_mixed():
    with tempfile.TemporaryDirectory() as d:
        d = Path(d)
        qs = [{"id": f"q{i}"} for i in range(4)]
        gold = [
            {"id": "q0", "type": "number", "answer": 100, "alias": []},
            {"id": "q1", "type": "number", "answer": 200, "alias": []},
            {"id": "q2", "type": "number", "answer": 300, "alias": []},
            {"id": "q3", "type": "number", "answer": 400, "alias": []},
        ]
        pred = [
            {"id": "q0", "type": "number", "answer": 100},   # correct   +1
            {"id": "q1", "type": "number", "answer": 999},   # wrong     -1
            {"id": "q2", "type": "abstain"},                  # abstain    0
            {"id": "q3", "type": "number", "answer": 400},   # correct   +1
        ]
        _write_jsonl(d / "q.jsonl", qs)
        _write_jsonl(d / "a.jsonl", gold)
        _write_jsonl(d / "s.jsonl", pred)
        m, _ = evaluate(d / "s.jsonl", d / "q.jsonl", d / "a.jsonl")
        assert m["correct"] == 2
        assert m["wrong"] == 1
        assert m["abstained"] == 1
        # (2 - 1) / 4 = 0.25
        assert m["penalized_accuracy"] == pytest.approx(0.25)
