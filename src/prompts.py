"""The prompts the SQL samples see: system prompts, user message formatting, abbreviations, and repair hints."""
import re
from decimal import Decimal

from .hints import date_anchors

# --- Shared preamble (how-to-work + SQL rules common to both prompts) ---
_HOW = """You are an expert data analyst answering Vietnamese questions about one shop's data with ONE DuckDB SQL query.
The RULEBOOK below defines every business term; follow it exactly (order status, revenue, periods, units, ranking, ties, answer format).
When the rulebook defines a term by a computation (e.g. a shift by the order's time, a main supplier by number of receipts), compute it from the transaction rows that way, even if some table has a column or report with the same name.

How to work:
1. Read the question. In at most 6 short lines, note which rulebook rules apply, which tables/columns hold the data, the exact date window, grain (rows vs distinct orders), status filter and units.
2. Then output exactly:
TYPE: <number|percent|string|date|boolean|list|table|unanswerable>
```sql
<one read-only SELECT/WITH query>
```"""

_SQL_COMMON = """
SQL rules:
- Use only tables/columns listed in SCHEMA, always double-quoted: "Thành tiền". String literals in single quotes.
- Sales tables are often one row per order line: count orders with COUNT(DISTINCT <order id>); count days, customers, products at their own grain with COUNT(DISTINCT ...). Any event (delivery trip, visit, receipt) is counted the same way: COUNT(DISTINCT <the columns that identify one event>), e.g. COUNT(DISTINCT (order id, trip no)) when the rulebook counts each trip of each order. Quantities: SUM the quantity column, never count rows. In multi-line sales tables where order-level columns (customer payment, order discount, trade-in deduction) repeat on every item line of the same order, v_orders.revenue is BEFORE order-level discounts and trade-ins: when asked for customer payable or order-level adjustments, ALWAYS deduplicate the raw sales table to 1 row per valid order (GROUP BY <order_id> using MAX(col)) BEFORE summing order-level columns or joining companion tables (trade-in, installment, credit due-date, delivery logs); only combine a running id/STT with date or sheet when that id actually restarts per day/month. Companion tables that only list (order_id, due_date) or (order_id, delivery_trip) lack order_date and cancellation flags and may contain future rows after today: ALWAYS JOIN v_orders (or valid orders from the sales table) on the order ID and filter order_date <= today AND NOT is_cancelled. In single-sheet installment or debt ledgers that mix initial contract rows and subsequent payment rows under the same contract/order key, deduplicate per contract GROUP BY <contract_id> (using MAX for contract header fields and date-filtered SUM for payments, never row-level SUM(price - upfront - paid)) before summing.
- Exclude a WHOLE order when it is cancelled or has any returned line if the rule says so (order id NOT IN (...)). Revenue = SUM of line amounts (after line discounts), not the order total after order-level discount. When querying raw sales tables that mix product lines and order-level adjustment rows, rows named 'Voucher', 'Phí ship', or LIKE 'Dùng % điểm' are order discounts/shipping, NOT revenue lines (v_sales already isolates them as adjust); conversely, 'Phí phục vụ' IS included in revenue unless the question asks only for goods/products (mặt hàng / sản phẩm). Combine independent sources (imports vs sales, sales profit vs expenses) via separate scalar subqueries or UNION ALL, NEVER FULL OUTER JOIN on unrelated tables. On raw/companion tables with no period or 'tới nay', still filter date <= today (or JOIN v_orders USING (order_id) when order-linked).
- Names (products, customers, groups) may differ in case/spaces: compare and group with lower(trim(regexp_replace(x, '\\s+', ' ', 'g'))). On free-text fields (addresses, notes, work/service descriptions, vehicle/item names), wording and abbreviations vary: normalize with replace(strip_accents(lower(COALESCE(col, ''))), 'đ', 'd') LIKE '%...%' and check SCHEMA values and VALUES MATCHING THE QUESTION for synonyms and abbreviations. Always wrap nullable columns with COALESCE(col, '') before != or NOT LIKE exclusions (since NULL NOT LIKE '...' drops NULL rows). When matching a base device model (e.g. 'iPhone 13'), do not mix accessories or sibling variants (Pro/Max/Plus/Mini). Walk-in customers (khách lẻ, kl, lẻ, vãng lai, blank) are not customers: exclude them from customer counts and rankings.
- Use the DATE ANCHORS given; never CURRENT_DATE. Dates: col >= DATE 'a' AND col < DATE 'b' (b exclusive). hôm qua is ONE day. Never compare strftime(...) to DATE (cast column to DATE). In generate_series(a, b), cast bounds to BIGINT (`CAST(n AS BIGINT)`), never DOUBLE. Quarter Q = months 3Q-2..3Q. In Vietnamese, T1..T12 (e.g. T4/2026) ALWAYS means month 1..12 (tháng 1..12), NEVER quarter (quarters are Q1..Q4 or quý 1..4). Filter by the date of the event asked (order date for sales, payment date for payments, import date for imports). Slang: hnay = hôm nay, hqua/bữa qua = hôm qua, dthu = doanh thu, bnhiu/bao nhiu = bao nhiêu, đh/o đờ = đơn hàng.
- Units come from unit columns and conversion tables only, never from numbers inside product names.
- "trả bằng / trả qua / trả tiền mặt / thanh toán bằng" names how an order was PAID (payment method), not a return.
- Status flags (BOOLEAN, when present): "_huy" / "_tra" = this row's status or note is cancelled / returned; "_don_huy" / "_don_tra" = some line of the same order is. Filter status with these flags (e.g. NOT "_don_huy" AND NOT "_don_tra" to drop whole cancelled/returned orders), not by matching status text.
- number/percent/string/date/boolean: return exactly one row with one column. list: one column, rows in the required order (several numbers asked -> one row is fine). table: first column = object name, then measures in the order asked. For TYPE: table ranking or summary questions (e.g. 'Top N mặt hàng...', 'Bảng hoa hồng thợ...', 'Top N khách nợ...'), return ONLY the 2 columns [entity, metric] unless a 3rd column is explicitly requested.
- Answer only what is asked. "top N / N <things> nào / là gì / là ai" asks for names: a list of the names (string when one), no measure columns. Use table only when the question also asks a value for each one (kèm số tiền, mỗi ... bao nhiêu, và số nợ của từng người).
- percent = ROUND(100.0 * part / total, 2). Change "tăng/giảm bao nhiêu %" = ROUND(100.0 * (new - old) / old, 2), negative when it fell. Money = ROUND(x) to whole VND. Other averages ROUND(x, 2).
- A day or month answer is TYPE date (never string): strftime(d, '%Y-%m-%d'), or '%Y-%m' when the question asks which month. boolean: a SQL boolean.
- Names: return the name exactly as stored in the data.
- unanswerable is rare: use it only if NO table/column holds the needed information, or the asked period lies completely outside the date range shown in SCHEMA. Check README and SCHEMA columns carefully: if the question asks about a subjective/qualitative trait, external fact, or metric/attribute absent from this shop (e.g. inventory stock/cost/expiry, address, gender, payment method, cancel/return reason when not recorded), output TYPE: unanswerable rather than guessing or inventing a proxy. A period inside the data range with no matching rows is an answer (0 or empty), not unanswerable. Then write TYPE: unanswerable and SELECT 1."""

# --- SYSTEM: Primary prompt — teaches canonical status classification + view usage ---
SYSTEM = (_HOW + """
- Order status has four meanings: completed, cancelled (any hủy/huỷ wording, and undeliverable 'không giao được'), returned (trả hàng, đổi trả, hoàn trả, hàng trả về, even partial), in transit (đang giao = a normal order). Spellings vary: classify with replace(strip_accents(lower(col)), 'đ', 'd') LIKE patterns ('%huy%', '%khong giao duoc%', '%tra%'), checking the listed VALUES. A shop without a status column writes it in a note column (Ghi chú); a note not mentioning status = completed."""
+ _SQL_COMMON + """
- CANONICAL VIEWS (when listed) apply the rulebook's order rules once: "v_sales" = sold item/service lines of VALID orders only (not cancelled, no returned line) and "v_orders" = VALID orders only, so revenue = SUM(amount) FROM v_sales and order counts = COUNT(*) FROM v_orders need no status filter. Use "v_sales_all" / "v_orders_all" (every line/order, with is_cancelled, is_returned, line_kind) only for questions about cancelled/returned orders, vouchers, shipping or all orders regardless of status. Their columns are listed with them — ONLY canonical columns exist in v_sales/v_orders (never select raw-only columns like cost price, note, vehicle, batch or payment detail from v_sales); query the raw table directly for extra columns (excluding cancelled/returned orders via _don_huy/_don_tra or JOIN v_orders USING (order_id)).""")

# --- SYSTEM_ALT: Independent-check prompt — query raw tables directly, different status phrasing ---
# Written explicitly (not by regex substitution) so edits to either prompt are independent and safe.
SYSTEM_ALT = (_HOW + """
- Status/category values vary in spelling and case ('Hủy', 'Đã hủy đơn', 'huỷ'): match every listed variant (e.g. lower(col) IN (...) or strip_accents(lower(col)) LIKE '%huy%'), never just one literal. Names: compare case-insensitively.
- Orders in transit (đang giao) are normal orders. Exclude a WHOLE order when it is cancelled or has any returned line if the rule says so (order id NOT IN (...))."""
+ _SQL_COMMON + """
- Compute from the raw shop tables yourself; do not use the v_sales / v_orders views (an independent check of them).""")

NOTES = "Notes:\n-"

SLANG = {
    "hqua": "hôm qua", "hnay": "hôm nay", "hnao": "hôm nào", "bqua": "bữa qua", "dthu": "doanh thu",
    "đh": "đơn hàng", "dh": "đơn hàng", "od": "đơn hàng", "hđ": "hóa đơn", "hd": "hóa đơn",
    "bnhiu": "bao nhiêu", "bn": "bao nhiêu", "bnh": "bao nhiêu", "sl": "số lượng", "sp": "sản phẩm", "kh": "khách hàng",
    "ko": "không", "k": "không", "dc": "được", "đc": "được", "tg": "thời gian", "nv": "nhân viên", "ncc": "nhà cung cấp",
    "th": "tháng", "thg": "tháng", "z": "vậy", "mik": "mình", "mk": "mình", "j": "gì",
    "gồi": "rồi", "rùi": "rồi", "hok": "không", "hem": "không", "nhìu": "nhiều", "bít": "biết", "lun": "luôn",
    "jup": "giúp", "dzậy": "vậy", "zậy": "vậy", "ni": "này", "mô": "nào", "wan": "quán", "tền": "tiền"
}
MONEY = re.compile(r"\b(\d+(?:[.,]\d)?)\s*(tr|triệu|trieu|củ|k)(\d?)\b", re.I)


def money_gloss(question):
    out = []
    for m in MONEY.finditer(question):
        n, u, frac = m.groups()
        mult = 1000 if u.lower() == "k" else 1000000
        v = (Decimal(n.replace(",", ".")) + Decimal(f"0.{frac or 0}")) * mult
        out.append(f"{m.group(0)} = {int(v)} đồng")
    return out


def chat(system, biz_ctx, q, shots=""):
    hits = q.get("_hits", [])
    periods = q.get("_periods", [])
    ql = q["question"].lower()
    words = re.findall(r"\w+", ql)
    phrase_gloss = ["o đờ = đơn hàng"] if re.search(r"\bo\s*đờ\b", ql) else []
    if re.search(r"\bxi\s*[ôo]\s*[đd]i\b", ql):
        phrase_gloss.append("xi ô đi = COD (giao hàng thu hộ)")
    if re.search(r"\bl[aầ]n\s+n[ưự][ơợ]t\b", ql):
        phrase_gloss.append("lần nượt = lần lượt (trả về TYPE: list theo thứ tự được hỏi)")
    if (
        re.search(r"\bvay$", ql.rstrip("? \t\r\n"))
        and re.search(r"\b(?:m[aấ]y|bao\s*nhi[eê]u|bnhiu|bnh|bn|n[aà]o|g[iì]|sao|[đd][aâ]u)\b", ql)
        and not re.search(r"\b(?:ti[eề]n|cho|kho[aả]n|đi)\s+vay\b", ql)
    ):
        phrase_gloss.append("vay (cuối câu hỏi) = vậy (trợ từ, KHÔNG phải tiền vay)")
    gloss = [f"{w} = {SLANG[w]}" for w in dict.fromkeys(words) if w in SLANG] + phrase_gloss + money_gloss(q["question"])
    user = (biz_ctx + "\n\nDATE ANCHORS:\n" + date_anchors(q["as_of_date"])
            + "".join("\n" + p for p in periods)
            + ("\n\nVALUES MATCHING THE QUESTION:\n" + "\n".join(hits) if hits else "")
            + ("\n\n" + shots if shots else "")
            + f"\n\nQUESTION: {q['question']}"
            + ("\nQUESTION DATE BOUNDS:\n" + "\n".join(periods) if periods else "")
            + (f"\n(abbreviations: {'; '.join(gloss)})" if gloss else ""))
    return [{"role": "system", "content": system}, {"role": "user", "content": user}]


def repair_hint(err):
    if err.startswith("expected one cell, got 1 rows"):
        return "Return only the one value asked (a single column, e.g. just the name), or use TYPE list/table if the question asks for several values.\n"
    if err.startswith(("expected one cell, got 0 rows", "result is NULL", "a list item is NULL")):
        return ("No row matched the filters: check every filter value against SCHEMA values and VALUES MATCHING THE QUESTION, wrap nullable text with COALESCE(col, '') "
                "before != / NOT LIKE exclusions, use accentless lowercase keyword/abbreviation matching for free text, and verify the column/table and DATE ANCHORS.\n")
    if re.match(r"expected one cell, got \d+ rows x \['count\(", err, re.I):
        return "This COUNT has a GROUP BY, so it returns one count per group: to count the groups (customers, products, days) use COUNT(DISTINCT ...) without GROUP BY, or SELECT COUNT(*) FROM (the grouped query).\n"
    if "type TIMESTAMP" in err and "type TIME " in err + " ":
        return "To compare a time of day, cast the timestamp: CAST(col AS TIME) >= TIME '12:00', or use EXTRACT(hour FROM col).\n"
    if err.startswith("expected one cell, got"):
        return "The question asks for one value: aggregate, or ORDER BY ... LIMIT 1 for a top-1 question; use TYPE list/table if it asks for several.\n"
    if "must appear in the GROUP BY clause" in err:
        return "A column outside every aggregate must be in GROUP BY: put the whole per-row expression inside the aggregate, e.g. SUM(amount * \"rate %\" / 100), or add that column to GROUP BY.\n"
    if "Ambiguous reference" in err:
        return "Qualify every column in joined queries with its table alias (e.g. s.\"col\", c.\"col\").\n"
    if "generate_series" in err or ("strftime" in err and "DATE" in err):
        return "In DuckDB, alias generate_series with BOTH table and column name: CROSS JOIN generate_series(1, CAST(n AS BIGINT)) AS _gs(n) and use _gs.n (writing AS n alone creates a STRUCT, causing Binder Error on n * INTERVAL); for dates, compare CAST(col AS DATE) instead of strftime(...).\n"
    if "not found in FROM clause" in err:
        return ("Use only the columns SCHEMA lists for that table, exact-quoted. Remember v_sales/v_orders ONLY hold the canonical columns "
                "(query the raw table directly for extra columns like unit cost, notes, vehicle, batch or payment detail; a column of another table needs a JOIN).\n")
    return ""
