"""Schema profiling, compact representation and intelligent schema pruning.

Solves the context overflow issue on large databases (e.g. dev_006 with 17 tables)
by prioritizing transaction & catalog tables, pruning empty/internal metadata columns,
and capping distinct sample values to guarantee prompt safety within context window.
"""
import json
import re

from .utils import quote

SYSTEM_TABLE_PATTERNS = re.compile(
    r"(?i)^(sqlite_|pg_|information_schema|sys|tmp_|temp_|__)"
)

# Core business keywords for retail data
CORE_TABLE_KEYWORDS = (
    "don", "hang", "hoa_don", "order", "sale", "san_pham", "product", "item",
    "chi_tiet", "detail", "line", "thanh_toan", "pay", "tra", "return", "khach",
    "customer", "thuoc", "gia", "price", "lo", "batch", "kho", "stock"
)

# Adaptive pruning thresholds (number of tables that get full/brief/signature treatment per pass)
_PASS2_FULL_TOP = 8   # Pass 2: top N tables keep sample values; rest get column-only listing
_PASS3_FULL_TOP = 5   # Pass 3: top N tables keep brief column listing; rest become one-line signatures


def is_system_or_empty_table(table_info: dict) -> bool:
    """Detect if table is an internal DB artifact or completely empty without schema value."""
    name = table_info.get("name", "")
    if SYSTEM_TABLE_PATTERNS.match(name):
        return True
    if table_info.get("rows", 0) == 0 and len(table_info.get("columns", [])) == 0:
        return True
    return False


def table_priority_score(table_info: dict) -> int:
    """Score table importance: transaction and catalog tables get higher priority."""
    name = table_info.get("name", "").lower()
    rows = table_info.get("rows", 0)
    score = 0

    for kw in CORE_TABLE_KEYWORDS:
        if kw in name:
            score += 10

    if rows > 1000:
        score += 20
    elif rows > 50:
        score += 5

    return score


def render_table_schema(t: dict, sample_limit: int = 25, show_samples: bool = True, max_val_len: int = 60) -> list[str]:
    lines = [f"TABLE {quote(t['name'])}  -- {t.get('rows', 0)} rows, from {t.get('source', '')}"]
    for col_info in t.get("columns", []):
        col, typ = col_info[0], col_info[1]
        d = col_info[2] if len(col_info) > 2 else None
        vals = col_info[3] if len(col_info) > 3 else []
        col_q = quote(col)

        if not show_samples or not vals:
            lines.append(f"  {col_q} {typ}")
        elif d is None and len(vals) == 2:
            lines.append(f"  {col_q} {typ}  range [{vals[0]} .. {vals[1]}]")
        elif d is not None:
            sample_vals = [str(v)[:max_val_len] for v in vals[:sample_limit]]
            if d <= sample_limit:
                lines.append(f"  {col_q} {typ}  values {json.dumps(sample_vals, ensure_ascii=False)}")
            else:
                lines.append(f"  {col_q} {typ}  {d} distinct, e.g. {json.dumps(sample_vals, ensure_ascii=False)}")
        else:
            lines.append(f"  {col_q} {typ}")
    return lines


def compact_schema_text(meta: dict, max_chars: int = 24000, max_distinct: int = 25) -> str:
    """Format schema into an intelligent, compact text representation.

    Preserves full fidelity (up to 25 distinct values, 60 chars per value, original table order)
    whenever the schema fits within max_chars, and adaptively prunes only oversized schemas.
    """
    tables = [t for t in meta.get("tables", []) if not is_system_or_empty_table(t)]
    if not tables:
        return "-- No tables found in schema."

    # Pass 0: Full-fidelity schema in original table order (matches reference schema_text when within budget)
    val_len = 60 if max_distinct >= 20 else 30
    lines = []
    for t in tables:
        lines.extend(render_table_schema(t, sample_limit=max_distinct, show_samples=True, max_val_len=val_len))
    text = "\n".join(lines)
    if len(text) <= max_chars:
        return text

    tables_sorted = sorted(tables, key=table_priority_score, reverse=True)

    # Pass 1: Compact schema (up to 5 sample values, 30 chars each)
    lines = []
    for t in tables_sorted:
        lines.extend(render_table_schema(t, sample_limit=min(max_distinct, 5), show_samples=True, max_val_len=30))
    text = "\n".join(lines)
    if len(text) <= max_chars:
        return text

    # Pass 2: Keep samples only for top core tables; omit samples for secondary tables
    lines = []
    top_core = tables_sorted[:_PASS2_FULL_TOP]
    secondary = tables_sorted[_PASS2_FULL_TOP:]
    for t in top_core:
        lines.extend(render_table_schema(t, sample_limit=3, show_samples=True, max_val_len=30))
    for t in secondary:
        lines.extend(render_table_schema(t, sample_limit=0, show_samples=False, max_val_len=30))
    text = "\n".join(lines)
    if len(text) <= max_chars:
        return text

    # Pass 3: Maximum condensation for extremely large schemas (>15 large tables)
    lines = []
    for i, t in enumerate(tables_sorted):
        t_name = quote(t["name"])
        rows = t.get("rows", 0)
        if i < _PASS3_FULL_TOP:
            # Top core tables keep brief column listings
            lines.extend(render_table_schema(t, sample_limit=2, show_samples=True, max_val_len=30))
        else:
            # Other tables emitted as compact signatures
            cols_summary = ", ".join(f"{quote(c[0])} {c[1]}" for c in t.get("columns", []))
            lines.append(f"TABLE {t_name} ({cols_summary})  -- {rows} rows")
    text = "\n".join(lines)
    if len(text) <= max_chars:
        return text

    # Pass 4: Strict character budget enforcement (prioritizing transaction & core tables)
    budget_lines = []
    cur_len = 0
    omitted = []
    for i, t in enumerate(tables_sorted):
        t_name = quote(t["name"])
        rows = t.get("rows", 0)
        cols_summary = ", ".join(f"{quote(c[0])} {c[1]}" for c in t.get("columns", []))
        entry = (f"TABLE {t_name} ({cols_summary})  -- {rows} rows" if i >= 3
                 else "\n".join(render_table_schema(t, sample_limit=0, show_samples=False, max_val_len=30)))
        # Reserve room for potential omission note
        if cur_len + len(entry) + 150 <= max_chars:
            budget_lines.append(entry)
            cur_len += len(entry) + 1
        else:
            omitted.append(t_name)

    if omitted:
        budget_lines.append(f"-- {len(omitted)} secondary lookup tables omitted to fit prompt budget: {', '.join(omitted[:10])}")
    return "\n".join(budget_lines)
