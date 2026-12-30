"""Per-shop semantic layer written by the LLM on-the-fly (zero hardcoded configs).

The model reads one shop's README + SCHEMA + RULEBOOK and writes ONE SELECT that maps the raw tables to fixed
line-level columns. Generic SQL casts them, lifts cancel/return flags to the whole order and derives v_sales / v_orders
(valid only) plus *_all variants. All candidate samples are executed in DuckDB. The most common result fingerprint
wins (execution-based self-consistency).
"""
import re
import threading
import weakref
from collections import Counter

from .schema import compact_schema_text

# Validation heuristics – not business rules, so they live here as named constants
_MIN_DATED_RATE = 0.95        # min share of rows with a non-NULL order_date
_MAX_DUP_RATE = 0.01          # max share of exact-duplicate rows (join explosion guard)
_MAX_NULL_PRODUCT_RATE = 0.02 # max share of NULL product_name on item lines
_MAX_MULTI_DATE_RATE = 0.02   # max share of order_ids spanning multiple dates
_MAX_ADJ_AS_ITEM_RATE = 0.005 # max share of valid 'adjust' lines carrying an item name
_MAX_WALKIN_RATE = 0.05       # a customer owning >5% of orders and 10x any other → walk-in label
_MAX_ORPHAN_PAY_RATE = 0.05   # max share of payments with no matching order
_WALKIN_EXACT = (
    "khách lẻ", "khach le", "khách vãng lai", "khach vang lai",
    "vãng lai", "vang lai", "walk-in", "walk in", "kl", "lẻ",
)
_WALKIN_KEYS = ("khachle", "khachvanglai", "vanglai", "walkin", "kl")

VIEW_SYSTEM = """You map ONE shop's raw tables (DuckDB) to a canonical sales table. Read README, SCHEMA and RULEBOOK carefully: they say which table holds the sales, which column is the order id, the date, the quantity, the line amount, the status.
Write ONE read-only DuckDB SELECT (WITH allowed) returning one row per sold line (one row per order or ticket if the shop records no lines), with exactly these columns:
  order_id      the order / invoice / ticket id (all lines of one order share it; one id = one order in the whole data: when the id/STT already has thousands of distinct values across the workbook because each order spans multiple item lines, keep it as CAST(TRY_CAST(id AS BIGINT) AS VARCHAR) and do NOT prepend the date/sheet; only combine with the date, e.g. strftime(date, '%Y-%m-%d') || '-' || CAST(id AS VARCHAR), when the running id actually restarts per day/month so distinct id count is much smaller than total orders)
  order_date    DATE the order was placed (rulebook: the order date decides the period)
  order_ts      TIMESTAMP of the order (if date and time of day are in separate columns, combine them into one TIMESTAMP, e.g. CAST(date_col AS DATE) + TRY_CAST(trim(time_col) AS TIME)), NULL if no time of day is recorded
  product_code  item code of the line, NULL if none
  product_group product group / category of the item (nhóm hàng, loại, danh mục) from the line or the catalog, NULL if none (NEVER fill unmatched rows with a constant literal like COALESCE(cat_group, 'phụ kiện') or 'Khác')
  product_name  item / service name of the line (full name in its original case from a product catalog when the line only has a code or abbreviation; never lowercase), NULL if none
  qty           quantity sold on the line in the item's BASE UNIT (đơn vị cơ bản): a column already holding the converted quantity if the line table has one, otherwise the recorded quantity times the factor for the line's unit from the conversion table, catalog or README (matching on BOTH the item and the line's recorded unit, times 1 when already in the base unit); for text conversion strings like '1 thùng = 24 gói' use the 1-line DuckDB expression COALESCE(TRY_CAST(regexp_extract(lower(conv_col), '1\\s+' || lower(trim(CAST(line_unit AS VARCHAR))) || '\\s*=\\s*([0-9.]+)', 1) AS DOUBLE), 1) instead of long CASE chains; when joining a conversion table (danhmuc), ONLY multiply by the factor when the line's sold unit matches the pack/large unit (Loại ĐV) and differs from the base unit (ĐV gốc); an item with one unit keeps the recorded quantity
  unit          base unit of qty (use the catalog/conversion base unit whenever qty is in base units — NEVER copy a large sale unit like 'thùng' alongside an already-converted base qty), NULL if none
  amount        line revenue in VND after line-level discounts, before order-level vouchers, without VAT/shipping
  cost          (optional) cost of goods of the line in VND: the quantity AS RECORDED on the line times the cost per sale unit written on the sale line (giá vốn, giá vốn lúc bán); NULL if the sale lines carry no cost
  qty_recorded  (optional) the quantity exactly as written on the line, before any unit conversion
  unit_recorded (optional) the unit exactly as written on the line, NULL if none
  customer_id   customer code / member card id when the shop records one (mã khách, mã thẻ ...), NULL otherwise and for walk-ins
  customer_name customer name; NULL for walk-in customers (khách lẻ, kl, lẻ, vãng lai, blank) — set BOTH customer_id AND customer_name to NULL for every walk-in spelling, comparing lower(trim(x)) IN ('khách lẻ', 'khach le', 'kl', 'lẻ', ...)
  staff, channel, payment   NULL when the shop does not record them, otherwise ALWAYS map every recorded column (never leave NULL if present); when a staff/mechanic lookup table exists (e.g. DanhSachTho, NhanVien) and the log records short nicknames ('Đạt', 'A.Đạt', 'a Phúc'), LEFT JOIN the lookup table matching lower(regexp_extract(trim(col), '[^.\\s]+$')) = lower(regexp_extract(trim(full_name), '[^.\\s]+$')) and output COALESCE(lookup.full_name, trim(col)) as staff
  is_cancelled  BOOLEAN, this line/order is cancelled per the rulebook (hủy/huỷ, không giao được ...)
  is_returned   BOOLEAN, this line/order is returned per the rulebook (trả hàng, đổi trả, hoàn, khách trả lại ..., also partial)
  line_kind     'item' (goods), 'service' (a fee line the rulebook counts in revenue, e.g. labour, service charge / phí phục vụ) or 'adjust' (voucher, points, discount line, shipping fee and other lines the rulebook keeps out of revenue); decide each fee by the rulebook, not by its name
Rules: use only tables/columns listed in SCHEMA, always double-quoted; keep the query flat (a single SELECT from the sales table with LEFT JOINs and at most one small CTE for deduplicating a conversion or catalog table — do NOT chain multiple CTEs renaming columns). Join header and line tables only on the order id. Filter out blank continuation or total/summary rows where the item column (Tên hàng, Mặt hàng, Nội dung) is NULL. Join ALL catalog and customer rows (never filter active-only flags like 'Đang kinh doanh' or 'Trạng thái' in the catalog CTE — discontinued items still need their catalog code, group, name and base unit) on EVERY way a line can name the item, since one book often mixes them: e.g. lower(trim(col)) = lower(trim(c.code_or_abbr)) OR lower(trim(col)) = lower(trim(c.full_name)) (normalized with regexp_replace(..., '\\s+', ' ', 'g')), never duplicating lines, and keep the line's own name/code when the catalog has no match: coalesce(catalog name, line name), while leaving product_group as NULL when unmatched (never default product_group to a hardcoded literal). If an item cell appends toppings after ' + ' (e.g. 'Cà phê sữa (M) + Thạch cà phê (7.000đ)'), compare catalog/conversion tables on trim(split_part(col, ' + ', 1)). Deduplicate any unit-conversion table to one unique row per (item, unit) and join it on BOTH the item and the line's recorded unit (lower(trim(unit))) so multi-unit items never duplicate lines. A name written with a placeholder in the README ('Dùng <n> điểm') is a pattern: match it with LIKE ('Dùng % điểm'), never literally. Read status from the status column, or from a note column when there is none; check every listed status VALUE and classify each one. Keep every row: do NOT filter out cancelled, returned or adjust lines; flag them. If the amount is not stored, compute it (qty * unit price - line discount).
Think briefly, then answer with the SQL in one ```sql``` block."""

COLS = """CAST(order_id AS VARCHAR) AS order_id, CAST(order_date AS DATE) AS order_date, CAST(order_ts AS TIMESTAMP) AS order_ts,
  CAST(product_code AS VARCHAR) AS product_code, CAST(product_group AS VARCHAR) AS product_group, trim(regexp_replace(CAST(product_name AS VARCHAR), '\\s+', ' ', 'g')) AS product_name, CAST(qty AS DOUBLE) AS qty,
  CAST(unit AS VARCHAR) AS unit, CAST(amount AS DOUBLE) AS amount, nullif(trim(CAST(customer_id AS VARCHAR)), '') AS customer_id, nullif(trim(CAST(customer_name AS VARCHAR)), '') AS customer_name,
  CAST(staff AS VARCHAR) AS staff, CAST(channel AS VARCHAR) AS channel, CAST(payment AS VARCHAR) AS payment,
  coalesce(CAST(is_cancelled AS BOOLEAN), false) AS line_cancelled, coalesce(CAST(is_returned AS BOOLEAN), false) AS line_returned,
  lower(trim(CAST(line_kind AS VARCHAR))) AS line_kind"""
REV = "line_kind IN ('item', 'service')"


def unit_spread(db, sql):
    rows = db.execute(f"""WITH t AS (SELECT product_name p, lower(trim(unit)) u, SUM(TRY_CAST(amount AS DOUBLE)) / NULLIF(SUM(TRY_CAST(qty AS DOUBLE)), 0) price FROM ({sql})
        WHERE TRY_CAST(qty AS DOUBLE) > 0 AND TRY_CAST(amount AS DOUBLE) > 0 AND product_name IS NOT NULL AND unit IS NOT NULL GROUP BY 1, 2 HAVING COUNT(*) >= 3)
        SELECT p, MAX(price) / MIN(price) r FROM t WHERE price > 0 GROUP BY p HAVING COUNT(*) >= 2 ORDER BY r""").fetchall()
    if not rows:
        return None, 0, None
    return rows[len(rows) // 2][1], len(rows), rows[-1][0]


def mixed_price_items(db, table):
    return [p for (p,) in db.execute(f"""SELECT product_name FROM (SELECT product_name, TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE) x FROM {table}
        WHERE line_kind = 'item' AND TRY_CAST(qty AS DOUBLE) > 0 AND TRY_CAST(amount AS DOUBLE) > 0 AND product_name IS NOT NULL)
        GROUP BY 1 HAVING COUNT(*) >= 20 AND quantile_cont(x, 0.95) > 3 * quantile_cont(x, 0.05) ORDER BY COUNT(*) DESC""").fetchall()]


def has_cost(sql):
    """True when the mapping SELECT outputs a `cost` column."""
    return bool(re.search(r'(?i)\bAS\s+"?cost"?\s*(,|\n|$|FROM\b)', sql))


def has_qty_recorded(sql):
    """True when the mapping SELECT outputs a `qty_recorded` column."""
    return bool(re.search(r'(?i)\bAS\s+"?qty_recorded"?\s*(,|\n|$|FROM\b)', sql))


def has_unit_recorded(sql):
    """True when the mapping SELECT outputs a `unit_recorded` column."""
    return bool(re.search(r'(?i)\bAS\s+"?unit_recorded"?\s*(,|\n|$|FROM\b)', sql))


def cost_test(db, prefix, sql):
    """Drafting check: cost written on a sale line is per sale unit AS SOLD, not per converted base unit."""
    if not has_cost(sql):
        return
    n, hi = db.execute(
        f"SELECT count(cost), count(*) FILTER (WHERE cost > 2 * amount AND amount > 0) "
        f"FROM {prefix}sales WHERE line_kind = 'item'"
    ).fetchone()
    if hi >= max(5, 0.005 * (n or 0)):
        ex = db.execute(
            f"SELECT product_name, unit, cost, amount FROM {prefix}sales "
            f"WHERE line_kind = 'item' AND cost > 2 * amount AND amount > 0 LIMIT 1"
        ).fetchone()
        raise ValueError(
            f"cost: {hi} item lines cost more than twice their amount (e.g. '{ex[0]}': cost {ex[2]:.0f}, amount {ex[3]:.0f}). "
            "The cost on a sale line is per unit AS SOLD: cost = the quantity as recorded on the line "
            "(not the quantity converted to base units) x that unit cost"
        )


def qty_test(db, prefix):
    bad = mixed_price_items(db, f"{prefix}sales")
    if len(bad) >= 2:
        raise ValueError(f"price per qty differs over 3x between lines of the same item on {len(bad)} items, e.g. '{bad[0]}': qty is not in one base unit. "
                         "Multiply by the factor only the lines recorded in the larger unit (compare the line's own unit with the conversion table), "
                         "keep lines already in the base unit as recorded")


def parse_select(text):
    if "</think>" in text:
        text = text.split("</think>")[-1]
    elif "<think>" in text:
        raise ValueError("thought cut off before closing </think>")
    s = re.findall(r"```(?:sql)?\s*(.*?)```", text, re.S)
    sql = s[-1].strip().rstrip(";") if s else ""
    if not re.match(r"(?is)\s*(with|select)\b", sql) or re.search(r"(?i)\b(insert|update|delete|create|drop|alter|copy|attach|detach|install|load|pragma|export|import|read_csv|read_parquet|read_json|read_blob|parquet_scan|scan_csv|glob)\b", sql):
        raise ValueError("need one read-only SELECT in ```sql``` (no write or file-reading operations)")
    return sql


def _drop_prefix(db, prefix):
    for n in ("sales_all", "sales", "orders_all", "orders"):
        try:
            db.execute(f"DROP TABLE IF EXISTS {prefix}{n}")
        except Exception:
            pass


def _timed_run(db, fn, timeout: float = 60, cleanup_prefix=None):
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
            raise TimeoutError(f"view query timed out after {timeout}s")
        return res
    except Exception:
        done.set()
        watcher.join(timeout=0.5)
        if cleanup_prefix:
            _drop_prefix(db, cleanup_prefix)
        raise
    finally:
        done.set()
        watcher.join(timeout=0.5)


def build(db, sql, prefix="v_"):
    """Materialize the four canonical tables from the model's SELECT."""
    walkin_sql = ", ".join(f"'{w}'" for w in _WALKIN_EXACT)
    key_sql = ", ".join(f"'{k}'" for k in _WALKIN_KEYS)
    opt_cost = has_cost(sql)
    opt_qrec = has_qty_recorded(sql)
    opt_urec = has_unit_recorded(sql)
    select_cols = COLS
    main_extra = ""
    top_extra = ""
    if opt_cost:
        select_cols += ", CAST(cost AS DOUBLE) AS cost"
        main_extra += ", r.cost"
        top_extra += ", NULL::DOUBLE AS cost"
    if opt_qrec:
        select_cols += ", CAST(qty_recorded AS DOUBLE) AS qty_recorded"
        main_extra += ", r.qty_recorded"
        top_extra += ", t._top_qty AS qty_recorded"
    if opt_urec:
        select_cols += ", CAST(unit_recorded AS VARCHAR) AS unit_recorded"
        main_extra += ", r.unit_recorded"
        top_extra += ", 'phần'::VARCHAR AS unit_recorded"
    db.execute(f"""CREATE OR REPLACE TABLE {prefix}sales_all AS
        WITH src AS ({sql}), t0_raw AS (SELECT row_number() OVER () AS _row_id, {select_cols} FROM src),
        _t0_flagged AS (
            SELECT *,
                (
                    line_kind = 'item'
                    AND product_name IS NOT NULL
                    AND strpos(product_name, ' + ') > 0
                    AND regexp_matches(trim(product_name), '\\s\\+\\s.+\\([0-9][0-9.,\\s]*(?:đ|d|vnđ|vnd|k|nghìn|tr[0-9]*)?\\)\\s*$', 'i')
                ) AS _has_inline_topping
            FROM t0_raw
        ),
        _t0_extras AS (
            SELECT r.*, trim(_u.part) AS _top_part
            FROM _t0_flagged r,
                 unnest(string_split(r.product_name, ' + ')) WITH ORDINALITY AS _u(part, part_idx)
            WHERE r._has_inline_topping AND _u.part_idx > 1
        ),
        _t0_top_parsed AS (
            SELECT *,
                regexp_replace(replace(replace(lower(trim(regexp_extract(_top_part, '\\(([^()]+)\\)\\s*$', 1))), 'nghìn', 'k'), ' ', ''), '(?:vnđ|vnd|đ|d)$', '') AS _top_tok,
                COALESCE(TRY_CAST(regexp_extract(_top_part, '^([0-9]+)\\s+', 1) AS DOUBLE), 1.0) AS _top_qty,
                trim(regexp_replace(regexp_replace(_top_part, '^[0-9]+\\s+', ''), '\\s*\\([^()]+\\)\\s*$', '')) AS _top_bare
            FROM _t0_extras
        ),
        _t0_toppings AS (
            SELECT *,
                CASE WHEN lower(_top_bare) LIKE 'topping %' THEN _top_bare ELSE 'Topping ' || _top_bare END AS _top_name,
                CASE
                    WHEN regexp_matches(_top_tok, 'tr[0-9]+$') THEN
                        TRY_CAST(split_part(_top_tok, 'tr', 1) AS DOUBLE) * 1000000
                        + TRY_CAST(rpad(split_part(_top_tok, 'tr', 2), 3, '0') AS DOUBLE) * 1000
                    WHEN ends_with(_top_tok, 'tr') THEN
                        TRY_CAST(replace(regexp_extract(_top_tok, '^([+-]?[0-9]+[.,]?[0-9]*)', 1), ',', '.') AS DOUBLE) * 1000000
                    WHEN ends_with(_top_tok, 'k') THEN
                        TRY_CAST(replace(regexp_extract(_top_tok, '^([+-]?[0-9]+[.,]?[0-9]*)', 1), ',', '.') AS DOUBLE) * 1000
                    ELSE
                        TRY_CAST(regexp_replace(_top_tok, '[.,]', '', 'g') AS DOUBLE)
                END AS _top_amt
            FROM _t0_top_parsed
        ),
        _t0_top_sum AS (
            SELECT _row_id, SUM(COALESCE(_top_amt, 0)) AS _top_total
            FROM _t0_toppings
            GROUP BY _row_id
        ),
        _t0_split AS (
            SELECT
                r.order_id, r.order_date, r.order_ts,
                CASE
                    WHEN r._has_inline_topping AND (r.product_code IS NULL OR r.product_code = r.product_name)
                    THEN trim(regexp_replace(split_part(r.product_name, ' + ', 1), '\\s+', ' ', 'g'))
                    ELSE r.product_code
                END AS product_code,
                r.product_group,
                CASE
                    WHEN r._has_inline_topping
                    THEN trim(regexp_replace(split_part(r.product_name, ' + ', 1), '\\s+', ' ', 'g'))
                    ELSE r.product_name
                END AS product_name,
                r.qty, r.unit,
                CASE
                    WHEN r._has_inline_topping AND s._top_total > 0
                    THEN CASE WHEN coalesce(r.amount, 0) < 0 THEN r.amount + s._top_total ELSE r.amount - s._top_total END
                    ELSE r.amount
                END AS amount,
                r.customer_id, r.customer_name, r.staff, r.channel, r.payment, r.line_cancelled, r.line_returned, r.line_kind{main_extra}
            FROM _t0_flagged r
            LEFT JOIN _t0_top_sum s USING (_row_id)
            UNION ALL
            SELECT
                t.order_id, t.order_date, t.order_ts,
                t._top_name AS product_code,
                NULL::VARCHAR AS product_group,
                t._top_name AS product_name,
                t._top_qty AS qty,
                'phần' AS unit,
                t._top_amt AS amount,
                t.customer_id, t.customer_name, t.staff, t.channel, t.payment, t.line_cancelled, t.line_returned, 'item' AS line_kind{top_extra}
            FROM _t0_toppings t
            WHERE t._top_amt IS NOT NULL AND t._top_bare IS NOT NULL AND t._top_bare <> ''
        ),
        _t0_has_top AS (SELECT coalesce(bool_or(_has_inline_topping), FALSE) AS any_top FROM _t0_flagged),
        _t0_keyed AS (
            SELECT
                *,
                (SELECT any_top FROM _t0_has_top) AS _apply_pcanon,
                nullif(trim(regexp_replace(replace(strip_accents(lower(product_name)), 'đ', 'd'), '[^a-z0-9]+', ' ', 'g')), '') AS _pname_key
            FROM _t0_split
        ),
        _t0_pcanon AS (
            SELECT
                *,
                CASE
                    WHEN _apply_pcanon AND line_kind = 'item' AND _pname_key IS NOT NULL THEN coalesce(
                        mode(product_name) FILTER (
                            WHERE replace(strip_accents(lower(product_name)), 'đ', 'd') <> lower(product_name)
                              AND product_name <> upper(product_name)
                        ) OVER (PARTITION BY _pname_key),
                        mode(product_name) FILTER (WHERE product_name <> upper(product_name)) OVER (PARTITION BY _pname_key),
                        mode(product_name) OVER (PARTITION BY _pname_key)
                    )
                    ELSE product_name
                END AS _canon_pname
            FROM _t0_keyed
        ),
        t0 AS (
            SELECT * EXCLUDE (_apply_pcanon, _pname_key, _canon_pname)
            REPLACE (
                _canon_pname AS product_name,
                CASE WHEN product_code = product_name THEN _canon_pname ELSE product_code END AS product_code
            )
            FROM _t0_pcanon
        ),
        t1 AS (SELECT * REPLACE (
            coalesce(
                CASE
                    WHEN lower(trim(customer_id)) = lower(trim(customer_name))
                         OR lower(trim(customer_id)) IN ({walkin_sql})
                         OR regexp_replace(replace(strip_accents(lower(customer_id)), 'đ', 'd'), '[^a-z0-9]', '', 'g') IN ({key_sql})
                    THEN NULL
                    ELSE customer_id
                END,
                nullif(regexp_replace(replace(strip_accents(lower(regexp_replace(customer_name, '[+]?[0-9][0-9[:space:].()-]{{7,}}[0-9]', '', 'g'))), 'đ', 'd'), '[^a-z0-9]', '', 'g'), ''),
                nullif(regexp_replace(replace(strip_accents(lower(customer_name)), 'đ', 'd'), '[^a-z0-9]', '', 'g'), '')
            ) AS customer_id,
            CASE
                WHEN line_kind = 'item' AND (
                    (amount < 0 AND product_group IS NULL AND NOT line_cancelled AND NOT line_returned)
                    OR regexp_matches(
                        lower(trim(coalesce(product_name, ''))),
                        '^(voucher|chiết khấu|chiet khau|giảm giá|giam gia|phí ship|phi ship|phí giao hàng|phi giao hang|dùng [0-9]+ điểm|dung [0-9]+ diem|đổi điểm|doi diem)$'
                    )
                )
                THEN 'adjust'
                ELSE line_kind
            END AS line_kind
        ) FROM t0),
        t1b AS (SELECT *,
                nullif(lower(regexp_extract(trim(staff), '[^.[:space:]]+$')), '') AS _staff_tok,
                regexp_replace(lower(trim(coalesce(staff, ''))), '^(?:a\\.?\\s*|anh\\s+|ch[iị]\\s+|c\\.?\\s*)', '') AS _staff_bare
                FROM t1),
        t AS (SELECT * EXCLUDE (customer_id, customer_name, _staff_tok, _staff_bare) REPLACE (
                  CASE
                      WHEN _staff_tok IS NOT NULL
                           AND min(trim(staff)) FILTER (WHERE strpos(_staff_bare, ' ') > 0) OVER (PARTITION BY _staff_tok)
                             = max(trim(staff)) FILTER (WHERE strpos(_staff_bare, ' ') > 0) OVER (PARTITION BY _staff_tok)
                      THEN coalesce(max(trim(staff)) FILTER (WHERE strpos(_staff_bare, ' ') > 0) OVER (PARTITION BY _staff_tok), staff)
                      ELSE staff
                  END AS staff
              ),
              customer_id AS customer_key,
              CASE WHEN customer_id IS NOT NULL THEN mode(customer_name) OVER (PARTITION BY customer_id) END AS customer_name FROM t1b)
        SELECT *, bool_or(line_cancelled) OVER w AS is_cancelled, bool_or(line_returned) OVER w AS is_returned,
               NOT bool_or(line_cancelled OR line_returned) OVER w AS is_valid
        FROM t WINDOW w AS (PARTITION BY order_id)""")
    db.execute(f"CREATE OR REPLACE TABLE {prefix}sales AS SELECT * FROM {prefix}sales_all WHERE is_valid AND {REV}")
    db.execute(f"""CREATE OR REPLACE TABLE {prefix}orders_all AS SELECT order_id, min(order_date) AS order_date, min(order_ts) AS order_ts,
        bool_or(is_cancelled) AS is_cancelled, bool_or(is_returned) AS is_returned, bool_and(is_valid) AS is_valid,
        any_value(customer_key) AS customer_key, any_value(customer_name) AS customer_name, any_value(staff) AS staff, any_value(channel) AS channel, any_value(payment) AS payment,
        coalesce(sum(amount) FILTER (WHERE {REV}), 0) AS revenue, count(*) FILTER (WHERE {REV}) AS n_lines
        FROM {prefix}sales_all GROUP BY order_id""")
    db.execute(f"CREATE OR REPLACE TABLE {prefix}orders AS SELECT * FROM {prefix}orders_all WHERE is_valid")
    rows, orders, rev, ncan, nret, dated, bad = db.execute(f"""SELECT count(*), count(DISTINCT order_id),
        round(sum(amount) FILTER (WHERE is_valid AND {REV})), count(DISTINCT order_id) FILTER (WHERE is_cancelled),
        count(DISTINCT order_id) FILTER (WHERE is_returned), avg(CAST(order_date IS NOT NULL AS INT)),
        count(*) FILTER (WHERE line_kind IS NULL OR line_kind NOT IN ('item', 'service', 'adjust')) FROM {prefix}sales_all""").fetchone()
    if not rows or not rev or rev <= 0 or (dated or 0) < _MIN_DATED_RATE or bad:
        raise ValueError(f"unusable view: rows={rows} revenue={rev} share of rows with order_date={(dated or 0):.2f} rows with invalid line_kind={bad}")
    dup = rows - db.execute(f"SELECT count(*) FROM (SELECT DISTINCT * FROM {prefix}sales_all)").fetchone()[0]
    if dup > _MAX_DUP_RATE * rows:
        raise ValueError(f"{dup} lines are exact copies: a join duplicates lines; join each lookup table on a unique key (one row per key)")
    nul = db.execute(f"SELECT avg(CAST(product_name IS NULL AS INT)) FROM {prefix}sales_all WHERE line_kind = 'item'").fetchone()[0] or 0
    if _MAX_NULL_PRODUCT_RATE < nul < 1:
        raise ValueError(f"product_name is NULL on {nul:.0%} of item lines: keep the line's own name when the catalog has no match")
    multi = db.execute(f"SELECT avg(CAST(n > 1 AS INT)) FROM (SELECT count(DISTINCT order_date) AS n FROM {prefix}sales_all GROUP BY order_id)").fetchone()[0] or 0
    if multi > _MAX_MULTI_DATE_RATE:
        raise ValueError(f"order_id is not unique per order: {multi:.0%} of order_ids span several dates; build a unique id")
    adj = db.execute(f"""SELECT count(*) FROM {prefix}sales_all WHERE is_valid AND line_kind = 'adjust'
        AND product_name IN (SELECT product_name FROM {prefix}sales_all WHERE line_kind = 'item')""").fetchone()[0]
    if adj > _MAX_ADJ_AS_ITEM_RATE * rows:
        raise ValueError(f"{adj} lines of valid orders are 'adjust' but carry a product name that is sold as an item: "
                         "adjust is only for voucher / points / order-discount / non-revenue fee lines, a discounted product line is an item")
    wk = db.execute(f"""SELECT coalesce(any_value(customer_name), any_value(customer_key)), count(*) AS n
        FROM {prefix}orders
        WHERE lower(trim(customer_name)) IN ({walkin_sql}) OR customer_key IN ({key_sql})""").fetchone()
    if wk and wk[1]:
        raise ValueError(f"walk-in label '{wk[0]}' was left non-NULL on {wk[1]} valid orders: "
                         "map every walk-in spelling (khách lẻ, kl, lẻ, vãng lai, blank) to NULL in BOTH customer_id AND customer_name, comparing lower(trim(name))")
    top = db.execute(f"""SELECT any_value(customer_name), count(*) AS n FROM {prefix}orders WHERE customer_key IS NOT NULL
        GROUP BY customer_key ORDER BY n DESC LIMIT 10""").fetchall()
    nord = db.execute(f"SELECT count(*) FROM {prefix}orders").fetchone()[0]
    ncust = db.execute(f"SELECT count(DISTINCT customer_key) FROM {prefix}orders WHERE customer_key IS NOT NULL").fetchone()[0]
    for i in range(min(3, len(top))):
        if top[i][1] > _MAX_WALKIN_RATE * nord and (i == 0 or ncust >= 10):
            nxt = top[i + 1][1] if i + 1 < len(top) else 0
            if top[i][1] > 10 * nxt:
                names = ", ".join(f"'{n}'" for n, _ in top[: i + 1] if n)
                raise ValueError(f"customer_name {names} owns over 10x as many orders as typical customers: that is a walk-in label; "
                                 "map every spelling of it to NULL in BOTH customer_id AND customer_name, comparing lower(trim(name))")
    return rows, orders, rev, ncan, nret


_raw: weakref.WeakKeyDictionary = weakref.WeakKeyDictionary()


def raw_values(db):
    cols = tuple(db.execute("SELECT table_name, column_name FROM information_schema.columns WHERE data_type = 'VARCHAR' AND table_name <> 'calendar' "
                            "AND NOT starts_with(table_name, 'v_') AND NOT starts_with(table_name, '_cand_') AND NOT ends_with(table_name, '__excluded') ORDER BY 1, 2").fetchall())
    if db not in _raw or _raw[db][0] != cols:
        _raw[db] = (cols, {str(x[0]).strip().lower() for tab, col in cols
                           for x in db.execute(f'SELECT DISTINCT "{col}" FROM "{tab}" WHERE "{col}" IS NOT NULL LIMIT 50000').fetchall()})
    return _raw[db][1]


def missed_names(db, prefix, where, limit=4):
    names = db.execute(f"SELECT product_name, count(*) FROM {prefix}sales_all WHERE line_kind = 'item' AND product_name IS NOT NULL AND {where} "
                       f"GROUP BY 1 ORDER BY 2 DESC LIMIT {limit}").fetchall()
    cols = db.execute("SELECT table_name, column_name FROM information_schema.columns WHERE data_type = 'VARCHAR' AND table_name <> 'calendar' "
                      "AND NOT starts_with(table_name, 'v_') AND NOT starts_with(table_name, '_cand_') AND NOT ends_with(table_name, '__excluded') AND NOT starts_with(column_name, '_') ORDER BY 1, 2").fetchall()
    said = []
    for name, n in names:
        at = [f'"{tab}"."{col}"' for tab, col in cols if db.execute(f"""SELECT 1 FROM "{tab}" WHERE lower(trim("{col}")) = lower(trim(?)) LIMIT 1""", [name]).fetchone()]
        said.append(f"'{name}' ({n} lines, written in {', '.join(at[:3]) or 'no column'})")
    return ". Missed lines: " + "; ".join(said) if said else ""


def catalog_test(db, prefix, sql=""):
    rows = db.execute(f"SELECT count(*) FROM {prefix}sales_all").fetchone()[0]
    made = [(g, n) for g, n in db.execute(f"SELECT product_group, count(*) FROM {prefix}sales_all WHERE line_kind = 'item' AND product_group IS NOT NULL "
                                          "GROUP BY 1 ORDER BY 2 DESC").fetchall() if g.strip().lower() not in raw_values(db)]
    if sum(n for _, n in made) > 0.02 * rows:
        where = "product_group IN (" + ", ".join("'" + g.replace("'", "''") + "'" for g, _ in made) + ")"
        raise ValueError(f"product_group '{made[0][0]}' is on {made[0][1]} lines but is no value of any table: those lines did not match the "
                         "catalog; match it on every way a line names the item (code or abbreviation, and full name)" + missed_names(db, prefix, where))
    nul = db.execute(f"SELECT avg(CAST(product_group IS NULL AS INT)) FROM {prefix}sales_all WHERE line_kind = 'item'").fetchone()[0] or 0
    if 0.02 < nul < 1:
        raise ValueError(f"product_group is NULL on {nul:.0%} of item lines while the other lines have one: those lines did not match the "
                         "catalog; match it on every way a line names the item (code or abbreviation, and full name); "
                         "if the missed lines are voucher, points ('Dùng ... điểm'), discount or shipping lines, set their line_kind to 'adjust' (using LIKE for patterns)"
                         + missed_names(db, prefix, "product_group IS NULL"))
    has_pg = db.execute(f"SELECT count(product_group) FROM {prefix}sales_all WHERE line_kind = 'item'").fetchone()[0]
    if has_pg and sql and re.search(r"(?is)\b(?:coalesce|ifnull)\s*\([^)]*,\s*'[^']+'\s*\)\s+as\s+\"?product_group\"?", sql):
        raise ValueError(
            "do NOT fill unmatched product_group with a constant fallback like COALESCE(..., '...') — "
            "leave unmatched product_group as NULL, and join the catalog table on BOTH code/abbreviation AND full name "
            "(e.g. lower(trim(line_col)) = lower(trim(cat.code)) OR lower(trim(line_col)) = lower(trim(cat.name)))"
        )
    if has_pg and sql:
        pg_vals = {
            g.strip().lower()
            for (g,) in db.execute(f"SELECT DISTINCT product_group FROM {prefix}sales_all WHERE line_kind = 'item' AND product_group IS NOT NULL").fetchall()
        }
        for t in read_tables(db, sql):
            t_rows = db.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0]
            if not t_rows or t_rows > 5000:
                continue
            vcols = [
                c for c, ty in db.execute("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = ?", [t]).fetchall()
                if not c.startswith("_") and ("CHAR" in ty.upper() or ty.upper() == "TEXT")
            ]
            grp_cols = []
            for c in vcols:
                vals = {
                    str(v[0]).strip().lower()
                    for v in db.execute(f'SELECT DISTINCT "{c}" FROM "{t}" WHERE "{c}" IS NOT NULL LIMIT 100').fetchall()
                }
                if 2 <= len(vals) <= 50 and len(vals & pg_vals) >= 1 and 2 * len(vals & pg_vals) >= len(vals):
                    grp_cols.append(c)
            for gc in grp_cols:
                for nc in vcols:
                    if nc == gc:
                        continue
                    matched, mismatch, ex_name, ex_cat_grp, ex_got_grp = db.execute(
                        f"""WITH cat AS (
                                SELECT lower(trim(CAST("{nc}" AS VARCHAR))) AS k, ANY_VALUE(trim(CAST("{gc}" AS VARCHAR))) AS cg
                                FROM "{t}"
                                WHERE "{nc}" IS NOT NULL AND "{gc}" IS NOT NULL
                                GROUP BY 1
                                HAVING count(DISTINCT lower(trim(CAST("{gc}" AS VARCHAR)))) = 1
                            )
                            SELECT
                                count(*),
                                count(*) FILTER (WHERE lower(trim(coalesce(s.product_group, ''))) <> lower(cat.cg)),
                                any_value(s.product_name) FILTER (WHERE lower(trim(coalesce(s.product_group, ''))) <> lower(cat.cg)),
                                any_value(cat.cg) FILTER (WHERE lower(trim(coalesce(s.product_group, ''))) <> lower(cat.cg)),
                                any_value(s.product_group) FILTER (WHERE lower(trim(coalesce(s.product_group, ''))) <> lower(cat.cg))
                            FROM {prefix}sales_all s
                            JOIN cat ON lower(trim(s.product_name)) = cat.k
                            WHERE s.line_kind = 'item' AND s.product_name IS NOT NULL"""
                    ).fetchone()
                    if matched and matched >= 5 and mismatch >= 3 and mismatch > 0.01 * rows:
                        raise ValueError(
                            f"{mismatch} item lines match \"{t}\".\"{nc}\" (e.g. '{ex_name}' -> catalog \"{t}\".\"{gc}\"='{ex_cat_grp}') "
                            f"but got product_group='{ex_got_grp}': join the catalog on BOTH code/abbreviation AND full name (with OR), "
                            "and NEVER fallback unmatched product_group to a literal constant with COALESCE"
                        )


def read_tables(db, sql):
    tabs = [t for (t,) in db.execute("SELECT table_name FROM information_schema.tables").fetchall()]
    return [t for t in tabs if t != "calendar" and not t.startswith(("v_", "_cand_")) and not t.endswith("__excluded") and re.search(r'(?i)"' + re.escape(t) + r'"|\b' + re.escape(t) + r'\b', sql)]


def time_test(db, prefix, sql):
    n, timed = db.execute(f"SELECT count(*), count(*) FILTER (WHERE order_ts IS NOT NULL AND CAST(order_ts AS TIME) <> TIME '00:00:00') FROM {prefix}sales_all").fetchone()
    if not n or timed >= 0.05 * n:
        return
    for t in read_tables(db, sql):
        for c, ty in db.execute("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = ?", [t]).fetchall():
            if c.startswith("_"):
                continue
            ty = ty.upper()
            try:
                if "TIMESTAMP" in ty:
                    k, m = db.execute(f"""SELECT count(*) FILTER (WHERE CAST("{c}" AS TIME) <> TIME '00:00:00'), count("{c}") FROM "{t}" """).fetchone()
                elif ty == "TIME":
                    k, m = db.execute(f"""SELECT count(*) FILTER (WHERE "{c}" <> TIME '00:00:00'), count("{c}") FROM "{t}" """).fetchone()
                elif "CHAR" in ty or ty == "TEXT":
                    k, m = db.execute(
                        f"""SELECT count(*) FILTER (WHERE regexp_matches(trim("{c}"), '^\\d{{1,2}}:\\d{{2}}(:\\d{{2}}(\\.\\d+)?)?$')
                                AND TRY_CAST(trim("{c}") AS TIME) IS NOT NULL AND TRY_CAST(trim("{c}") AS TIME) <> TIME '00:00:00'),
                            count("{c}") FROM "{t}" """
                    ).fetchone()
                else:
                    continue
            except Exception as e:
                if "interrupt" in str(e).lower() or isinstance(e, TimeoutError):
                    raise
                continue
            if m and k > 0.5 * m:
                raise ValueError(f'order_ts has no time of day on any of {n} lines, but "{t}"."{c}" records times: take order_ts from the column '
                                 "that holds the time the order was created (rulebook: shifts and hours go by it), combined with the date if it holds only a time")


def split_test(db, prefix):
    rows = db.execute(f"""WITH s AS (SELECT product_name p, amount / qty pr FROM {prefix}sales_all WHERE line_kind = 'item' AND qty > 0 AND amount > 0 AND product_name IS NOT NULL),
        m AS (SELECT p, median(pr) md, count(*) n FROM s GROUP BY p HAVING count(*) >= 10),
        r AS (SELECT s.p, m.n, greatest(s.pr / m.md, m.md / s.pr) x FROM s JOIN m USING (p)),
        o AS (SELECT p, n, count(*) FILTER (WHERE x >= 1.8 AND abs(x - round(x)) <= 0.1 * round(x)) k, median(x) FILTER (WHERE x >= 1.8 AND abs(x - round(x)) <= 0.1 * round(x)) f FROM r GROUP BY p, n)
        SELECT p, n, k, round(f) FROM o WHERE k >= 3 AND (k >= 0.02 * n OR k >= 20) ORDER BY k DESC""").fetchall()
    if rows:
        p, n, k, f = rows[0]
        more = f" (and {len(rows) - 1} more items)" if len(rows) > 1 else ""
        raise ValueError(f"item '{p}': {k} of its {n} lines are priced per qty about {f:.0f} times apart from the others{more}, so qty is not in one base unit on them. "
                         "Multiply by a unit's factor only the lines recorded in that unit (match the conversion table on the item AND on the line's unit), times 1 for lines already in the base unit")


def unit_test(db, prefix, sql=""):
    nul_unit = db.execute(f"SELECT avg(CAST(unit IS NULL AS INT)) FROM {prefix}sales_all WHERE line_kind = 'item'").fetchone()[0] or 0
    if 0.15 < nul_unit < 1:
        raise ValueError(
            f"unit is NULL on {nul_unit:.0%} of item lines while other lines have a unit: "
            "use COALESCE(main_unit_col, inline_unit_col) or the catalog base unit so every item line has its unit"
        )
    rows = db.execute(f"""WITH t AS (SELECT product_name p, lower(trim(unit)) u, SUM(amount) / NULLIF(SUM(qty), 0) price FROM {prefix}sales_all
        WHERE line_kind = 'item' AND qty > 0 AND amount > 0 AND product_name IS NOT NULL AND unit IS NOT NULL GROUP BY 1, 2 HAVING COUNT(*) >= 3)
        SELECT p, MAX(price) / MIN(price) r FROM t WHERE price > 0 GROUP BY p HAVING COUNT(*) >= 2 ORDER BY r""").fetchall()
    if len(rows) >= 2 and rows[len(rows) // 2][1] < 1.2:
        med, p = rows[len(rows) // 2][1], rows[-1][0]
        raise ValueError(f"on {len(rows)} items (e.g. '{p}'), different units in 'unit' have nearly the same price per qty ({med:.2f}x): "
                         "qty is already in ONE base unit, so 'unit' must also be the catalog/conversion base unit (never the raw line's large unit)")


MISSING = {
    "staff": r"(?:^|_)(?:tho|nhan_vien|nv|ktv|ky_thuat(?:_vien)?|nguoi_(?:ban|lam|xu_ly|phu_trach)|thu_ngan|phuc_vu|staff|seller|cashier)(?:_|$)",
    "channel": r"(?:^|_)(?:kenh|kenh_ban|nguon_don|channel)(?:_|$)",
    "payment": r"(?:^|_)(?:thanh_toan|hinh_thuc_tt|httt|pttt|payment)(?:_|$)",
    "unit": r"(?:^|_)(?:dvt|don_vi|don_vi_tinh|don_vi_co_ban|unit)(?:_|$)",
}


def meta_col_test(db, prefix, sql):
    n, staff_cnt = db.execute(f"SELECT count(*), count(staff) FROM {prefix}sales_all").fetchone()
    if not n or staff_cnt:
        return
    for t in read_tables(db, sql):
        for c, _ty in db.execute("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = ?", [t]).fetchall():
            if c.startswith("_"):
                continue
            if re.search(r"(?i)^(nhân viên|nhan vien|nhân viên bán|nhan vien ban|mã nv|ma nv|tên nv|ten nv|thợ|tho|người bán|nguoi ban|thu ngân|thu ngan)$", c.strip()):
                m = db.execute(f'SELECT count("{c}") FROM "{t}"').fetchone()[0]
                if m:
                    raise ValueError(f'staff is NULL on all lines, but "{t}"."{c}" records the staff/worker: map it to staff')


def tests(db, prefix, sql):
    catalog_test(db, prefix, sql)
    time_test(db, prefix, sql)
    meta_col_test(db, prefix, sql)
    split_test(db, prefix)
    qty_test(db, prefix)
    unit_test(db, prefix, sql)
    cost_test(db, prefix, sql)


def check(db, texts, timeout: float = 60):
    out, cache = [], {}
    for t in texts:
        try:
            sql = parse_select(t)
        except Exception as e:
            out.append((None, str(e)[:300]))
            continue
        if sql in cache:
            out.append(cache[sql])
            continue
        try:
            def _run(sql=sql):
                fp = build(db, sql, "_cand_")
                tests(db, "_cand_", sql)
                return fp

            fp = _timed_run(db, _run, timeout=timeout, cleanup_prefix="_cand_")
            res = (fp, sql)
        except Exception as e:
            res = (None, str(e)[:300])
        cache[sql] = res
        out.append(res)
    _drop_prefix(db, "_cand_")
    return out


def qty_by_price(sql):
    if has_qty_recorded(sql) and has_unit_recorded(sql):
        return f"""WITH _qbp_b AS ({sql}),
_qbp_m AS (SELECT product_name AS n, lower(trim(unit_recorded)) AS u, date_trunc('month', TRY_CAST(order_date AS DATE)) AS m,
                  median(TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty_recorded AS DOUBLE)) AS pr
           FROM _qbp_b
           WHERE TRY_CAST(qty_recorded AS DOUBLE) > 0 AND TRY_CAST(amount AS DOUBLE) > 0 AND product_name IS NOT NULL AND unit_recorded IS NOT NULL
           GROUP BY 1, 2, 3),
_qbp_g AS (SELECT n, u, median(pr) AS pr FROM _qbp_m GROUP BY 1, 2),
_qbp_base AS (SELECT n, arg_min(u, pr) AS bu FROM _qbp_g GROUP BY 1),
_qbp_r AS (SELECT a.n, a.u, median(a.pr / b.pr) AS r
           FROM _qbp_m a JOIN _qbp_base x ON x.n = a.n JOIN _qbp_m b ON b.n = a.n AND b.u = x.bu AND b.m = a.m
           GROUP BY 1, 2),
_qbp_k AS (SELECT g.n, g.u, greatest(1, round(coalesce(r.r, g.pr / min(g.pr) OVER (PARTITION BY g.n)))) AS k
           FROM _qbp_g g LEFT JOIN _qbp_r r ON r.n = g.n AND r.u = g.u)
SELECT _qbp_b.* REPLACE (
    CASE WHEN _qbp_b.qty_recorded IS NOT NULL THEN TRY_CAST(_qbp_b.qty_recorded AS DOUBLE) * coalesce(_qbp_k.k, 1) ELSE _qbp_b.qty END AS qty,
    coalesce(_qbp_base.bu, _qbp_b.unit) AS unit
)
FROM _qbp_b
LEFT JOIN _qbp_k ON _qbp_b.product_name = _qbp_k.n AND lower(trim(_qbp_b.unit_recorded)) = _qbp_k.u
LEFT JOIN _qbp_base ON _qbp_base.n = _qbp_b.product_name"""
    return f"""WITH _qbp_b AS ({sql}),
_qbp_p AS (SELECT product_name AS n, lower(trim(unit)) AS u, median(TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE)) AS pr
           FROM _qbp_b WHERE TRY_CAST(qty AS DOUBLE) > 0 AND TRY_CAST(amount AS DOUBLE) > 0 AND product_name IS NOT NULL GROUP BY 1, 2),
_qbp_k AS (SELECT n, u, greatest(1, round(pr / min(pr) OVER (PARTITION BY n))) AS k FROM _qbp_p),
_qbp_u AS (SELECT _qbp_b.* REPLACE (CASE WHEN _qbp_b.qty IS NOT NULL THEN TRY_CAST(_qbp_b.qty AS DOUBLE) * coalesce(_qbp_k.k, 1) END AS qty)
           FROM _qbp_b LEFT JOIN _qbp_k ON _qbp_b.product_name = _qbp_k.n AND lower(trim(_qbp_b.unit)) = _qbp_k.u),
_qbp_base AS (SELECT product_name AS n,
       quantile_cont(TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE), 0.2) AS base_p,
       quantile_cont(TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE), 0.1) AS p10,
       quantile_cont(TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE), 0.35) AS p35,
       quantile_cont(TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE), 0.98) AS p98
       FROM _qbp_u WHERE TRY_CAST(qty AS DOUBLE) > 0 AND TRY_CAST(amount AS DOUBLE) > 0 AND product_name IS NOT NULL
       GROUP BY 1 HAVING count(*) >= 10 AND p98 > 1.8 * p10 AND base_p > 0 AND (p35 - p10) <= 0.20 * base_p),
_qbp_m AS (SELECT _qbp_u.*, _qbp_base.base_p AS _qbp_base_p,
       coalesce(quantile_cont(TRY_CAST(_qbp_u.amount AS DOUBLE) / TRY_CAST(_qbp_u.qty AS DOUBLE), 0.2)
                FILTER (WHERE TRY_CAST(_qbp_u.qty AS DOUBLE) > 0 AND TRY_CAST(_qbp_u.amount AS DOUBLE) > 0
                        AND (TRY_CAST(_qbp_u.amount AS DOUBLE) / TRY_CAST(_qbp_u.qty AS DOUBLE)) < 1.8 * _qbp_base.base_p)
                OVER (PARTITION BY _qbp_u.product_name, date_trunc('month', TRY_CAST(_qbp_u.order_date AS DATE))),
                _qbp_base.base_p) AS _qbp_loc_p
       FROM _qbp_u LEFT JOIN _qbp_base ON _qbp_u.product_name = _qbp_base.n)
SELECT _qbp_m.* EXCLUDE (_qbp_base_p, _qbp_loc_p) REPLACE (
    CASE WHEN _qbp_loc_p IS NOT NULL AND TRY_CAST(qty AS DOUBLE) > 0 AND TRY_CAST(amount AS DOUBLE) > 0
              AND (TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE)) / _qbp_loc_p >= 1.8
              AND abs((TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE)) / _qbp_loc_p
                      - round((TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE)) / _qbp_loc_p))
                  <= 0.12 * round((TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE)) / _qbp_loc_p)
         THEN TRY_CAST(qty AS DOUBLE) * round((TRY_CAST(amount AS DOUBLE) / TRY_CAST(qty AS DOUBLE)) / _qbp_loc_p)
         ELSE qty END AS qty)
FROM _qbp_m"""


def _qty_sum(db, prefix="v_"):
    return db.execute(f"SELECT round(sum(TRY_CAST(qty AS DOUBLE))) FROM {prefix}sales_all WHERE line_kind = 'item'").fetchone()[0]


def _by_qty_vote(sqls, rank):
    votes = Counter(rank[s][0] for s in sqls)
    return max(rank, key=lambda s: (votes[rank[s][0]], *rank[s][1:]))


def _soft_score(db, s, prefix="v_"):
    passed = 0
    for fn in (
        lambda: catalog_test(db, prefix, s),
        lambda: time_test(db, prefix, s),
        lambda: meta_col_test(db, prefix, s),
        lambda: split_test(db, prefix),
        lambda: qty_test(db, prefix),
        lambda: unit_test(db, prefix, s),
        lambda: cost_test(db, prefix, s),
    ):
        try:
            fn()
            passed += 1
        except ValueError:
            pass
    filled = db.execute(f"SELECT count(product_group) + count(product_code) + count(staff) FROM {prefix}sales_all WHERE line_kind = 'item'").fetchone()[0]
    return passed, filled


def pick_soft(db, texts, timeout: float = 60):
    fps, sql_fp, failed_sqls = {}, {}, set()
    scores, qsums = {}, {}
    for t in texts:
        for part in reversed(t.split("\n#REPAIR\n")):
            try:
                sql = parse_select(part)
            except Exception:
                continue
            if sql in failed_sqls:
                continue
            if sql in sql_fp:
                fps.setdefault(sql_fp[sql], []).append(sql)
                break
            try:
                def _build_and_score(s=sql):
                    fp = build(db, s, "_cand_")
                    return fp, _soft_score(db, s, "_cand_"), _qty_sum(db, "_cand_")

                fp, sc, qs = _timed_run(db, _build_and_score, timeout=timeout, cleanup_prefix="_cand_")
                sql_fp[sql] = fp
                scores[sql], qsums[sql] = sc, qs
                fps.setdefault(fp, []).append(sql)
                break
            except Exception:
                failed_sqls.add(sql)
                continue
    _drop_prefix(db, "_cand_")
    if not fps:
        return None, 0
    valid_groups = [g for g in fps.values() if any(scores[s][0] >= 0 for s in g)]
    if not valid_groups:
        return None, 0
    max_n = max(len([s for s in g if scores[s][0] >= 0]) for g in valid_groups)
    viable = [g for g in valid_groups if len([s for s in g if scores[s][0] >= 0]) >= (max(2, max_n // 2) if max_n >= 2 else 1)] or valid_groups
    sqls = [s for s in max(viable, key=lambda g: (max(scores[s][0] for s in g), len([s for s in g if scores[s][0] >= 0]), max(scores[s][1] for s in g))) if scores[s][0] >= 0]
    rank = {s: [qsums[s], *scores[s]] for s in dict.fromkeys(sqls)}
    best = _by_qty_vote(sqls, rank)
    _timed_run(db, lambda: build(db, best), timeout=timeout, cleanup_prefix="v_")
    return best, len(sqls)


def pick(db, checked, timeout: float = 60):
    fps = {}
    for fp, sql in checked:
        if fp:
            fps.setdefault(fp, []).append(sql)
    if not fps:
        return None, 0
    sqls = max(fps.values(), key=len)
    rank = {}
    last_built = None
    for s in dict.fromkeys(sqls):
        _timed_run(db, lambda s=s: build(db, s), timeout=timeout, cleanup_prefix="v_")
        last_built = s
        rank[s] = [_qty_sum(db), db.execute("SELECT count(product_group) + count(product_code) FROM v_sales_all WHERE line_kind = 'item'").fetchone()[0]]
    best = _by_qty_vote(sqls, rank)
    if best != last_built:
        _timed_run(db, lambda: build(db, best), timeout=timeout, cleanup_prefix="v_")
    return best, len(sqls)


def hide_raw(db, meta, sql):
    lines = db.execute("SELECT count(*) FROM v_sales_all").fetchone()[0]
    used = {x.lower() for x in re.findall(r'(?i)\b(?:from|join)\s+"?(\w+)"?', sql)}
    raw = [t for t in meta["tables"] if t["name"].lower() in used and t["name"] != "calendar" and not t["name"].startswith("v_") and not t["name"].endswith("__excluded") and t["rows"] >= 0.2 * lines]
    if not raw:
        return meta, ""
    names = {t["name"] for t in raw}
    cols = compact_schema_text({"tables": raw}, max_chars=8000, max_distinct=15)
    return dict(meta, tables=[t for t in meta["tables"] if t["name"] not in names]), ("\n\nRAW SALES TABLES (hidden from SCHEMA to prefer canonical views; their extra columns are NOT in v_sales/v_orders — query the raw table directly when needed, excluding cancelled/returned orders):\n" + cols)


def add_order_level(db, sql, prefix="v_"):
    """Attach order-level numeric columns from a raw line table onto {prefix}orders_all / {prefix}orders once per order."""
    from .ingest import ORDER_ID, ckey, detect_order_level_columns, quote

    used = {x.lower() for x in re.findall(r'(?i)\b(?:from|join)\s+"?(\w+)"?', sql)}
    have = {r[0].lower() for r in db.execute(f"DESCRIBE {prefix}orders_all").fetchall()}
    norders = db.execute(f"SELECT count(*) FROM {prefix}orders_all").fetchone()[0]
    if not norders:
        return None
    for (t,) in db.execute("SELECT table_name FROM information_schema.tables").fetchall():
        if t.lower() not in used or t.startswith(("v_", "_")) or t.endswith("__excluded") or t == "calendar":
            continue
        cols = [c for c in detect_order_level_columns(db, t) if c.lower() not in have]
        desc = db.execute(f"DESCRIBE {quote(t)}").fetchall()
        ids = sorted((r[0] for r in desc if re.search(ORDER_ID, ckey(r[0]))), key=lambda c: ckey(c) == "stt")
        if not cols or not ids:
            continue
        typ = {r[0]: r[1] for r in desc}[ids[0]]
        key = (
            f"trim(CAST({quote(ids[0])} AS VARCHAR))"
            if typ == "VARCHAR"
            else f"CAST(TRY_CAST({quote(ids[0])} AS BIGINT) AS VARCHAR)"
        )
        hit = db.execute(f"SELECT count(*) FROM {prefix}orders_all WHERE order_id IN (SELECT {key} FROM {quote(t)})").fetchone()[0]
        if hit < 0.95 * norders:
            continue
        sel = ", ".join(f"any_value({quote(c)}) AS {quote(c)}" for c in cols)
        db.execute(f"CREATE OR REPLACE TEMP TABLE _ol AS SELECT {key} AS _k, {sel} FROM {quote(t)} GROUP BY 1")
        try:
            for v in (f"{prefix}orders_all", f"{prefix}orders"):
                db.execute(
                    f"CREATE OR REPLACE TABLE {v} AS SELECT o.*, "
                    + ", ".join(f"_ol.{quote(c)}" for c in cols)
                    + f" FROM {v} o LEFT JOIN _ol ON _ol._k = o.order_id"
                )
        finally:
            db.execute("DROP TABLE IF EXISTS _ol")
        return t, cols
    return None


def add_catalog(db, max_values=60, prefix="v_"):
    """Enrich {prefix}sales_all / {prefix}sales with non-redundant catalog attributes matched by product_name."""
    from .ingest import quote

    n_items = db.execute(
        f"SELECT count(*) FROM {prefix}sales WHERE line_kind = 'item' AND product_name IS NOT NULL"
    ).fetchone()[0]
    if not n_items:
        return None
    have = {r[0].lower() for r in db.execute(f"DESCRIBE {prefix}sales_all").fetchall()}
    best = None
    for (t,) in db.execute("SELECT table_name FROM information_schema.tables").fetchall():
        if t.startswith(("v_", "_", "cmp_")) or t.endswith("__excluded") or t == "calendar":
            continue
        cols = [(r[0], r[1]) for r in db.execute(f"DESCRIBE {quote(t)}").fetchall() if not r[0].startswith("_")]
        rows = db.execute(f"SELECT count(*) FROM {quote(t)}").fetchone()[0]
        if not rows or rows > 5000:
            continue
        for c, typ in cols:
            if typ != "VARCHAR":
                continue
            d = db.execute(f"SELECT count(DISTINCT {quote(c)}) FROM {quote(t)}").fetchone()[0]
            if d < 0.9 * rows:
                continue
            hit = db.execute(
                f"SELECT count(*) FROM {prefix}sales WHERE line_kind = 'item' "
                f"AND product_name IN (SELECT {quote(c)} FROM {quote(t)})"
            ).fetchone()[0]
            if hit >= 0.95 * n_items and (not best or hit > best[2]):
                best = (t, c, hit, cols)
    if not best:
        return None
    t, name, _, cols = best
    keep = []
    for c, typ in cols:
        if c == name or typ != "VARCHAR" or c.lower() in have:
            continue
        d, ln, nrow, code = db.execute(
            f"""SELECT count(DISTINCT {quote(c)}), avg(length({quote(c)})), count(*),
                avg(CAST(regexp_matches(trim({quote(c)}), '^[0-9#]') AS INT)) FROM {quote(t)}"""
        ).fetchone()
        if not (2 <= d <= min(max_values, 0.5 * nrow)) or (ln or 0) > 25 or (code or 0) > 0.5:
            continue
        same = db.execute(
            f"""SELECT avg(CAST(lower(trim(x.{quote(c)})) IN (lower(trim(s.product_group)), lower(trim(s.unit))) AS INT))
                FROM {prefix}sales s JOIN {quote(t)} x ON x.{quote(name)} = s.product_name WHERE s.line_kind = 'item'"""
        ).fetchone()[0] or 0
        if same < 0.95:
            keep.append(c)
    if not keep:
        return None
    sel = ", ".join(f"any_value({quote(c)}) AS {quote(c)}" for c in keep)
    db.execute(f"CREATE OR REPLACE TEMP TABLE _cat AS SELECT {quote(name)} AS _n, {sel} FROM {quote(t)} GROUP BY 1")
    try:
        for v in (f"{prefix}sales_all", f"{prefix}sales"):
            db.execute(
                f"CREATE OR REPLACE TABLE {v} AS SELECT s.*, "
                + ", ".join(f"_cat.{quote(c)}" for c in keep)
                + f" FROM {v} s LEFT JOIN _cat ON _cat._n = s.product_name"
            )
    finally:
        db.execute("DROP TABLE IF EXISTS _cat")
    return t, keep


def describe(db, sql, n, k, order_cols=None, catalog_cols=None):
    nv, no = db.execute("SELECT (SELECT count(*) FROM v_sales), (SELECT count(*) FROM v_orders)").fetchone()
    cols = (
        "order_ts", "product_code", "product_group", "product_name", "qty", "unit",
        "customer_key", "customer_name", "staff", "channel", "payment",
    ) + (("cost",) if has_cost(sql) else ())
    filled = db.execute("SELECT " + ", ".join(f"count({c})" for c in cols) + " FROM v_sales_all").fetchone()
    empty = [c for c, x in zip(cols, filled) if not x]
    return (f'"v_sales" ({nv} rows) = item/service lines of VALID orders only (not cancelled, no returned line): revenue = SUM(amount), no status filter needed.\n'
            f'"v_orders" ({no} rows) = VALID orders only, one row per order: order_id, order_date, order_ts, customer_key, customer_name, staff, channel, payment, revenue, n_lines.\n'
            '"v_sales_all" / "v_orders_all" = every line / order with is_cancelled, is_returned, is_valid, line_kind (item|service|adjust) (when querying v_sales_all for adjust lines like shipping fee, voucher or points of valid orders, ALWAYS filter WHERE is_valid).\n'
            "v_sales columns (ONLY these — never select raw-only columns like cost, notes, vehicle or payment detail from v_sales unless added below; query the raw table for those): order_id, order_date, order_ts, product_code, product_group, product_name, qty, unit, amount, customer_key, customer_name, staff, channel, payment, line_kind. qty is already in base units: for best sellers and quantities sold, use SUM(qty) and do not convert again. "
            "A line_kind 'service' line (a fee such as phí phục vụ) counts in revenue but is no item: rank, count or list items WHERE line_kind = 'item'.\n"
            + ("v_sales.cost = cost of goods of the line (recorded quantity x cost per sale unit on the sale line): gross profit (lãi gộp) = SUM(amount) - SUM(cost) on v_sales.\n" if has_cost(sql) else "")
            + (
                f'v_sales also carries the catalog columns of "{catalog_cols[0]}" for the line\'s item (joined by product name): '
                + ", ".join(f'"{c}"' for c in catalog_cols[1])
                + ". Filter, group or share by these columns directly; an item with the column empty has no such value.\n"
                if catalog_cols else ""
            )
            + (
                f'v_orders also carries the ORDER-LEVEL amounts of "{order_cols[0]}", once per order: '
                + ", ".join(f'"{c}"' for c in order_cols[1])
                + ": sum or average them over v_orders rows, never over lines.\n"
                if order_cols else ""
            )
            + "Customers (rulebook): one customer = one customer_key (the customer code, else the name ignoring case/accents/spaces/punctuation); customer_name = its usual spelling; "
            "both NULL for walk-ins, who are no customer. Count customers with COUNT(DISTINCT customer_key), rank them GROUP BY customer_key and answer with customer_name."
            + (f" Always NULL here, so this shop does not record them: {', '.join(empty)}; a question that needs one of them is unanswerable (rulebook §7), not 0." if empty else "")
            + f"\nBuilt from the raw tables by this mapping ({n}/{k} independent drafts agree):\n{sql}")
