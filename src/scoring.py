"""Local evaluation: Penalized Accuracy scorer for offline debugging.

Scoring rules (from the official rulebook):
  - Correct answer     : +1
  - Abstain / skipped  : 0
  - Wrong answer       : -1

Usage:
    from src.scoring import evaluate
    score, details = evaluate("output/submission.jsonl", "data/public_test/questions.jsonl",
                              "data/public_test/answers.jsonl")
    print(f"Score: {score['penalized_accuracy']:.4f}  ({score['correct']}/{score['total']} correct)")

Or from CLI:
    python -m src.scoring --submission output/submission.jsonl \
                          --questions data/public_test/questions.jsonl \
                          --answers   data/public_test/answers.jsonl
"""
from __future__ import annotations

import argparse
import json
import math
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any


# ---------------------------------------------------------------------------
# Answer normalisation (mirrors voting.answer_key logic)
# ---------------------------------------------------------------------------

def _fold(v: Any) -> Any:
    """Canonical form of a string answer (case/accent/spacing-insensitive)."""
    if isinstance(v, str):
        return " ".join(
            "".join(c if c.isalnum() or c.isspace() else " "
                    for c in unicodedata.normalize("NFC", v).lower()).split()
        )
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else v


def _num_eq(a: Any, b: Any, rtol: float = 1e-9) -> bool:
    """Compare two numbers with exact floating-point tolerance by default (per rulebook)."""
    if not (isinstance(a, (int, float)) and isinstance(b, (int, float))):
        return False
    if isinstance(a, bool) or isinstance(b, bool):
        return a == b
    fa, fb = float(a), float(b)
    if fa == fb == 0:
        return True
    if rtol <= 1e-5:
        return math.isclose(fa, fb, rel_tol=rtol, abs_tol=1e-6)
    return abs(fa - fb) <= rtol * max(abs(fa), abs(fb))


def _str_eq(a: Any, b: Any) -> bool:
    return _fold(a) == _fold(b)


def _list_eq(a: list, b: list, rtol: float = 1e-9) -> bool:
    if len(a) != len(b):
        return False
    return all(_val_eq(x, y, rtol=rtol) for x, y in zip(a, b))


def _table_eq(a: dict, b: dict, rtol: float = 1e-9) -> bool:
    ac, bc = a.get("columns", []), b.get("columns", [])
    if not (isinstance(ac, list) and isinstance(bc, list)):
        return False
    if len(ac) != len(bc):
        return False
    ar, br = a.get("rows", []), b.get("rows", [])
    if len(ar) != len(br):
        return False
    # Validate each row has the required number of cells matching column count
    if any(not isinstance(r, list) or len(r) != len(ac) for r in ar + br if isinstance(r, list)):
        return False
    # Align columns if they are a permutation of each other
    an = [_fold(c) for c in ac]
    bn = [_fold(c) for c in bc]
    indices = [an.index(c) for c in bn] if len(set(an)) == len(an) and set(an) == set(bn) else list(range(len(bc)))
    aligned_a = [[r[i] for i in indices] for r in ar]
    row_key = lambda r: json.dumps([_fold(x) for x in r], ensure_ascii=False, default=str, sort_keys=True)
    sa = sorted(aligned_a, key=row_key)
    sb = sorted(br, key=row_key)
    return all(len(ra) == len(rb) and all(_val_eq(x, y, rtol=rtol) for x, y in zip(ra, rb)) for ra, rb in zip(sa, sb))


def _table_eq_with_row_aliases(
    a: dict,
    b: dict,
    row_aliases: list,
    rtol: float = 1e-9,
) -> bool:
    """Match tables when `row_aliases[i]` lists alternate identifiers for row `i` col 0."""
    ac, bc = a.get("columns", []), b.get("columns", [])
    if not (isinstance(ac, list) and isinstance(bc, list)) or len(ac) != len(bc) or len(ac) == 0:
        return False
    ar, br = a.get("rows", []), b.get("rows", [])
    if not (isinstance(ar, list) and isinstance(br, list)) or len(ar) != len(br) or len(row_aliases) != len(br):
        return False
    if any(not isinstance(r, list) or len(r) != len(ac) for r in ar + br):
        return False
    an = [_fold(c) for c in ac]
    bn = [_fold(c) for c in bc]
    indices = [an.index(c) for c in bn] if len(set(an)) == len(an) and set(an) == set(bn) else list(range(len(bc)))
    aligned_a = [[r[i] for i in indices] for r in ar]
    used: set[int] = set()
    for gb, aliases in zip(br, row_aliases):
        cands = [gb[0]] + [al for al in (aliases if isinstance(aliases, list) else [])]
        matched_idx = None
        for idx, ra in enumerate(aligned_a):
            if idx in used:
                continue
            col0_ok = any(
                _str_eq(ra[0], c) if isinstance(ra[0], str) and isinstance(c, str) else _val_eq(ra[0], c, rtol=rtol)
                for c in cands
            )
            if col0_ok and all(_val_eq(x, y, rtol=rtol) for x, y in zip(ra[1:], gb[1:])):
                matched_idx = idx
                break
        if matched_idx is None:
            return False
        used.add(matched_idx)
    return True


def _val_eq(a: Any, b: Any, rtol: float = 1e-9) -> bool:
    if isinstance(a, bool) and isinstance(b, bool):
        return a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return _num_eq(a, b, rtol=rtol)
    if isinstance(a, str) and isinstance(b, str):
        return _str_eq(a, b)
    return a == b


def answers_match(pred: dict, gold: dict, rtol: float = 1e-9) -> bool:
    """Return True if the prediction matches the gold answer."""
    pt, pa = pred.get("type"), pred.get("answer")
    gt, ga = gold.get("type"), gold.get("answer")

    # Abstain / unanswerable handling
    if pt in ("abstain",):
        return False  # abstain → 0 points, never compared
    if pt == "unanswerable" and gt == "unanswerable":
        return True

    if pt != gt:
        # Allow number ↔ percent confusion if values match
        if set([pt, gt]) == {"number", "percent"}:
            return _num_eq(pa, ga, rtol=rtol)
        return False

    if pt in ("number", "percent"):
        return _num_eq(pa, ga, rtol=rtol)
    if pt == "string":
        return _str_eq(pa, ga)
    if pt == "date":
        return str(pa) == str(ga)
    if pt == "boolean":
        return bool(pa) == bool(ga)
    if pt == "list":
        if not (isinstance(pa, list) and isinstance(ga, list)):
            return False
        # Lists may also appear as aliases (official scorer checks alias sets)
        aliases_gold = [ga] + gold.get("alias", [])
        return any(_list_eq(pa, ag, rtol=rtol) for ag in aliases_gold)
    if pt == "table":
        if not (isinstance(pa, dict) and isinstance(ga, dict)):
            return False
        if _table_eq(pa, ga, rtol=rtol):
            return True
        raw_aliases = gold.get("alias") or []
        if not isinstance(raw_aliases, list):
            return False
        for ag in raw_aliases:
            if isinstance(ag, dict) and _table_eq(pa, ag, rtol=rtol):
                return True
        if raw_aliases and all(isinstance(ag, list) for ag in raw_aliases):
            return _table_eq_with_row_aliases(pa, ga, raw_aliases, rtol=rtol)
        return False
    return False


# ---------------------------------------------------------------------------
# Evaluate
# ---------------------------------------------------------------------------

def evaluate(submission: Path | str, questions: Path | str, answers: Path | str, rtol: float = 1e-9):
    """Compute Penalized Accuracy against a ground-truth answers file.

    Args:
        submission: Path to submission.jsonl produced by the pipeline.
        questions:  Path to questions.jsonl (used to get ordered question ids).
        answers:    Path to answers.jsonl (gold labels).
        rtol:       Relative numeric tolerance (default 1e-9 for exact FP match per rulebook).

    Returns:
        (metrics_dict, per_question_list)
        metrics_dict keys: total, answered, abstained, correct, wrong,
                           penalized_accuracy, raw_accuracy, abstain_rate
        per_question_list: one dict per question with id, type, correct, points
    """
    submission, questions, answers = Path(submission), Path(questions), Path(answers)

    qs = {r["id"]: r for r in _load_jsonl(questions)}
    gold = {r["id"]: r for r in _load_jsonl(answers)}
    preds = {r["id"]: r for r in _load_jsonl(submission)}

    total = len(qs)
    details = []
    correct = wrong = abstained = 0

    for qid, q in qs.items():
        pred = preds.get(qid, {"type": "abstain"})
        g = gold.get(qid)
        if g is None:
            continue  # no gold label for this question

        is_abstain = pred.get("type") in ("abstain", None)
        if is_abstain:
            abstained += 1
            points = 0
            is_correct = False
        elif answers_match(pred, g, rtol=rtol):
            correct += 1
            points = 1
            is_correct = True
        else:
            wrong += 1
            points = -1
            is_correct = False

        details.append({
            "id": qid,
            "question": q.get("question", ""),
            "gold_type": g.get("type"),
            "pred_type": pred.get("type"),
            "correct": is_correct,
            "abstain": is_abstain,
            "points": points,
        })

    answered = correct + wrong
    score = (correct - wrong) / total if total else 0.0
    raw_acc = correct / answered if answered else 0.0

    metrics = {
        "total": total,
        "answered": answered,
        "abstained": abstained,
        "correct": correct,
        "wrong": wrong,
        "penalized_accuracy": round(score, 6),
        "raw_accuracy": round(raw_acc, 6),
        "abstain_rate": round(abstained / total, 4) if total else 0.0,
    }
    return metrics, details


def _load_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8-sig").splitlines() if line.strip()]


def print_report(metrics: dict, details: list, top_n: int = 10) -> None:
    """Print a human-readable evaluation report."""
    print("=" * 60)
    print(f"{'Penalized Accuracy':30s}: {metrics['penalized_accuracy']:.4f}")
    print(f"{'Raw Accuracy (answered only)':30s}: {metrics['raw_accuracy']:.4f}")
    print(f"{'Total questions':30s}: {metrics['total']}")
    print(f"{'Answered':30s}: {metrics['answered']}")
    print(f"{'Abstained':30s}: {metrics['abstained']}  ({metrics['abstain_rate']:.1%})")
    print(f"{'Correct':30s}: {metrics['correct']}")
    print(f"{'Wrong':30s}: {metrics['wrong']}")
    print("=" * 60)

    # Type breakdown
    by_type: dict[str, Counter] = defaultdict(Counter)
    for d in details:
        t = d["gold_type"] or "?"
        by_type[t]["total"] += 1
        if d["correct"]:
            by_type[t]["correct"] += 1
        elif d["abstain"]:
            by_type[t]["abstain"] += 1
        else:
            by_type[t]["wrong"] += 1
    print("\nBreakdown by answer type:")
    print(f"  {'type':12s} {'total':>6} {'correct':>8} {'wrong':>6} {'abstain':>8} {'acc':>7}")
    for t, c in sorted(by_type.items()):
        acc = c["correct"] / c["total"] if c["total"] else 0
        print(f"  {t:12s} {c['total']:>6} {c['correct']:>8} {c['wrong']:>6} {c['abstain']:>8} {acc:>7.1%}")

    # Wrong answers sample
    wrong = [d for d in details if not d["correct"] and not d["abstain"]]
    if wrong:
        print(f"\nSample wrong answers ({min(top_n, len(wrong))} of {len(wrong)}):")
        for d in wrong[:top_n]:
            print(f"  [{d['id']}] gt={d['gold_type']} pred={d['pred_type']}  Q: {d['question'][:80]}")


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def _cli():
    p = argparse.ArgumentParser(description="SheetProof local evaluation (Penalized Accuracy)")
    p.add_argument("--submission", type=Path, required=True, help="submission.jsonl from inference")
    p.add_argument("--questions", type=Path, required=True, help="questions.jsonl")
    p.add_argument("--answers", type=Path, required=True, help="answers.jsonl (ground truth)")
    p.add_argument("--top-n", type=int, default=10, help="Number of wrong answers to show")
    p.add_argument("--rtol", type=float, default=1e-9, help="Relative tolerance for float comparisons")
    p.add_argument("--json", action="store_true", help="Print metrics as JSON")
    a = p.parse_args()
    metrics, details = evaluate(a.submission, a.questions, a.answers, rtol=a.rtol)
    if a.json:
        print(json.dumps(metrics, indent=2))
    else:
        print_report(metrics, details, top_n=a.top_n)


if __name__ == "__main__":
    _cli()
