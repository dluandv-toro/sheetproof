"""Per-shop debt layer written by the LLM dynamically (zero hardcoded configs).

The model reads one shop's README + SCHEMA + RULEBOOK and maps its raw tables to two fixed tables:
orders that can carry a debt, and payments. Generic SQL derives the debt of every order at any day
via DuckDB macros debt_at(date), debt_new(start, end), and debt_repaid(start, end).
"""

import ast
import re
import threading
import time

DEBT_SYSTEM = """You map ONE shop's raw tables (DuckDB) to two canonical debt tables. Read README, SCHEMA and the RULEBOOK section on debts: they say which table holds the orders, what a customer owes on an order, and where payments are recorded.
If the shop records no customer debts and no payments at all, answer with the single word NONE.
Otherwise write two read-only DuckDB SELECTs (WITH allowed), each in its own ```sql``` block, orders first. The two ```sql``` blocks execute as SEPARATE standalone queries: Block 2 CANNOT reference any CTE defined only in Block 1 (repeat any needed CTE in Block 2).

First SELECT, one row per order, with exactly these columns:
  order_id      the order / invoice id (one id = one order in the whole data: when the id/STT already uniquely identifies each order across the workbook because each order spans multiple item lines, keep CAST(TRY_CAST(id AS BIGINT) AS VARCHAR) and GROUP BY order_id; only combine with the period/date, e.g. strftime(date, '%Y%m') || '-' || id, when the running id / STT actually restarts per month, day or sheet)
  order_date    DATE the order was placed
  customer_id   customer code when the shop records one, NULL otherwise and for walk-ins
  customer_name customer name (when a customer master table such as danh_sach_khach_hang exists, LEFT JOIN it on customer_id and COALESCE its canonical name with the order column); NULL for walk-in customers (khách lẻ, kl, lẻ, vãng lai, blank) — set BOTH customer_id AND customer_name to NULL for walk-ins, comparing lower(trim(x))
  total_due     what the customer must pay for the whole order, as the RULEBOOK defines the debt of an order. If the book only lists orders still owing after the purchase, this is the amount owing right after the purchase
  is_cancelled  BOOLEAN, the order is cancelled per the rulebook
  no_debt       BOOLEAN, the rulebook keeps this order out of debts whatever is unpaid: COD orders and orders sold on an e-commerce marketplace (sàn TMĐT: Shopee, Lazada, Tiki, TikTok Shop...). Zalo, phone, Facebook, website and the store are no marketplace; returned orders still owe (not no_debt), cancelled ones only get is_cancelled
  is_credit     BOOLEAN, the order is recorded as sold on credit (the payment method the rulebook means by ghi nợ)

Second SELECT, one row per payment a customer made for one order, with exactly these columns:
  order_id      the order the payment is for, exact same id as the first SELECT (with the same period/date prefix if combined)
  pay_date      DATE of the payment; NULL only if the shop keeps a paid amount without any date
  amount        the money paid in that payment, positive

Rules: use only tables/columns listed in SCHEMA, always double-quoted. Keep cancelled and excluded orders: flag them, do not filter them out. Reduce line tables and installment/payment logs (which often repeat contract header fields across payment rows) to ONE unique row per order/contract in the first SELECT (e.g. GROUP BY order_id). In a single-sheet debt or installment ledger that mixes initial contract/debt rows (where Giá or Nợ IS NOT NULL) and subsequent payment rows (where Đã góp or Đã trả IS NOT NULL), select the contract/debt rows in Block 1 and the payment rows (plus any upfront Trả trước on the order date if paid toward total_due) in Block 2. Do not take a stored "still owing" column as total_due when payments are recorded: debts at earlier days are computed from the payments.
Think briefly, then answer with the two ```sql``` blocks."""

CUSTOMER = (
    "coalesce(customer_id, "
    "nullif(regexp_replace(replace(strip_accents(lower(regexp_replace(customer_name, '[+]?[0-9][0-9[:space:].()-]{7,}[0-9]', '', 'g'))), 'đ', 'd'), '[^a-z0-9]', '', 'g'), ''), "
    "nullif(regexp_replace(replace(strip_accents(lower(customer_name)), 'đ', 'd'), '[^a-z0-9]', '', 'g'), ''))"
)
_WALKIN_EXACT = (
    "khách lẻ", "khach le", "khách vãng lai", "khach vang lai",
    "vãng lai", "vang lai", "walk-in", "walk in", "kl", "lẻ",
)
_WALKIN_KEYS = ("khachle", "khachvanglai", "vanglai", "walkin", "kl")
_MAX_DEBT_ROWS = 500_000


def parse(text):
    if "</think>" in text:
        text = text.split("</think>")[-1]
    elif "<think>" in text:
        raise ValueError("thought cut off before closing </think>")
    blocks = [
        s.strip().rstrip(";")
        for s in re.findall(r"```(?:sql)?\s*(.*?)```", text, re.DOTALL)
    ]
    if not blocks and re.fullmatch(r"\W*NONE\W*", text.strip()):
        return None
    if len(blocks) != 2:
        raise ValueError(
            f"need exactly two ```sql``` blocks, orders then payments; got {len(blocks)}"
        )
    for s in blocks:
        if not re.match(r"(?is)\s*(with|select)\b", s) or re.search(
            r"(?i)\b(insert|update|delete|create|drop|alter|copy|attach|detach|install|load|pragma|export|import|read_csv|read_parquet|read_json|read_blob|parquet_scan|scan_csv|glob)\b",
            s,
        ):
            raise ValueError("each block needs one read-only SELECT (no write or file-reading operations)")
    return tuple(blocks)


def _drop_debt_prefix(db, prefix):
    for n in ("orders_raw", "pay_raw", "orders", "payments"):
        try:
            db.execute(f"DROP TABLE IF EXISTS {prefix}{n}")
        except Exception:
            pass
    if prefix != "v_debt_":
        try:
            db.execute(f"DROP MACRO TABLE IF EXISTS {prefix}at")
        except Exception:
            pass


def _timed_run(db, fn, timeout=20, cleanup_prefix=None):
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
        res = fn()
        if timed_out:
            raise TimeoutError(f"debt query timed out after {timeout}s")
        return res
    except Exception:
        done.set()
        watcher.join(timeout=0.5)
        if cleanup_prefix:
            _drop_debt_prefix(db, cleanup_prefix)
        raise
    finally:
        done.set()
        watcher.join(timeout=0.5)


def _strip_trailing_order_by(sql):
    """Remove a trailing top-level ORDER BY clause outside parentheses."""
    depth, in_sq, in_dq = 0, False, False
    last_top_order = -1
    i, n = 0, len(sql)
    while i < n:
        ch = sql[i]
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
        elif depth == 0 and sql[i : i + 8].upper() == "ORDER BY" and (i == 0 or not sql[i - 1].isalnum()) and (i + 8 == n or not sql[i + 8].isalnum()):
            last_top_order = i
        i += 1
    return sql[:last_top_order].rstrip() if last_top_order >= 0 else sql


def _fix_debt_group_by(inner_sql, err_msg, line_offset=0):
    """Wrap unaggregated SELECT column flagged by DuckDB Binder Error in ANY_VALUE(...), or drop trailing ORDER BY."""
    m_col = re.search(r'Binder Error:\s*column\s+(?:"([^"]+)"|([A-Za-z_]\w*))\s+must appear in the GROUP BY clause', err_msg)
    if not m_col:
        return None
    col = m_col.group(1) or m_col.group(2)
    m_line = re.search(r"\bLINE\s+(\d+):", err_msg)
    lines = inner_sql.splitlines()
    if m_line:
        idx = int(m_line.group(1)) - 1 - line_offset
        if 0 <= idx < len(lines):
            line_txt = lines[idx]
            m_cut = re.search(r"(?i)\b(?:GROUP|ORDER)\s+BY\b", line_txt)
            head = line_txt[: m_cut.start()] if m_cut else line_txt
            tail = line_txt[m_cut.start() :] if m_cut else ""
            qcol = ('"' + col.replace('"', '""') + '"') if m_col.group(1) else r"\b" + re.escape(col) + r"\b"
            pat = re.compile(r"(\b[A-Za-z_]\w*\.)?" + qcol)

            def _wrap_any(m):
                if re.search(r"(?i)(?:ANY_VALUE\s*\(|\bAS\s+)$", head[: m.start()]):
                    return m.group(0)
                return f"ANY_VALUE({m.group(0)})"

            new_head = pat.sub(_wrap_any, head)
            if new_head != head:
                lines[idx] = new_head + tail
                return "\n".join(lines)
            if re.search(r"(?i)\bORDER\s+BY\b", line_txt):
                stripped = _strip_trailing_order_by(inner_sql)
                if stripped != inner_sql:
                    return stripped
    stripped = _strip_trailing_order_by(inner_sql)
    return stripped if stripped != inner_sql else None


def _fix_cast_as_order_id(sql):
    """Replace invalid `CAST(... AS order_id)` with `CAST(... AS VARCHAR)` in O(N) time without regex backtracking."""
    if not re.search(r"(?i)\bAS\s+order_id\s*\)", sql):
        return sql
    out, last = [], 0
    for m in re.finditer(r"(?i)(\bAS\s+)order_id(\s*\))", sql):
        # Walk backwards from m.start() to find the matching '(' of this ')'
        depth, k, in_sq, in_dq = 1, m.start() - 1, False, False
        while k >= 0 and depth > 0:
            ch = sql[k]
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
            elif ch == ")":
                depth += 1
            elif ch == "(":
                depth -= 1
            k -= 1
        prefix = sql[: k + 1] if depth == 0 else ""
        if depth == 0 and re.search(r"(?i)\b(?:TRY_)?CAST\s*$", prefix):
            out.append(sql[last : m.start()])
            out.append(m.group(1) + "VARCHAR" + m.group(2))
            last = m.end()
    out.append(sql[last:])
    return "".join(out)


def _exec_with_group_by_fix(db, make_create_sql, inner_sql):
    """Execute a CREATE OR REPLACE TABLE wrapping inner_sql, fixing AS order_id casts and GROUP BY Binder Errors."""
    cur_sql = _fix_cast_as_order_id(inner_sql)
    for _ in range(5):
        create_sql, line_offset = make_create_sql(cur_sql)
        try:
            db.execute(create_sql)
            return cur_sql
        except Exception as e:
            if isinstance(e, TimeoutError) or "interrupt" in str(e).lower():
                raise
            fixed = _fix_debt_group_by(cur_sql, str(e), line_offset=line_offset)
            if not fixed or fixed == cur_sql:
                raise
            cur_sql = fixed
    create_sql, _ = make_create_sql(cur_sql)
    db.execute(create_sql)
    return cur_sql


def _materialize_orders_and_macros(db, prefix, walkin_sql, key_sql, macro):
    db.execute(f"""CREATE OR REPLACE TABLE {prefix}orders AS
        WITH order_dates AS (SELECT order_id, min(order_date) AS order_date FROM {prefix}orders_raw WHERE order_id IS NOT NULL GROUP BY order_id),
        paid AS (SELECT p.order_id, sum(amount) AS paid_total, coalesce(sum(amount) FILTER (WHERE p.pay_date IS NULL OR p.pay_date <= o.order_date), 0) AS paid_at_purchase
                      FROM {prefix}pay_raw p JOIN order_dates o USING (order_id) GROUP BY 1),
        cleaned AS (
            SELECT o.* REPLACE (
                CASE
                    WHEN lower(trim(o.customer_name)) IN ({walkin_sql})
                         OR regexp_replace(replace(strip_accents(lower(o.customer_name)), 'đ', 'd'), '[^a-z0-9]', '', 'g') IN ({key_sql})
                    THEN NULL
                    ELSE o.customer_name
                END AS customer_name,
                CASE
                    WHEN lower(trim(o.customer_id)) = lower(trim(o.customer_name))
                         OR lower(trim(o.customer_id)) IN ({walkin_sql})
                         OR regexp_replace(replace(strip_accents(lower(o.customer_id)), 'đ', 'd'), '[^a-z0-9]', '', 'g') IN ({key_sql})
                    THEN NULL
                    ELSE o.customer_id
                END AS customer_id
            )
            FROM {prefix}orders_raw o
        ),
        t1 AS (
            SELECT o.order_id, o.order_date, {CUSTOMER} AS customer_key, o.customer_name, o.total_due AS order_total, o.is_cancelled, o.no_debt, o.is_credit,
                   coalesce(paid.paid_at_purchase, 0) AS paid_at_purchase, o.total_due - coalesce(paid.paid_at_purchase, 0) AS new_debt
            FROM cleaned o LEFT JOIN paid USING (order_id)
        )
        SELECT order_id, order_date, customer_key,
               CASE WHEN customer_key IS NOT NULL THEN mode(customer_name) OVER (PARTITION BY customer_key) END AS customer_name,
               order_total, is_cancelled, no_debt, is_credit, paid_at_purchase, new_debt
        FROM t1""")
    db.execute(f"""CREATE OR REPLACE TABLE {prefix}payments AS SELECT p.order_id, p.pay_date, p.amount, o.customer_key, o.customer_name, o.order_date,
        p.pay_date > o.order_date AS after_purchase, o.is_credit AND NOT o.is_cancelled AS is_credit
        FROM {prefix}pay_raw p JOIN {prefix}orders o USING (order_id)""")
    db.execute(f"""CREATE OR REPLACE MACRO {macro}(x) AS TABLE
        WITH paid AS (SELECT order_id, sum(amount) AS paid FROM {prefix}pay_raw WHERE pay_date IS NULL OR pay_date <= x GROUP BY 1)
        SELECT o.order_id, o.order_date, o.customer_key, o.customer_name, o.order_total - coalesce(paid.paid, 0) AS debt, date_diff('day', o.order_date, CAST(x AS DATE)) AS age_days
        FROM {prefix}orders o LEFT JOIN paid USING (order_id)
        WHERE o.order_date <= x AND NOT o.is_cancelled AND NOT o.no_debt AND o.order_total - coalesce(paid.paid, 0) > 0""")
    if prefix == "v_debt_":
        db.execute(f"""CREATE OR REPLACE MACRO debt_new(a, b) AS TABLE SELECT order_id, order_date, customer_key, customer_name, new_debt FROM {prefix}orders
            WHERE is_credit AND NOT is_cancelled AND order_date >= a AND order_date < b""")
        db.execute(f"""CREATE OR REPLACE MACRO debt_repaid(a, b) AS TABLE SELECT order_id, pay_date, customer_key, customer_name, amount FROM {prefix}payments
            WHERE after_purchase AND is_credit AND pay_date >= a AND pay_date < b""")


def build(db, sqls, prefix="v_debt_"):
    o, p = sqls
    walkin_sql = ", ".join(f"'{w}'" for w in _WALKIN_EXACT)
    key_sql = ", ".join(f"'{k}'" for k in _WALKIN_KEYS)
    _exec_with_group_by_fix(
        db,
        lambda s: (
            f"CREATE OR REPLACE TABLE {prefix}orders_raw AS SELECT CAST(order_id AS VARCHAR) AS order_id, CAST(order_date AS DATE) AS order_date, "
            f"nullif(trim(CAST(customer_id AS VARCHAR)), '') AS customer_id, nullif(trim(CAST(customer_name AS VARCHAR)), '') AS customer_name, CAST(total_due AS DOUBLE) AS total_due, "
            f"coalesce(CAST(is_cancelled AS BOOLEAN), false) AS is_cancelled, coalesce(CAST(no_debt AS BOOLEAN), false) AS no_debt, coalesce(CAST(is_credit AS BOOLEAN), false) AS is_credit FROM (\n{s}\n) AS src",
            1,
        ),
        o,
    )
    _exec_with_group_by_fix(
        db,
        lambda s: (
            f"CREATE OR REPLACE TABLE {prefix}pay_raw AS SELECT CAST(order_id AS VARCHAR) AS order_id, CAST(pay_date AS DATE) AS pay_date, CAST(amount AS DOUBLE) AS amount "
            f"FROM (\n{s}\n) AS src WHERE amount IS NOT NULL AND amount <> 0",
            1,
        ),
        p,
    )
    n, ids, dated, bad_total = db.execute(
        f"SELECT count(*), count(DISTINCT order_id), avg(CAST(order_date IS NOT NULL AS INT)), count(*) FILTER (WHERE total_due IS NULL OR total_due < 0) FROM {prefix}orders_raw"
    ).fetchone()
    if n > _MAX_DEBT_ROWS:
        raise ValueError(
            f"orders SELECT returned {n} rows (> {_MAX_DEBT_ROWS}): join explosion; deduplicate join keys and GROUP BY order_id"
        )
    if not n or dated < 0.95:
        raise ValueError(
            f"unusable orders SELECT: rows={n}, share of rows with order_date={dated or 0:.2f}"
        )
    np_raw = db.execute(f"SELECT count(*) FROM {prefix}pay_raw").fetchone()[0]
    if np_raw > _MAX_DEBT_ROWS:
        raise ValueError(
            f"payments SELECT returned {np_raw} rows (> {_MAX_DEBT_ROWS}): join explosion; deduplicate join keys"
        )
    if n - ids > 0.01 * n and ids >= max(10, 0.15 * n):
        multi_date = db.execute(
            f"SELECT avg(CAST(cnt > 1 AS INT)) FROM (SELECT count(DISTINCT order_date) AS cnt FROM {prefix}orders_raw WHERE order_id IS NOT NULL GROUP BY order_id)"
        ).fetchone()[0] or 0
        if multi_date <= 0.02:
            same_rate = db.execute(
                f"SELECT coalesce(avg(CAST(abs(mx - mn) <= 1 AS INT)), 1.0) FROM (SELECT max(total_due) AS mx, min(total_due) AS mn FROM {prefix}orders_raw WHERE order_id IS NOT NULL AND total_due IS NOT NULL GROUP BY order_id HAVING count(*) > 1)"
            ).fetchone()[0]
            over_max, over_sum = db.execute(
                f"""WITH o AS (SELECT order_id, max(total_due) AS m_due, sum(coalesce(total_due, 0)) AS s_due FROM {prefix}orders_raw WHERE order_id IS NOT NULL GROUP BY order_id),
                         pd AS (SELECT DISTINCT order_id, pay_date, amount FROM {prefix}pay_raw),
                         p AS (SELECT order_id, sum(amount) AS paid FROM pd GROUP BY order_id)
                    SELECT count(*) FILTER (WHERE p.paid > o.m_due + 1), count(*) FILTER (WHERE p.paid > o.s_due + 1) FROM o JOIN p USING (order_id)"""
            ).fetchone()
            use_max = True if (over_max <= over_sum and same_rate >= 0.95) or over_max < over_sum else False
            if over_max > 0.05 * ids and over_sum <= 0.05 * ids:
                use_max = False
            due_agg = "max(total_due)" if use_max else "sum(coalesce(total_due, 0))"
            db.execute(
                f"""CREATE OR REPLACE TABLE {prefix}orders_raw AS
                    SELECT order_id, min(order_date) AS order_date, any_value(customer_id) AS customer_id, any_value(customer_name) AS customer_name,
                           {due_agg} AS total_due, bool_or(is_cancelled) AS is_cancelled, bool_and(no_debt) AS no_debt, bool_or(is_credit) AS is_credit
                    FROM {prefix}orders_raw WHERE order_id IS NOT NULL GROUP BY order_id"""
            )
            n, ids, dated, bad_total = db.execute(
                f"SELECT count(*), count(DISTINCT order_id), avg(CAST(order_date IS NOT NULL AS INT)), count(*) FILTER (WHERE total_due IS NULL OR total_due < 0) FROM {prefix}orders_raw"
            ).fetchone()
    if n - ids > 0.01 * n:
        raise ValueError(
            f"order_id is not unique: {n} rows for {ids} ids; the first SELECT needs one row per order "
            "(if id/STT restarts per month/day/sheet, combine with date like strftime(date, '%Y%m') || '-' || id, and GROUP BY order_id over line/installment rows)"
        )
    if bad_total > 0.01 * n:
        raise ValueError(f"total_due is NULL or negative on {bad_total} of {n} orders")
    np, orphan, neg = db.execute(
        f"""SELECT count(*), count(*) FILTER (WHERE order_id IS NULL OR order_id NOT IN (SELECT order_id FROM {prefix}orders_raw WHERE order_id IS NOT NULL)), count(*) FILTER (WHERE amount < 0) FROM {prefix}pay_raw"""
    ).fetchone()
    if not np:
        raise ValueError(
            "the payments SELECT returned no row: without payments nobody's debt can be computed"
        )
    if orphan > 0.05 * np:
        raise ValueError(
            f"{orphan} of {np} payments have an order_id missing from the orders SELECT: use the same id in both"
        )
    if neg > 0.05 * np:
        raise ValueError(
            f"{neg} of {np} payments are negative: amount is the money paid, positive"
        )
    macro = "debt_at" if prefix == "v_debt_" else f"{prefix}at"
    _materialize_orders_and_macros(db, prefix, walkin_sql, key_sql, macro)
    last = db.execute(f"SELECT max(order_date) FROM {prefix}orders").fetchone()[0]
    over = db.execute(
        f"""SELECT count(*) FROM (SELECT o.order_id FROM {prefix}orders o JOIN {prefix}pay_raw p USING (order_id) GROUP BY o.order_id, o.order_total HAVING sum(p.amount) > o.order_total + 1)"""
    ).fetchone()[0]
    if over > 0.05 * ids:
        dedup_np = db.execute(f"SELECT count(*) FROM (SELECT DISTINCT order_id, pay_date, amount FROM {prefix}pay_raw)").fetchone()[0]
        if dedup_np < np:
            over_dedup = db.execute(
                f"""WITH pd AS (SELECT DISTINCT order_id, pay_date, amount FROM {prefix}pay_raw)
                    SELECT count(*) FROM (SELECT o.order_id FROM {prefix}orders o JOIN pd p USING (order_id) GROUP BY o.order_id, o.order_total HAVING sum(p.amount) > o.order_total + 1)"""
            ).fetchone()[0]
            if over_dedup <= 0.05 * ids:
                db.execute(f"CREATE OR REPLACE TABLE {prefix}pay_raw AS SELECT DISTINCT order_id, pay_date, amount FROM {prefix}pay_raw")
                _materialize_orders_and_macros(db, prefix, walkin_sql, key_sql, macro)
                np = dedup_np
                over = over_dedup
    if over > 0.05 * ids:
        raise ValueError(
            f"{over} of {ids} orders are paid more than total_due: total_due or payment join is wrong "
            "(if a payment column from a multi-line sales table is selected in Block 2, deduplicate to 1 row per order with GROUP BY order_id)"
        )
    owed, owing = db.execute(
        f"SELECT sum(debt), count(*) FROM {macro}(DATE '{last}')"
    ).fetchone()
    if not owing:
        raise ValueError(
            f"no order owes anything at the last order date {last}: check total_due, no_debt and payments"
        )
    paid_now = db.execute(
        f"SELECT count(*) FROM {macro}(DATE '{last}') JOIN {prefix}orders USING (order_id) WHERE NOT is_credit"
    ).fetchone()[0]
    if (
        paid_now > max(5, 0.2 * owing)
        and db.execute(f"SELECT bool_or(is_credit) FROM {prefix}orders").fetchone()[0]
    ):
        raise ValueError(
            f"{paid_now} of {owing} orders still owing at {last} are not sold on credit: "
            "non-credit orders (cash/bank transfer) are paid in full at purchase — either include their payment on order_date in the second SELECT, "
            "or set no_debt = TRUE for non-credit orders when only credit orders are tracked"
        )
    return (
        n,
        round(db.execute(f"SELECT sum(order_total) FROM {prefix}orders").fetchone()[0]),
        np,
        round(db.execute(f"SELECT sum(amount) FROM {prefix}pay_raw").fetchone()[0]),
        owing,
        round(owed),
    )


def check(db, texts, allow_none=True, timeout=20, shop=None):
    out, cache = [], {}
    for t in texts:
        try:
            sqls = parse(t)
        except Exception as e:
            out.append((None, str(e)[:300]))
            continue
        if sqls is None:
            out.append(
                ("none", None)
                if allow_none
                else (None, "NONE is not allowed when repairing a failed SQL draft; fix and output two ```sql``` blocks.")
            )
            continue
        if sqls in cache:
            out.append(cache[sqls])
            continue
        t0 = time.time()
        try:
            fp = _timed_run(db, lambda sqls=sqls: build(db, sqls, "_cand_debt_"), timeout=timeout, cleanup_prefix="_cand_debt_")
            res = (fp, sqls)
        except Exception as e:
            elapsed = time.time() - t0
            msg = str(e)
            if isinstance(e, TimeoutError) or elapsed >= timeout - 0.5 or "interrupt" in msg.lower() or "timed out" in msg.lower():
                tag = f" {shop}" if shop else ""
                print(f"[debts.check]{tag}: draft timed out after {elapsed:.1f}s", flush=True)
            res = (None, msg[:300])
        cache[sqls] = res
        out.append(res)
    _drop_debt_prefix(db, "_cand_debt_")
    return out


def draft(
    chat,
    sampling,
    shops,
    rulebook,
    schema_text,
    k=8,
    think=6144,
    temperature=0.6,
    repairs=2,
    seed=0,
):
    chats = {
        b: [
            {"role": "system", "content": DEBT_SYSTEM + "\n\nRULEBOOK:\n" + rulebook},
            {
                "role": "user",
                "content": "README:\n" + m["readme"] + "\n\nSCHEMA:\n" + schema_text(m),
            },
        ]
        for b, (_, m) in shops.items()
    }
    sp_kw = {"presence_penalty": 0.8} if think else {}
    outs = chat(
        list(chats.values()),
        sampling(
            n=k,
            temperature=temperature,
            top_p=0.95,
            top_k=20,
            max_tokens=think + 2048,
            seed=seed,
            **sp_kw,
        ),
        bool(think),
    )
    texts = {b: [x.text for x in o.outputs] for b, o in zip(chats, outs)}
    if think > 0:
        unclosed = [
            (b, j)
            for b in chats
            for j in range(len(texts[b]))
            if "</think>" not in texts[b][j]
        ]
        if unclosed:
            fchats = [
                chats[b]
                + [
                    {
                        "role": "assistant",
                        "content": texts[b][j].replace("<think>", "").replace("</think>", "").strip()[-4000:]
                        or "(analysis truncated)",
                    },
                    {
                        "role": "user",
                        "content": "Your analysis hit the token limit. Now output ONLY the two ```sql``` blocks (orders then payments) or NONE based on your analysis above.",
                    },
                ]
                for b, j in unclosed
            ]
            fouts = chat(
                fchats,
                sampling(n=1, temperature=0, max_tokens=2048, seed=seed),
                False,
            )
            for (b, j), fo in zip(unclosed, fouts):
                thought = texts[b][j].removeprefix("<think>").lstrip("\n")
                texts[b][j] = "<think>\n" + thought + "\n</think>\n" + fo.outputs[0].text
    checked = {}
    for b, ts in texts.items():
        tb = time.time()
        print(f"[debts] {b}: checking {len(ts)} initial drafts...", flush=True)
        checked[b] = check(shops[b][0], ts, shop=b)
        n_ok = sum(1 for fp, _ in checked[b] if fp is not None)
        print(f"[debts] {b}: {n_ok}/{len(ts)} valid ({time.time() - tb:.1f}s)", flush=True)
    conv = {}
    for r_idx in range(repairs):
        fail = [
            (b, j)
            for b, c in checked.items()
            for j, (fp, _) in enumerate(c)
            if fp is None
        ]
        if not fail:
            break
        print(
            f"[debts] repair {r_idx + 1}/{repairs}: repairing {len(fail)} drafts across {len({b for b, _ in fail})} shops ({', '.join(sorted({b for b, _ in fail}))})...",
            flush=True,
        )
        for b, j in fail:
            ans_msg = (
                texts[b][j].split("</think>")[-1].strip()
                if "</think>" in texts[b][j]
                else (texts[b][j].strip() if not think and "<think>" not in texts[b][j] else "")
            )
            conv.setdefault(
                (b, j),
                chats[b]
                + [
                    {
                        "role": "assistant",
                        "content": ans_msg or "(no answer)",
                    }
                ],
            )
            conv[b, j].append(
                {
                    "role": "user",
                    "content": f"ERROR: {checked[b][j][1]}\nFix it, using only tables and columns listed in SCHEMA. Answer with two ```sql``` blocks only.",
                }
            )
        for (b, j), o in zip(
            fail,
            chat(
                [conv[x] for x in fail],
                sampling(n=1, temperature=0, max_tokens=4096),
                False,
            ),
        ):
            reply = o.outputs[0].text
            conv[b, j].append({"role": "assistant", "content": reply})
            texts[b][j] += "\n#REPAIR\n" + reply
            checked[b][j] = check(shops[b][0], [reply], allow_none=False, shop=b)[0]
    return {b: (texts[b], checked[b]) for b in chats}


def _outcome_key(fp):
    if fp is None or fp in ("None", "none"):
        return None if fp != "none" else "none"
    if isinstance(fp, str):
        try:
            fp = ast.literal_eval(fp)
        except Exception:
            return fp
    if isinstance(fp, (tuple, list)):
        return tuple(fp[-2:]) if len(fp) >= 2 else tuple(fp)
    return fp


def pick(checked):
    groups = {}
    for fp, sqls in checked:
        if fp is None or fp == "none":
            continue
        k = _outcome_key(fp)
        groups.setdefault(k, []).append((fp, sqls))
    if not groups:
        nones = [sqls for fp, sqls in checked if fp == "none"]
        return (nones[0], len(nones)) if nones else (None, 0)
    best_group = max(groups.values(), key=len)
    exact = {}
    for fp, sqls in best_group:
        exact.setdefault(fp, []).append(sqls)
    rep_sqls = max(exact.values(), key=len)[0]
    return rep_sqls, len(best_group)


def accept(checked, n, k):
    keys = [_outcome_key(c) for c in checked]
    n_none = sum(1 for x in keys if x == "none")
    outcomes = {x for x in keys if x not in (None, "none")}
    if not outcomes or n <= n_none:
        return False
    return n * 4 >= k or (n >= 2 and len(outcomes) == 1) or (n >= 1 and len(outcomes) == 1 and n_none == 0)


def describe(n, k):
    return f"""DEBTS ({n}/{k} independent drafts agree; these table macros apply the RULEBOOK's debt rules once). Debt questions are answered ONLY through them, never from raw order or payment columns, because what is owed changes with every payment. X = the day asked, today when none is named; [A, B) = the period, B excluded.
debt_at(DATE 'X') = one row per order still owing at the end of day X: order_id, order_date, customer_key, customer_name, debt, age_days (days since the order date).
- total owed, TYPE number: SELECT ROUND(SUM(debt)) FROM debt_at(DATE 'X')
- customers owing, TYPE number: SELECT COUNT(DISTINCT customer_key) FROM debt_at(DATE 'X')
- top N customers and what each owes, TYPE table: SELECT ANY_VALUE(customer_name) AS khach_hang, ROUND(SUM(debt)) AS so_tien_no FROM debt_at(DATE 'X') WHERE customer_key IS NOT NULL GROUP BY customer_key ORDER BY 2 DESC, customer_key LIMIT N
- what one customer owes, TYPE number: SELECT ROUND(SUM(debt)) FROM debt_at(DATE 'X') WHERE customer_name ILIKE 'the name%'
- debt older than D days, TYPE number: SELECT ROUND(SUM(debt)) FROM debt_at(DATE 'X') WHERE age_days > D
- debt split into age bands, TYPE list, one row in the order asked: SELECT ROUND(SUM(debt) FILTER (WHERE age_days BETWEEN 0 AND 7)), ROUND(SUM(debt) FILTER (WHERE age_days BETWEEN 8 AND 15)), ROUND(SUM(debt) FILTER (WHERE age_days > 15)) FROM debt_at(DATE 'X')
debt_new(DATE 'A', DATE 'B') = credit orders placed in the period with what stayed unpaid on the purchase day: order_id, order_date, customer_key, customer_name, new_debt. debt_repaid(DATE 'A', DATE 'B') = payments made in the period, after the purchase day, for credit orders: order_id, pay_date, customer_key, customer_name, amount.
- new debt, TYPE number: SELECT ROUND(SUM(new_debt)) FROM debt_new(DATE 'A', DATE 'B')
- repaid, TYPE number: SELECT ROUND(SUM(amount)) FROM debt_repaid(DATE 'A', DATE 'B')
- both for one customer, TYPE list in the order asked: SELECT (SELECT ROUND(SUM(new_debt)) FROM debt_new(DATE 'A', DATE 'B') WHERE customer_name ILIKE 'the name%'), (SELECT ROUND(SUM(amount)) FROM debt_repaid(DATE 'A', DATE 'B') WHERE customer_name ILIKE 'the name%')"""
