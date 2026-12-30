"""From executed samples to one answer: answer keys that follow the scorer, the debt-question voting pool, the majority
vote and the decision to answer or abstain."""
import json
import unicodedata
from collections import Counter, defaultdict

from .hints import PERCENT_CUE
from .sqlexec import DEBT_CALL, parse
from .utils import norm


def top_votes(checked):
    return max(Counter(str(fp) for fp, _ in checked if fp).values(), default=0)


def fold(v):
    if isinstance(v, str):
        return " ".join("".join(c if c.isalnum() or c.isspace() else " " for c in unicodedata.normalize("NFC", v).lower()).split())
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else v


def answer_key(p):
    a, t = p.get("answer"), p["type"]
    if t in ("number", "percent") and isinstance(a, (int, float)) and not isinstance(a, bool):
        return json.dumps(["num", round(float(a), 2)])
    if t == "string" and isinstance(a, str):
        a = fold(a)
    elif t == "list" and isinstance(a, list):
        a = [fold(x) for x in a]
    elif t == "table" and isinstance(a, dict) and isinstance(a.get("rows"), list):
        a = [len(a.get("columns") or [])] + sorted(json.dumps([fold(x) for x in r], ensure_ascii=False, default=str) if isinstance(r, list) else str(r) for r in a["rows"])
    return json.dumps([t, a], ensure_ascii=False, default=str, sort_keys=True)


def debt_pool(texts, start, debt_q=False):
    uses = [bool(DEBT_CALL.search(parse(t.split("\n#REPAIR\n")[-1])[1] or "")) for t in texts]
    think = uses[start:]
    if (debt_q and any(uses)) or (think and sum(think) / len(think) >= .5):
        return [j for j, u in enumerate(uses) if u]
    return list(range(len(texts)))


def vote(preds, k, question=""):
    dump = lambda p: json.dumps(p, ensure_ascii=False, default=str, sort_keys=True)
    groups = defaultdict(list)
    for p in preds:
        if p:
            groups[answer_key(p)].append(p)
    if not groups:
        return {"type": "abstain"}, 0.0
    best = max(groups.values(), key=len)
    types = Counter(p["type"] for p in best)
    has_pct = bool(PERCENT_CUE.search(question) or PERCENT_CUE.search(norm(question))) if question else True
    if types["percent"] and types["number"] and types["percent"] == types["number"]:
        kind = "percent" if has_pct else "number"
    elif has_pct and types["percent"] and types["percent"] >= types["number"]:
        kind = "percent"
    else:
        kind = max(types, key=lambda k: types[k])
    pick = Counter(dump(p) for p in best if p["type"] == kind).most_common(1)[0][0]
    return json.loads(pick), len(best) / k


def _is_zero_or_empty(ans):
    v = ans.get("answer")
    zeros = isinstance(v, list) and v and all(isinstance(x, (int, float)) and not isinstance(x, bool) and x == 0 for x in v)
    return (
        v is None
        or v == []
        or (isinstance(v, (int, float)) and not isinstance(v, bool) and v == 0)
        or zeros
        or (ans.get("type") == "table" and not (isinstance(v, dict) and v.get("rows")))
    )


def decide(ans, conf, threshold):
    # Use explicit None / empty-list / numeric-zero checks to avoid False==0 in Python
    nil = _is_zero_or_empty(ans)
    return conf >= threshold and ans["type"] not in ("unanswerable", "abstain") and not (nil and ans["type"] != "boolean")


def effective_threshold(ans, voters, threshold):
    """Allow 5/12 (~0.417) acceptance for non-zero concrete answers with a clear vote margin over the runner-up."""
    if threshold > 0.50 or ans.get("type") in ("unanswerable", "abstain") or _is_zero_or_empty(ans):
        return threshold
    n_voters = len(voters)
    if n_voters < 8:
        return threshold
    groups = Counter(answer_key(p) for p in voters if p)
    if not groups:
        return threshold
    counts = sorted(groups.values(), reverse=True)
    top = counts[0]
    runner_up = counts[1] if len(counts) > 1 else 0
    margin = top - runner_up
    if top / n_voters < 5 / 12 - 1e-6:
        return threshold
    if (ans.get("type") in ("percent", "date", "table", "list") and margin >= 1) or (
        ans.get("type") in ("number", "string") and margin >= 2
    ):
        return 5 / 12 - 1e-6
    return threshold


def final_answer(ans, conf, threshold, out_of_range=False, answer_unanswerable=False):
    r = ({"type": "unanswerable", "reason": "period outside the shop's data dates"} if out_of_range
         else ans if decide(ans, conf, threshold) else {"type": "abstain"})
    if answer_unanswerable and not out_of_range and ans.get("type") == "unanswerable" and conf >= max(threshold, 0.58):
        r = ans
    return r
