"""Executing one sample: parse its TYPE line and SQL, run the query read-only with a timeout, turn the result into a typed
answer, and reject results the rulebook makes implausible (the error goes back to the model in a repair turn)."""
import math
import re
import threading
import time
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

import sqlglot
from sqlglot import errors as sqlglot_errors
from sqlglot import exp

from .contracts import TrapWarning
from .hints import DEBT_WORDS, GROSS_PROFIT, NET_PROFIT, PERCENT_CUE
from .utils import norm

DEBT_CALL = re.compile(r"debt_(at|new|repaid)\s*\(")
TYPES = ("number", "percent", "string", "date", "boolean", "list", "table", "unanswerable")

_READONLY_ROOT_TYPES = tuple(
    cls
    for cls in (
        getattr(exp, name, None)
        for name in ("Select", "Union", "Intersect", "Except", "Subquery")
    )
    if cls is not None
)

# Resolve dynamically so upgrades/downgrades of sqlglot never raise AttributeError.
_FORBIDDEN_AST_NODE_NAMES = (
    "Insert", "Update", "Delete", "Create", "Drop", "Alter", "AlterColumn",
    "AlterIndex", "AlterSet", "Merge", "TruncateTable", "Copy", "Attach",
    "Detach", "Pragma", "Set", "SetItem", "Command", "LoadData", "Grant",
    "Revoke", "Transaction", "Commit", "Rollback", "Use", "Into", "Export",
    "Import", "Install", "Load", "Call", "Analyze", "Vacuum", "Refresh",
    "Execute", "Prepare", "Deallocate", "Describe", "Show",
)
_FORBIDDEN_AST_NODES = tuple(
    cls
    for cls in (getattr(exp, name, None) for name in _FORBIDDEN_AST_NODE_NAMES)
    if cls is not None
)

_FORBIDDEN_FUNCTIONS = frozenset({
    "read_csv", "read_csv_auto", "read_parquet", "read_json", "read_json_auto",
    "read_json_objects", "read_json_objects_auto", "read_ndjson", "read_ndjson_auto",
    "read_ndjson_objects", "read_blob", "read_text", "read_excel", "read_xlsx",
    "read_avro", "read_orc", "read_xml", "parquet_scan", "parquet_metadata",
    "parquet_schema", "parquet_file_metadata", "parquet_kv_metadata", "csv_scan",
    "scan_csv", "json_scan", "sqlite_scan", "sqlite_attach", "postgres_scan",
    "postgres_query", "mysql_scan", "mysql_query", "odbc_scan", "httpfs", "glob",
    "duckdb_extensions", "duckdb_settings", "duckdb_secrets", "duckdb_databases",
    "duckdb_logs", "duckdb_temporary_files", "duckdb_memory", "which_secret",
    "current_setting", "set_config", "getenv", "load_aws_credentials", "st_read",
    "st_readosm", "sniff_csv", "query", "query_table", "copy_to", "export_database",
    "import_database", "install", "load", "attach", "detach", "pragma", "call",
})
_FORBIDDEN_FUNC_PREFIXES = ("read_", "pragma_", "iceberg_", "delta_", "excel_")
_FORBIDDEN_FUNC_SUFFIXES = ("_scan",)
_SERIES_TABLE_FUNCS = frozenset({"generate_series", "range"})


def _strip_comments_and_mask_strings(sql: str) -> tuple[str, str]:
    """Return `(sql_without_comments, sql_without_comments_and_masked_string_literals)`."""
    no_comments: list[str] = []
    masked: list[str] = []
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        nxt = sql[i + 1] if i + 1 < n else ""
        # Line comment: -- ... \n
        if ch == "-" and nxt == "-":
            i += 2
            while i < n and sql[i] != "\n":
                i += 1
            no_comments.append(" ")
            masked.append(" ")
            continue
        # Block comment: /* ... */
        if ch == "/" and nxt == "*":
            i += 2
            while i + 1 < n and not (sql[i] == "*" and sql[i + 1] == "/"):
                i += 1
            i += 2 if i + 1 < n else n - i
            no_comments.append(" ")
            masked.append(" ")
            continue
        # Single-quoted string literal ('' escaped quote)
        if ch == "'":
            start = i
            i += 1
            while i < n:
                if sql[i] == "'":
                    if i + 1 < n and sql[i + 1] == "'":
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            literal = sql[start:i]
            no_comments.append(literal)
            masked.append("''")
            continue
        # Double-quoted identifier ("" escaped quote)
        if ch == '"':
            start = i
            i += 1
            while i < n:
                if sql[i] == '"':
                    if i + 1 < n and sql[i + 1] == '"':
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            ident = sql[start:i]
            no_comments.append(ident)
            masked.append(ident)
            continue
        no_comments.append(ch)
        masked.append(ch)
        i += 1
    return "".join(no_comments), "".join(masked)


def _is_forbidden_function_name(name: str) -> bool:
    low = (name or "").strip().lower()
    if not low or low == "anonymous":
        return False
    if low in _FORBIDDEN_FUNCTIONS:
        return True
    if low.startswith(_FORBIDDEN_FUNC_PREFIXES) or low.endswith(_FORBIDDEN_FUNC_SUFFIXES):
        return True
    return False


def _candidate_func_names(node: Any) -> list[str]:
    names: list[str] = []
    if isinstance(node, exp.Anonymous):
        if isinstance(node.name, str) and node.name:
            names.append(node.name)
    else:
        try:
            sql_name = node.sql_name()
            if isinstance(sql_name, str) and sql_name:
                names.append(sql_name)
        except Exception:
            pass
        cls_name = type(node).__name__
        if cls_name:
            names.append(cls_name)
    return names


def parse(text):
    if "<think>" in text:
        if "</think>" not in text:
            return None, None
        text = text.split("</think>")[-1]
    t = re.search(r"TYPE:\s*([a-z]+)", text)
    s = re.findall(r"```(?:sql)?\s*(.*?)```", text, re.S)
    return (t.group(1) if t else None), (s[-1].strip() if s else None)


def cell(v):
    if isinstance(v, (list, tuple)):
        return [cell(x) for x in v]
    if isinstance(v, dict):
        return {str(k): cell(x) for k, x in v.items()}
    if isinstance(v, Decimal):
        v = float(v)
    if isinstance(v, float):
        if not math.isfinite(v):
            raise ValueError("non-finite number")
        return int(v) if v.is_integer() else round(v, 4)
    if isinstance(v, (datetime, date)):
        return v.isoformat()[:10]
    return v


def run_sql(db, sql, timeout: float = 20):
    done = threading.Event()
    timed_out = False

    def _watchdog():
        nonlocal timed_out
        if not done.wait(timeout):
            timed_out = True
            while not done.is_set():
                try:
                    db.interrupt()
                except Exception:
                    pass
                if done.wait(0.1):
                    break

    watcher = threading.Thread(target=_watchdog, daemon=True)
    watcher.start()
    try:
        cur = db.execute(sql)
        names = [c[0] for c in cur.description]
        rows = cur.fetchmany(2001)
        if timed_out:
            raise TimeoutError(f"SQL query timed out after {timeout}s")
    finally:
        done.set()
        watcher.join(timeout=0.5)
    if len(rows) > 2000:
        raise ValueError("result too large")
    return names, [[cell(v) for v in r] for r in rows]


def to_answer(kind, names, rows):
    if kind == "table":
        if not rows:
            raise ValueError("table is empty (check filters/JOIN keys)")
        if any(c is None for r in rows for c in r):
            raise ValueError("a table cell is NULL (check filters/JOIN keys)")
        return {"columns": names, "rows": rows}
    if kind == "list":
        if len(names) == 1:
            out = [r[0] for r in rows]
        elif len(rows) == 1:
            out = rows[0]
        else:
            raise ValueError(f"list needs one column, got {names}")
        if any(x is None for x in out):
            raise ValueError("a list item is NULL (check filters/values)")
        if any(isinstance(x, (bool, list, dict)) for x in out):
            raise ValueError("every list item must be one name or number (one row per item, one column)")
        return out
    if len(rows) != 1 or len(names) != 1:
        raise ValueError(f"expected one cell, got {len(rows)} rows x {names}")
    v = rows[0][0]
    if v is None:
        raise ValueError("result is NULL (check filters/values)")
    if kind in ("number", "percent"):
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            raise ValueError("expected a number")
        v = float(Decimal(str(v)).quantize(Decimal("1" if kind == "number" and abs(v) >= 1000 else ".01"), rounding=ROUND_HALF_UP))
        return int(v) if v.is_integer() else v
    if kind == "boolean":
        if not isinstance(v, bool):
            raise ValueError("expected boolean")
        return v
    v = str(v)
    if kind == "date" and not re.fullmatch(r"\d{4}-\d{2}(-\d{2})?", v):
        raise ValueError("date must be YYYY-MM-DD or YYYY-MM")
    return v


CHANGE = re.compile(
    r"(?:^|_)(?:(?<!qua_)tang(?!_kem)|giam(?!_(?:dau|gia|can|beo|mo|sot))|"
    r"thay_doi|hon_hay_kem|cao_hay_thap|len_xuong|tang_truong|chenh_lech)(?:_|$)"
)
# Exclude 'tặng' (gift) and 'tầng' (floor), which fold to 'tang' after accent stripping.
NOT_RISE = re.compile(r"(?i)t[ặầ]ng")


def asks_change(question: str) -> bool:
    """Return True when the question asks for a directional change/difference (not tặng/tầng)."""
    return bool(CHANGE.search(norm(NOT_RISE.sub("x", question or ""))))


class ReadOnlySqlError(ValueError):
    """Raised when SQL violates the read-only sandbox (Guard 2)."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def validate_readonly_sql(sql: str, *, allow_from_first: bool = True) -> str:
    """Validate that `sql` is a single read-only query via sqlglot DuckDB AST (Guard 2)."""
    if not isinstance(sql, str) or not sql.strip():
        raise ReadOnlySqlError("need one read-only SELECT query in ```sql``` (no write or file-reading operations)")
    no_comments, masked = _strip_comments_and_mask_strings(sql)
    clean_masked = masked.strip().rstrip(";").strip()
    clean_sql = no_comments.strip().rstrip(";").strip()
    if not clean_masked:
        raise ReadOnlySqlError("need one read-only SELECT query in ```sql``` (no write or file-reading operations)")
    if ";" in clean_masked:
        raise ReadOnlySqlError("multiple SQL statements are not allowed in read-only sandbox")
    start_pat = r"(?is)^(?:with|select|from|\()" if allow_from_first else r"(?is)^(?:with|select|\()"
    if not re.match(start_pat, clean_masked):
        raise ReadOnlySqlError("need one read-only SELECT query in ```sql``` (no write or file-reading operations)")

    # Parse clean_masked so single-quoted file replacement scans (e.g. FROM '/etc/hosts')
    # become empty quoted identifiers Table(this=Identifier(this='', quoted=True)) and are blocked.
    try:
        raw_stmts = sqlglot.parse(clean_masked, read="duckdb")
    except sqlglot_errors.SqlglotError as exc:
        raise ReadOnlySqlError(f"blocked invalid or unparseable SQL in read-only sandbox: {exc}") from exc
    except Exception as exc:
        raise ReadOnlySqlError(f"blocked invalid or unparseable SQL in read-only sandbox: {exc}") from exc

    stmts = [s for s in raw_stmts if s is not None]
    if len(stmts) != 1:
        raise ReadOnlySqlError("multiple SQL statements are not allowed in read-only sandbox")
    stmt = stmts[0]
    if not isinstance(stmt, _READONLY_ROOT_TYPES):
        raise ReadOnlySqlError(
            f"blocked forbidden SQL operation '{type(stmt).__name__}' (need one read-only SELECT query)"
        )

    # Also parse the unmasked SQL to ensure real AST structure is valid and catch dialect edge cases.
    try:
        unmasked_stmts = [s for s in sqlglot.parse(clean_sql, read="duckdb") if s is not None]
    except Exception as exc:
        raise ReadOnlySqlError(f"blocked invalid or unparseable SQL in read-only sandbox: {exc}") from exc
    if len(unmasked_stmts) != 1 or not isinstance(unmasked_stmts[0], _READONLY_ROOT_TYPES):
        raise ReadOnlySqlError("need one read-only SELECT query in ```sql``` (no write or file-reading operations)")

    for tree in (stmt, unmasked_stmts[0]):
        is_masked_tree = tree is stmt
        for node in tree.walk():
            if isinstance(node, _FORBIDDEN_AST_NODES):
                raise ReadOnlySqlError(
                    f"blocked forbidden SQL operation '{type(node).__name__}' (need one read-only SELECT query)"
                )
            if isinstance(node, exp.Select) and node.args.get("into") is not None:
                raise ReadOnlySqlError("blocked forbidden SELECT INTO operation in read-only sandbox")
            if isinstance(node, exp.Table):
                tbl_this = node.this
                if isinstance(tbl_this, exp.Literal):
                    raise ReadOnlySqlError("blocked file-path table scan in read-only sandbox")
                if is_masked_tree and isinstance(tbl_this, exp.Identifier) and tbl_this.quoted and tbl_this.this == "":
                    raise ReadOnlySqlError("blocked file-path table scan in read-only sandbox")
            if isinstance(node, (exp.Func, exp.Anonymous)):
                for fname in _candidate_func_names(node):
                    if _is_forbidden_function_name(fname):
                        raise ReadOnlySqlError(
                            f"blocked forbidden SQL function '{fname}' (need one read-only SELECT query)"
                        )

    return clean_sql


def extract_sql_lineage(sql: str) -> dict[str, list[str]]:
    """Extract deduplicated source tables and columns from DuckDB SQL via sqlglot AST.

    Never raises: returns empty lists when `sql` is empty or cannot be parsed.
    """
    if not isinstance(sql, str) or not sql.strip():
        return {"tables": [], "columns": []}
    try:
        expr = sqlglot.parse_one(sql, read="duckdb")
    except Exception:
        return {"tables": [], "columns": []}
    if expr is None:
        return {"tables": [], "columns": []}

    cte_names = {
        cte.alias_or_name.lower()
        for cte in expr.find_all(exp.CTE)
        if getattr(cte, "alias_or_name", None)
    }
    tables: list[str] = []
    seen_tables: set[str] = set()
    for tbl in expr.find_all(exp.Table):
        tbl_this = tbl.this
        if isinstance(tbl_this, exp.Literal):
            continue
        if isinstance(tbl_this, exp.Anonymous):
            fn = str(tbl_this.name or "").strip()
            if fn and fn.lower() not in _SERIES_TABLE_FUNCS and fn.lower() not in seen_tables:
                seen_tables.add(fn.lower())
                tables.append(fn)
            continue
        if isinstance(tbl_this, exp.Func):
            try:
                fn = str(tbl_this.sql_name() or "").strip()
            except Exception:
                fn = ""
            if fn and fn.lower() not in _SERIES_TABLE_FUNCS and fn.lower() not in seen_tables:
                seen_tables.add(fn.lower())
                tables.append(fn)
            continue
        name = str(tbl.name or "").strip()
        if not name:
            continue
        if not tbl.db and name.lower() in cte_names:
            continue
        full = f"{tbl.db}.{name}" if tbl.db else name
        key = full.lower()
        if key not in seen_tables:
            seen_tables.add(key)
            tables.append(full)

    columns: list[str] = []
    seen_cols: set[str] = set()
    for col in expr.find_all(exp.Column):
        cname = str(col.name or "").strip()
        if not cname or cname == "*":
            continue
        if cname.lower() not in seen_cols:
            seen_cols.add(cname.lower())
            columns.append(cname)

    return {"tables": tables, "columns": columns}


def answer_warnings(kind: str, answer) -> list[TrapWarning]:
    """Return soft answer-level sanity warnings for decimals, zeros, or empty results."""
    notes: list[TrapWarning] = []
    if kind == "number" and isinstance(answer, float) and answer != round(answer, 0):
        notes.append(
            TrapWarning(
                code="ANSWER_DECIMAL_VND",
                severity="info",
                scope="answer",
                title="Kết quả số có phần thập phân",
                detail=f"Giá trị trả về ({answer}) có số lẻ thập phân; hãy đối chiếu quy tắc làm tròn tiền VND/trung bình trong rulebook.",
            )
        )
    if kind in ("number", "percent") and not isinstance(answer, bool) and answer == 0:
        notes.append(
            TrapWarning(
                code="ANSWER_ZERO_VALUE",
                severity="warning",
                scope="answer",
                title="Kết quả bằng 0",
                detail="Hãy kiểm tra lại giá trị bộ lọc và khoảng thời gian có khớp dữ liệu thực tế không.",
            )
        )
    if kind in ("list", "table") and not (answer.get("rows") if isinstance(answer, dict) else answer):
        notes.append(
            TrapWarning(
                code="ANSWER_EMPTY_RESULT",
                severity="warning",
                scope="answer",
                title="Kết quả danh sách/bảng rỗng",
                detail="Truy vấn không trả về dòng nào; hãy xác nhận bộ lọc và khoảng thời gian.",
            )
        )
    return notes


def has_debt_layer(db):
    try:
        return bool(db.execute("SELECT count(*) FROM duckdb_functions() WHERE function_name = 'debt_at'").fetchone()[0])
    except Exception:
        return False


_CLAUSE_KW = {
    "where", "on", "using", "cross", "inner", "left", "right", "full", "natural",
    "join", "group", "order", "having", "qualify", "limit", "offset", "union",
    "intersect", "except", "window", "values", "set", "from", "select",
}


def _fix_table_series_aliases(sql):
    """Rewrite `JOIN|FROM|, [LATERAL] generate_series|range(...) [AS] n` -> `... AS n(n)` so `n` is BIGINT, not STRUCT."""
    pat = re.compile(r"(?i)(\b(?:join|from)\s+(?:lateral\s+)?|,\s*(?:lateral\s+)?)(generate_series|range)\s*\(")
    out, i = [], 0
    while True:
        m = pat.search(sql, i)
        if not m:
            out.append(sql[i:])
            break
        depth, j, in_sq, in_dq = 1, m.end(), False, False
        while j < len(sql) and depth > 0:
            ch = sql[j]
            if in_sq:
                if ch == "'":
                    in_sq = False
            elif in_dq:
                if ch == '"':
                    in_dq = False
            elif ch == "'":
                in_sq = True
            elif ch == '"':
                in_dq = True
            elif ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
            j += 1
        if depth != 0:
            out.append(sql[i:m.end()])
            i = m.end()
            continue
        am = re.match(r"(?is)^(\s+(?:(as)\s+)?([a-zA-Z_]\w*))\b(?!\s*\()", sql[j:])
        if am and (am.group(2) or am.group(3).lower() not in _CLAUSE_KW):
            alias = am.group(3)
            out.append(sql[i:j])
            out.append(f" AS {alias}({alias})")
            i = j + len(am.group(1))
        else:
            out.append(sql[i:j])
            i = j
    return "".join(out)


def execute(db, text, question="", trace=None, *, timeout: float = 20):
    kind, sql = parse(text)
    if trace is not None:
        trace["type"] = kind
    if kind not in TYPES:
        raise ValueError("missing or invalid TYPE line")
    if kind == "unanswerable":
        return {"type": kind}
    if not sql:
        raise ValueError("need one read-only SELECT query in ```sql``` (no write or file-reading operations)")
    sql = validate_readonly_sql(sql, allow_from_first=True)
    sql = re.sub(r'"(%[^"]*)"', r"'\1'", sql)
    sql = _fix_table_series_aliases(sql)
    executed_sql = sql.rstrip(";").strip()
    if trace is not None:
        trace["sql"] = executed_sql
        trace["lineage"] = extract_sql_lineage(executed_sql)
    qn = norm(question) if question else ""
    if kind == "percent" and question.strip() and not (PERCENT_CUE.search(question) or PERCENT_CUE.search(qn)):
        raise ValueError("this question does not ask for a percentage (TYPE: percent); use TYPE: number for counts, quantities or money")
    if kind == "percent" and asks_change(question) and "-" not in re.sub(r"'[^']*'", "", executed_sql):
        raise ValueError("a change in % is ROUND(100.0 * (new - old) / old, 2), negative when it fell; this query has no subtraction")
    is_gross = bool(GROSS_PROFIT.search(qn) and not NET_PROFIT.search(qn))
    if is_gross and re.search(r"(?i)(?:chi_?phi|expense|so_?chi)", re.sub(r"'[^']*'", "", executed_sql)):
        raise ValueError("gross profit (lãi gộp) is sales revenue minus product cost of goods sold only; do NOT subtract operating expenses (chi phí)")
    if DEBT_WORDS.search(qn) and not DEBT_CALL.search(executed_sql) and has_debt_layer(db):
        raise ValueError("this shop has the debt layer: answer a debt question with its macros, debt_at(DATE 'X') for what is owed at the end of a day, "
                         "debt_new(DATE 'A', DATE 'B') for new debt and debt_repaid(DATE 'A', DATE 'B') for repayments in a period (see DEBTS), not from the raw tables")
    t0 = time.perf_counter()
    names, rows = run_sql(db, executed_sql, timeout=timeout)
    if trace is not None:
        trace["columns"] = names
        trace["rows"] = rows
        trace["total_rows_returned"] = len(rows)
        trace["elapsed_ms"] = round((time.perf_counter() - t0) * 1000.0, 2)
    ans = to_answer(kind, names, rows)
    if kind == "list" and isinstance(ans, list) and len(ans) == 1 and isinstance(ans[0], str) and question.strip() and not re.search(r"(?i)\b(liệt kê|những|các|top|danh sách)\b", question):
        kind, ans = "string", ans[0]
    if kind == "string" and isinstance(ans, str) and (m := re.fullmatch(r"(?i)\s*th[aá]ng\s*(\d{1,2})\s*[/-]\s*(\d{4})\s*", ans)) and 1 <= int(m[1]) <= 12:
        ans = f"{m[2]}-{int(m[1]):02d}"
    if kind == "string" and isinstance(ans, str) and re.fullmatch(r"\d{4}-\d{2}(-\d{2})?", ans):
        kind = "date"
    if kind == "number" and isinstance(ans, (int, float)) and ans < 0 and is_gross:
        raise ValueError(f"gross profit {ans} < 0 is implausible: cost on sale line is for ONE SALE UNIT, so multiply it "
                         "by the quantity in that sale unit, not by base-unit quantity, and do not subtract purchases or expenses")
    if kind == "percent" and isinstance(ans, (int, float)) and abs(ans) > 1000:
        raise ValueError(f"{ans}% is implausible: the base of the ratio is (almost) empty. If the period it compares with lies outside the shop's data dates, "
                         "the question is unanswerable (TYPE: unanswerable); otherwise check its filters")
    return {"type": kind, "answer": ans}
