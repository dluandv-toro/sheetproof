"""Known text values and missing equality filter detection for SheetProof SQL verification."""
from __future__ import annotations

import re
from difflib import get_close_matches
from typing import Any

from .utils import norm, quote

_EQ_LITERAL_RE = re.compile(r"(?<![<>!])=\s*'([^']+)'")
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}(?:-\d{2})?$")


def known_values(db, *, max_distinct: int = 50000) -> dict[str, str]:
    """Return `norm(value) -> original_value` across raw and canonical VARCHAR columns."""
    known: dict[str, str] = {}
    cols = db.execute(
        "SELECT table_name, column_name FROM information_schema.columns "
        "WHERE table_schema = 'main' AND data_type = 'VARCHAR' "
        "AND table_name <> 'calendar' "
        "AND NOT starts_with(table_name, '_') "
        "AND NOT ends_with(table_name, '__excluded') "
        "AND NOT starts_with(column_name, '__') "
        "ORDER BY 1, 2"
    ).fetchall()
    for tab, col in cols:
        rows = db.execute(
            f"SELECT DISTINCT {quote(col)} FROM {quote(tab)} "
            f"WHERE {quote(col)} IS NOT NULL LIMIT {int(max_distinct)}"
        ).fetchall()
        for (val,) in rows:
            s = str(val)
            k = norm(s)
            if k:
                known.setdefault(k, s)
    return known


def missing_filters(
    sql: str,
    known: dict[str, str],
    *,
    cutoff: float = 0.75,
) -> list[dict[str, Any]]:
    """Find equality string literals absent from `known` and suggest closest existing spellings."""
    if not sql:
        return []
    out: list[dict[str, Any]] = []
    keys = list(known.keys())
    for lit in dict.fromkeys(_EQ_LITERAL_RE.findall(sql)):
        stripped = lit.strip()
        if not stripped or _ISO_DATE_RE.fullmatch(stripped):
            continue
        k = norm(stripped)
        if not k or k.isdigit() or k in known:
            continue
        near = get_close_matches(k, keys, n=1, cutoff=cutoff)
        out.append({"value": lit, "suggestion": known[near[0]] if near else None})
    return out
