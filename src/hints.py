"""Hints computed from the question text alone: date windows, question-shape hints, lot tables, out-of-range periods."""
import re
from datetime import date, timedelta

from .utils import ckey, norm, quote


def date_anchors(as_of):
    d = date.fromisoformat(as_of)
    mon = d - timedelta(days=d.weekday())
    m1 = d.replace(day=1)
    pm_end = m1 - timedelta(days=1)
    pm1 = pm_end.replace(day=1)
    pm_same = pm1.replace(day=min(d.day, pm_end.day))
    nxt = lambda x: x + timedelta(days=1)
    return "\n".join([
        f"today (hôm nay, bữa nay, hnay) = {d} ({['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][d.weekday()]}) = [{d}, {nxt(d)})",
        f"the data may go on after today; those later rows have not happened yet (rulebook), so a question naming no period covers the data up to and including today ({d}); a named period keeps its own window; cancel/return status is the order's recorded status",
        f"yesterday (hôm qua, bữa qua, hqua) = {d - timedelta(days=1)} = [{d - timedelta(days=1)}, {d})",
        f"this week (tuần này) = [{mon}, {nxt(d)}); last week (tuần trước, tuần rồi) = [{mon - timedelta(days=7)}, {mon})",
        f"this month (tháng này) = [{m1}, {nxt(d)}); last month same days = [{pm1}, {nxt(pm_same)}); whole last month = [{pm1}, {m1}) — compare 'tháng này' vs 'tháng trước' using last month same days [{pm1}, {nxt(pm_same)}) unless 'cả tháng trước / nguyên tháng trước' is asked",
        f"year to date (từ đầu năm) = [{d.replace(month=1, day=1)}, {nxt(d)})",
        *(f"quarters of {y}: " + "; ".join(f"Q{i} (quý {i}) = [{y}-{3*i-2:02d}-01, {y + (i == 4)}-{(3*i+1) % 12 or 12:02d}-01)" for i in range(1, 5))
          for y in (d.year - 1, d.year)),
        f"last 7 days = [{d - timedelta(days=6)}, {nxt(d)}); last 30 days = [{d - timedelta(days=29)}, {nxt(d)}); last N days = [today - (N-1) days, {nxt(d)})",
    ])


def _expand_month_lists(question):
    """Propagate a shared trailing year across month lists, e.g. 'th7, th8, th9/2025'."""
    pat = re.compile(
        r"(?i)\b(th[aá]ng|thg|th|t)\s*(\d{1,2}(?:\s*(?:,|và|&)\s*(?:(?:th[aá]ng|thg|th|t)\s*)?\d{1,2})+)\s*(?:[/-]|năm\s*)(20\d\d|\d\d)\b"
    )

    def repl(m):
        prefix, body, yr = m.groups()
        nums = [int(x) for x in re.findall(r"(?:(?:th[aá]ng|thg|th|t)\s*)?(\d{1,2})", body)]
        if not nums or not all(1 <= n <= 12 for n in nums):
            return m.group(0)
        tag = "T" if prefix.lower() == "t" else "tháng "
        return ", ".join(f"{tag}{n}/{yr}" for n in nums)

    return pat.sub(repl, question)


def period_hints(question, as_of, db=None):
    q_exp = _expand_month_lists(question)
    d, t, out = date.fromisoformat(as_of), norm(q_exp), []
    first = lambda y, m: date(y + (m - 1) // 12, (m - 1) % 12 + 1, 1)
    explicit_months, explicit_years = [], []

    def year_of(m_start):
        return d.year if first(d.year, m_start) <= d else d.year - 1

    # Month ranges, e.g. "T3/2026 tới T5/2026", "từ 02/2025 đến 04/2025", "từ th12/2025 đến th2/2026"
    for m1, y1, m2, y2 in re.findall(
        r"(?:^|_)(?:tu_)?(?:(?:thang|thg|th|t)_?)?(\d{1,2})_?(20\d{2})_(?:den|toi|qua)_(?:(?:thang|thg|th|t)_?)?(\d{1,2})_?(20\d{2})(?=_|$)",
        t,
    ):
        m1, y1, m2, y2 = int(m1), int(y1), int(m2), int(y2)
        if 1 <= m1 <= 12 and 1 <= m2 <= 12 and (y1, m1) <= (y2, m2):
            out.append(f"từ tháng {m1}/{y1} đến tháng {m2}/{y2} = [{first(y1, m1)}, {first(y2, m2 + 1)})")

    for m, y, m2, y2 in re.findall(r"(?:^|_)(?:(?:thang_|thg_?|th_?)(\d{1,2})(?:_nam|_)?_?(\d{4}|\d{2})?|t(\d{1,2})_(\d{4}|\d{2}))(?=_|$)", t):
        is_t_short = bool(m2)
        m, y = int(m or m2), y or y2
        if 1 <= m <= 12:
            y = (int(y) + (2000 if len(y) == 2 else 0)) if y else year_of(m)
            explicit_months.append((y, m))
            if is_t_short:
                out.append(f"T{m}/{y} (tháng {m}/{y}, KHÔNG phải quý) = [{first(y, m)}, {first(y, m + 1)})")
            else:
                out.append(f"tháng {m}/{y} = [{first(y, m)}, {first(y, m + 1)})")

    for mt in re.finditer(r"(?<![\d/.-])(\d{1,2}) ?[/-] ?(20\d\d|\d\d)(?![\d/.-])", q_exp):
        if re.search(r"(?i)(?:^|\W)(?:qu[yý]|q|th[aá]ng|thg|th|t)\s*$", q_exp[:mt.start()]):
            continue
        m, y = mt.groups()
        m, yy = int(m), int(y)
        if 1 <= m <= 12 and (len(y) == 4 or d.year - 2005 <= yy <= d.year - 1999):
            y = yy + (2000 if len(y) == 2 else 0)
            explicit_months.append((y, m))
            out.append(f"tháng {m}/{y} = [{first(y, m)}, {first(y, m + 1)})")

    for qn, y in re.findall(r"(?:^|_)quy_([1-4])(?:_nam|_)?_?(\d{4})?(?=_|$)", t):
        qn = int(qn)
        y = int(y) if y else year_of(3 * qn - 2)
        out.append(f"quý {qn}/{y} = [{first(y, 3 * qn - 2)}, {first(y, 3 * qn + 1)})")

    for y in re.findall(r"(?:^|_)nam_(\d{4})(?=_|$)", re.sub(r"(?:thang|quy)_\d{1,2}_nam_\d{4}", "", t)):
        explicit_years.append(int(y))
        out.append(f"năm {y} = [{y}-01-01, {int(y) + 1}-01-01)")

    if re.search(r"(?:^|_)tet(?=_|$)", t) and db is not None:
        ys = [int(y) for y in re.findall(r"tet(?:_nam)?_(\d{4})", t)] or [d.year]
        for y in ys:
            try:
                a, b = db.execute("SELECT min(date) FILTER (WHERE lunar_year = ? - 1 AND lunar_month = 12 AND lunar_day = 23 AND NOT lunar_leap), "
                                  "min(date) FILTER (WHERE lunar_year = ? AND lunar_month = 1 AND lunar_day = 10 AND NOT lunar_leap) FROM calendar", [y, y]).fetchone()
            except Exception:
                break
            if a and b:
                n = (b - a).days + 1
                out.append(f"Tết {y} = [{a}, {b + timedelta(days=1)}) ({n} days); trước Tết (same {n} days before) = [{a - timedelta(days=n)}, {a})")

    for n in re.findall(r"(?:^|_)(\d{1,3})_ngay_(?:gan_nhat|gan_day|qua|vua_qua|truoc(?!_(?:do|tet|khi|ngay|hom|dot|lan))|cuoi)", t):
        if len(re.findall(rf"(?:^|_){n}_ngay(?=_|$)", t)) > 1:
            continue
        n = int(n)
        out.append(f"{n} ngày gần nhất (incl. today) = [{d - timedelta(days=n - 1)}, {d + timedelta(days=1)})")

    # Strip explicit from..to ranges before detecting standalone cumulative cut-off dates.
    t_for_cum = re.sub(
        r"(?:^|_)tu_(?:ngay_)?\d{1,2}_\d{1,2}_\d{4}_(?:den|toi)_(?:het_)?(?:ngay_)?\d{1,2}_\d{1,2}_\d{4}(?=_|$)",
        "",
        t,
    )
    cum_days: set[date] = set()
    for dd, mm, yy in re.findall(
        r"(?:^|_)(?:tinh_)?(?:den|toi|het|tai)_(?:het_|cuoi_)?(?:ngay_)?(\d{1,2})_(\d{1,2})_(\d{4})(?=_|$)",
        t_for_cum,
    ):
        try:
            x = date(int(yy), int(mm), int(dd))
            cum_days.add(x)
            out.append(
                f"tính đến hết ngày {x} (cumulative up to {x}) = col < DATE '{x + timedelta(days=1)}' "
                f"(<= {x}, NOT single-day [{x}, {x + timedelta(days=1)}))"
            )
        except ValueError:
            pass

    days = []
    for dd, mm, yy in re.findall(r"(?:^|_)(\d{1,2})_(\d{1,2})_(\d{4})(?=_|$)", t):
        try:
            x = date(int(yy), int(mm), int(dd))
            if x not in cum_days:
                out.append(f"ngày {x} = [{x}, {x + timedelta(days=1)})")
            days.append(x)
        except ValueError:
            pass

    k = re.search(r"(?:^|_)(\d{1,3})_ngay_ke_tu(?=_|$)", t)
    if k and len(set(days)) == 1:
        n, x = int(k.group(1)), days[0]
        out.append(f"{n} ngày kể từ {x} (incl. {x}) = [{x}, {x + timedelta(days=n)})")
        if re.search(r"(?:^|_)truoc(?=_|$)", t[k.end():]):
            out.append(f"{n} ngày ngay trước {x} = [{x - timedelta(days=n)}, {x})")

    for d1, m1, y1, d2, m2, y2 in re.findall(r"(?:^|_)tu_(?:ngay_)?(\d{1,2})_(\d{1,2})_(\d{4})_(?:den|toi)_het_(?:ngay_)?(\d{1,2})_(\d{1,2})_(\d{4})(?=_|$)", t):
        try:
            a, b = date(int(y1), int(m1), int(d1)), date(int(y2), int(m2), int(d2))
            if a <= b:
                out.append(f"từ {a} đến hết {b} (inclusive) = [{a}, {b + timedelta(days=1)})")
        except ValueError:
            pass

    nxt = d + timedelta(days=1)
    yest = d - timedelta(days=1)
    mon = d - timedelta(days=d.weekday())
    m1 = d.replace(day=1)
    pm_end = m1 - timedelta(days=1)
    pm1 = pm_end.replace(day=1)
    pm_same = pm1.replace(day=min(d.day, pm_end.day))
    t_no_cum = re.sub(r"(?:^|_)(?:tinh_)?(?:den|toi|het)_(?:het_)?(?:hom_nay|bua_nay|hnay|hom_ni|bua_ni|gio|nay)(?=_|$)", "", t)
    has_today = bool(re.search(r"(?:^|_)(?:hom_nay|bua_nay|hnay|hom_ni|bua_ni)(?=_|$)", t_no_cum))
    if has_today:
        out.append(f"hôm nay / bữa nay ({d}) = [{d}, {nxt})")
    if re.search(r"(?:^|_)(?:hom_qua|bua_qua|hqua|bqua)(?=_|$)", t):
        out.append(f"hôm qua / bữa qua ({yest}) = [{yest}, {d})")
    if re.search(r"(?:^|_)tuan_nay(?=_|$)", t):
        out.append(f"tuần này = [{mon}, {nxt})")
    if re.search(r"(?:^|_)tuan_(?:truoc|roi)(?=_|$)", t):
        out.append(f"tuần trước = [{mon - timedelta(days=7)}, {mon})")
    has_this_month = bool(re.search(r"(?:^|_)(?:thang_nay|dau_thang_(?:toi|den)_(?:nay|hom_nay|bua_nay|hnay|bua_ni|gio))(?=_|$)", t))
    if has_this_month:
        out.append(f"tháng này = [{m1}, {nxt})")
    has_whole_prev = bool(re.search(r"(?:^|_)(?:ca|nguyen)_thang_(?:truoc|roi|vua_roi|vua_qua)(?=_|$)", t))
    has_prev_month_cue = bool(re.search(r"(?:^|_)thang_(?:truoc|roi|vua_roi|vua_qua)(?=_|$)", t))
    if explicit_months and not has_this_month and not has_today and has_prev_month_cue:
        ey, em = explicit_months[0]
        ref_m1 = first(ey, em)
        ref_prev_end = ref_m1 - timedelta(days=1)
        ref_prev_m1 = ref_prev_end.replace(day=1)
        out.append(f"tháng trước (liền trước tháng {em}/{ey}) = [{ref_prev_m1}, {ref_m1})")
    elif re.search(r"(?:^|_)cung_ky_thang_truoc(?=_|$)", t) or (
        (has_this_month or re.search(r"(?:^|_)so_voi_thang_truoc(?=_|$)", t)) and "thang_truoc" in t and not has_whole_prev
    ):
        out.append(f"cùng kỳ tháng trước (same days 1..{pm_same.day}) = [{pm1}, {pm_same + timedelta(days=1)})")
    elif has_whole_prev or (has_prev_month_cue and not has_this_month and "cung_ky" not in t):
        out.append(f"tháng trước = [{pm1}, {m1})")
    if re.search(r"(?:^|_)nam_(?:truoc|ngoai)(?=_|$)", t):
        if explicit_years and not re.search(r"(?:^|_)nam_nay(?=_|$)", t):
            ey = explicit_years[0]
            out.append(f"năm trước (liền trước năm {ey}) = [{ey - 1}-01-01, {ey}-01-01)")
        elif not re.search(r"(?:^|_)nam_nay(?=_|$)", t) and explicit_months and any(ey != d.year for ey, _ in explicit_months):
            ey = explicit_months[0][0]
            out.append(f"năm trước (liền trước năm {ey}) = [{ey - 1}-01-01, {ey}-01-01)")
        else:
            out.append(f"năm trước / năm ngoái ({d.year - 1}) = [{d.year - 1}-01-01, {d.year}-01-01)")

    return list(dict.fromkeys(out))


COUNT_DAYS = re.compile(r"(?:^|_)(?:may|bao_nhieu|bn|bnhiu|bao_nheiu|so)_(?:ngay|bua|hom)(?:_|$)")
THRESHOLD = re.compile(r"tro_l|tro_xuong|(?:^|_)(?:tren|duoi|it_nhat|vuot|qua)_\d|≥|>=")
PRICE_UP = re.compile(r"(?:^|_)(?:len_gia|tang_gia|doi_gia|len_\d)")
N_DAYS = re.compile(r"(?:^|_)\d{1,3}_ngay")
DAY_MONTH = re.compile(r"(?:^|_)\d{1,2}_\d{1,2}(?:_\d{4})?(?=_|$)")
GROSS_PROFIT = re.compile(r"(?:^|_)(?:lai_gop|loi_gop|loi_nhuan_gop)(?:_|$)")
NET_PROFIT = re.compile(r"(?:^|_)(?:lai_rong|loi_rong|loi_that|lai_that|tru_chi_phi|loi_nhuan_rong)(?:_|$)")
PERCENT_CUE = re.compile(r"%|(?:^|_)(?:phan_tr\w*|ti_le|ty_le|ti_trong|ty_trong|ty_suat|ti_suat|chiem|bien_loi|chiet_khau|lai_suat|giam_gia|tang_truong)(?:_|$)")
TRIPS = re.compile(r"(?:^|_)(?:dot|luot|chuyen)_(?:\w+_)?(?:giao|hang)(?:_|$)|giao_(?:\w+_){0,3}(?:may|bao_nhieu|bn|bnhiu|bao_nhiu)_(?:dot|luot|chuyen)(?:_|$)")
LOT = re.compile(r"het_han(?:_|$)|han_dung(?!_(?:hom|bua|ngay|ky))|han_su_dung|(?:^|_)hsd(?:_|$)|(?:^|_)lo_(?:hang|ton|thuoc|gan|sap|con|nao|co)(?:_|$)")
ORDER_PAY = re.compile(r"(?:^|_)(?:khach_phai_tra|khach_tra(?!_(?:hang|lai|ve|sp|do|thuoc))|tien_bot|duoc_bot|thu_(?:mua_|lai_)?may_cu|tro_gia)(?:_|$)")
ADJUST_FEE_CUE = re.compile(r"(?:^|_)(?:phi_ship|tien_ship|phi_giao_hang|phi_van_chuyen|voucher|dung_diem|doi_diem|giam_nho_dung_diem)(?:_|$)")
PHONE_LINE = re.compile(r"(?:^|_)dong_(?:may|dien_thoai|dt)(?:_|$)")
WORKER_JOIN = re.compile(r"(?:^|_)(?:hoa_hong|hue_hong|tho)(?:_|$)")
DUE_DATE_LOG = re.compile(r"(?:^|_)(?:ngay_phai_tra|han_no|han_tra|ban_chiu|qua_han_tra)(?:_|$)")
EXCLUSION_CUE = re.compile(r"(?:^|_)(?:khong_tinh|ngoai_tru|loai_tru|khong_bao_gom|tru_cac|tru_nhung)(?:_|$)|(?:^|_)tru_.*_(?:ra|nhe)(?:_|$)")
INSTALLMENT_CUE = re.compile(r"(?:^|_)(?:tra_gop|ky_gop|han_gop|qua_han_gop|so_ky|gop_thang|gop_moi_thang|lich_gop|tra_truoc|khach_gop|no_gop)(?:_|$)")
REPAIR_WORK_COL = re.compile(r"(?:^|_)(?:lam_gi|cong_viec|dich_vu|hang_muc)(?:_|$)")
REPAIR_VEH_COL = re.compile(r"(?:^|_)(?:xe|dong_xe|bien_so)(?:_|$)")
SUBJECTIVE_CUE = re.compile(
    r"(?:^|_)(?:uy_tin|dang_tin_cay|nhiet_tinh|than_thien|de_tinh|vui_ve|trung_thuc|lich_su|thai_do|ngon_nhat|chat_luong_tot_nhat|hop_ve_sinh|sach_se|dep_nhat)(?:_|$)"
)


def _col_unpack(c):
    if isinstance(c, dict):
        return c.get("name", ""), c.get("type", ""), c.get("distinct"), c.get("values", [])
    name = c[0] if len(c) > 0 else ""
    typ = c[1] if len(c) > 1 else ""
    d = c[2] if len(c) > 2 else None
    vals = c[3] if len(c) > 3 else []
    return name, typ, d, vals


def _schema_cols(meta, col_pat, tab_exclude=r"^v_|^calendar$", min_rows=0, max_rows=None):
    """Find (table_name, col_name, typ, d, vals) tuples matching col_pat across meta tables."""
    if not meta or not isinstance(meta, dict):
        return []
    out = []
    for tab in meta.get("tables", []):
        tname = tab.get("name", "")
        if tab_exclude and re.search(tab_exclude, tname):
            continue
        rows = tab.get("rows")
        if rows is not None:
            if rows < min_rows or (max_rows is not None and rows > max_rows):
                continue
        for col in tab.get("columns", []):
            cname, typ, d, vals = _col_unpack(col)
            if cname and not cname.startswith("_") and re.search(col_pat, ckey(cname)):
                out.append((tname, cname, typ, d, vals))
    return out


def _fmt_cols(matches, limit=4):
    return ", ".join(f"{quote(t)}.{quote(c)}" for t, c, *_ in matches[:limit])


def lot_hint(question, meta):
    if not LOT.search(norm(question)):
        return []
    tabs = [f"{quote(t['name'])}({', '.join(c for c, *_ in t['columns'] if c != '_sheet')})" for t in meta["tables"]
            if any(re.search(r"(?:^|_)(?:lo|lot|batch|so_lo)$", ckey(c)) for c, *_ in t["columns"])]
    if len(tabs) < 2:
        return []
    return ["LOT STOCK (rulebook: only lots still in stock count): tables keyed by lot: " + "; ".join(tabs) + ". A lot's stock at day D = its received base quantity "
            "minus SUM(quantity taken - quantity returned) of the rows linking sale lines to that lot, on orders up to D. Compute it per lot in a CTE, summing the "
            "links in their own subquery GROUP BY lot before joining them to the lot, and keep stock > 0 (and expiry >= today for 'not expired') BEFORE taking MIN(expiry)."]


def grain_hints(question, meta=None):
    if isinstance(question, dict) and meta is None:
        meta = question
    q_text = question if isinstance(question, str) else str(question)
    t, out = norm(q_text), []
    if COUNT_DAYS.search(t) and THRESHOLD.search(t + q_text):
        out.append("GRAIN: count DAYS, not orders: total the amount per day (GROUP BY the date), then count the days whose daily total meets the condition.")
    if PRICE_UP.search(t) and N_DAYS.search(t) and not DAY_MONTH.search(t):
        out.append("PRICE INCREASE DATE D is not given: in a CTE take D from the price table = the first date the item's price became the new price, "
                   "higher than its price right before; then compare quantity sold in [D, D + INTERVAL 'N days') (strictly N days via INTERVAL, NEVER '1 month') with [D - INTERVAL 'N days', D).")
    if GROSS_PROFIT.search(t) and not NET_PROFIT.search(t):
        cost_cols = _schema_cols(meta, r"(?:^|_)(?:gia_von|cost)", min_rows=500)
        cost_note = f" (cost column on sale lines in this shop: {_fmt_cols(cost_cols)})" if cost_cols else ""
        out.append("GROSS PROFIT (lãi gộp, rulebook): revenue of valid sale lines - SUM(quantity in the SALE unit * cost recorded on the sale line), line by line: "
                   f"that cost{cost_note} is per sale unit (the unit of the unit price), so never multiply it by a base-unit quantity (qty of v_sales). "
                   "When a raw sale-line table stores historical cost per sale unit, query that raw line table directly joined ONLY to valid order IDs "
                   "(e.g. v_orders USING (order_id) or the order header table excluding cancelled/returned orders) and compute SUM(line_amount) - SUM(sale_qty * line_cost) — "
                   "NEVER join v_sales to a raw line table on order_id alone (which duplicates multi-line orders) and NEVER multiply v_sales.qty by per-sale-unit cost. "
                   "Do NOT subtract operating expenses (chi phí) when computing gross profit.")
    elif NET_PROFIT.search(t) or re.search(r"(?:^|_)loi_nhuan(?:_|$)", t):
        out.append("NET PROFIT (lãi ròng / lời thật, rulebook): gross profit (revenue minus sale-line COGS) minus SUM(expenses) dated in the period. "
                   "Compute sales gross profit and SUM(expenses) in SEPARATE scalar subqueries or CTEs — NEVER LEFT JOIN expenses onto daily sales (zero-sale days still have expenses).")
    if TRIPS.search(t):
        out.append("DELIVERY TRIPS (rulebook): each trip (đợt, 'Lượt giao') of each order counts once: COUNT(DISTINCT (order id, trip number)) over the delivery log rows dated in the period.")
    if ORDER_PAY.search(t):
        pay_cols = _schema_cols(meta, r"(?:^|_)(?:khach_tra|khach_da_tra|da_thu|bot|giam_gia_hd|thu_may_cu)(?:_|$)", min_rows=500)
        trade_tabs = [
            tab["name"] for tab in (meta.get("tables", []) if meta else [])
            if re.search(r"(?:^|_)(?:thu_may|doi_may|trade_in)", ckey(tab.get("name", "")))
        ]
        col_note = f" (order-level columns in this shop: {_fmt_cols(pay_cols, limit=6)})" if pay_cols else ""
        trade_note = f" Companion trade-in table(s) ({', '.join(quote(x) for x in trade_tabs[:2])}) MUST join ONLY a 1-row-per-order table (such as v_orders), NEVER directly to a multi-line raw sales table." if trade_tabs else ""
        out.append(
            "ORDER PAYABLE GRAIN (rulebook): v_orders.revenue is the sum of line amounts BEFORE order-level discounts and trade-ins. "
            f"In multi-line sales tables where order-level columns{col_note} repeat on every item line of the same order, "
            "ALWAYS query valid orders (filtered by order date in the window / <= today and excluding cancelled/returned orders) and deduplicate to 1 row per order (GROUP BY <order_id> using MAX(col)) BEFORE summing order-level columns!"
            + trade_note
        )
    if ADJUST_FEE_CUE.search(t):
        out.append("ORDER ADJUSTMENTS & SHIPPING FEES (rulebook): voucher discounts, point redemptions ('Dùng ... điểm') and shipping fees ('Phí ship', 'Phí giao hàng') ONLY count on VALID orders (not cancelled, not returned) by the invoice/order date, and their total is reported as a POSITIVE number (e.g. ROUND(SUM(ABS(amount)))). "
                   "In v_sales_all they have line_kind = 'adjust', so prefer querying v_sales_all WHERE is_valid AND line_kind = 'adjust' (or if querying a raw sales table directly, ALWAYS filter NOT _don_huy AND NOT _don_tra).")
    if DUE_DATE_LOG.search(t):
        due_cols = _schema_cols(meta, r"(?:^|_)(?:ngay_phai_tra|han_thanh_toan|han_tra|han_no|so_ngay_duoc_no|ky_han)(?:_|$)")
        due_note = f" (due-date columns in this shop: {_fmt_cols(due_cols)})" if due_cols else ""
        out.append("GRAIN: Credit due-date / companion log" + due_note + ": companion tables that only link order IDs to due dates/terms lack order_date and cancellation flags and contain future orders beyond today! "
                   "You MUST JOIN v_orders (or valid orders from the sales table) on the order ID and filter order_date <= today AND NOT is_cancelled AND NOT is_returned. "
                   "Do NOT filter the due-date column <= today unless the question asks whether the due date itself has already passed.")
    if PHONE_LINE.search(t):
        out.append("PRODUCT LINE ('dòng máy', rulebook): 'dòng máy' means the phone model line before storage capacity (e.g. REGEXP_REPLACE(product_name, '\\s+\\d+\\s*(?:GB|TB).*$', '', 'i')), excluding accessories ('phụ kiện').")
    elif meta and (re.search(r"(?:^|_)(?:may|dien_thoai|thiet_bi|model|dong)(?:_|$)", t) or re.search(r"\b[A-Za-z]+\s+\d{1,3}\b", q_text)):
        has_dev_acc = any(
            any("phu_kien" in ckey(str(v)) for v in (_col_unpack(c)[3] if isinstance(_col_unpack(c)[3], list) else []))
            for tab in meta.get("tables", []) for c in tab.get("columns", [])
        )
        if has_dev_acc:
            out.append("DEVICE vs ACCESSORY & EXACT MODEL FILTER: this shop separates main devices from accessories ('Phụ kiện'); when counting/ranking a model family (e.g. 'iPhone 13'), exclude accessory rows and do not mix sibling tiers (Pro, Max, Plus, Mini, Ultra) when a base model is asked.")
    worker_cols = _schema_cols(meta, r"(?:^|_)(?:hoa_hong|hue_hong|chuc_vu|ngay_vao_lam|ngay_nhan_viec|rate)(?:_|$)", max_rows=200)
    has_worker_table = bool(meta and any(
        re.search(r"(?:^|_)(?:tho|nhan_vien|ky_thuat|ktv)(?:_|$)", ckey(tab.get("name", "")))
        for tab in meta.get("tables", [])
    )) or bool(worker_cols)
    if WORKER_JOIN.search(t) or (has_worker_table and re.search(r"(?:^|_)(?:ten|nguoi|ai|doanh_thu_theo|hoa_hong|hue_hong|sua|lam)(?:_|$)", t)):
        rate_cols = _schema_cols(meta, r"(?:^|_)(?:hoa_hong|hue_hong|commission|rate)(?:_|$)")
        rate_note = ""
        if rate_cols:
            t_r, c_r, _, d_r, vals_r = rate_cols[0]
            hi_val = vals_r[1] if d_r is None and isinstance(vals_r, list) and len(vals_r) == 2 else None
            if hi_val is not None:
                try:
                    if float(hi_val) > 1.0:
                        rate_note = f" In SCHEMA, {quote(t_r)}.{quote(c_r)} ranges up to {hi_val} (> 1, meaning whole percentage points): divide by 100.0 (e.g. * {quote(c_r)} / 100.0)."
                    else:
                        rate_note = f" Check {quote(t_r)}.{quote(c_r)} values ({vals_r}): if stored as whole percentage points > 1 (e.g. 15, 20), divide by 100.0."
                except (TypeError, ValueError):
                    pass
        if not rate_note:
            rate_note = " Check commission rate values in SCHEMA: if stored as percentage points > 1 (e.g. 15, 20 meaning 15%, 20%), convert via CASE WHEN rate_col > 1 THEN rate_col / 100.0 ELSE rate_col END before multiplying."
        w_tabs = list(dict.fromkeys(
            tab["name"] for tab in (meta.get("tables", []) if meta else [])
            if not re.search(r"^v_|^calendar$", tab.get("name", ""))
            and (tab.get("rows") is None or tab.get("rows") <= 200)
            and (
                re.search(r"(?:^|_)(?:tho|nhan_vien|ky_thuat|ktv)(?:_|$)", ckey(tab.get("name", "")))
                or any(re.search(r"(?:^|_)(?:hoa_hong|hue_hong|chuc_vu|ngay_vao_lam|ngay_nhan_viec)(?:_|$)", ckey(_col_unpack(c)[0])) for c in tab.get("columns", []))
            )
        ))
        w_note = f" (lookup table: {', '.join(quote(x) for x in w_tabs[:2])})" if w_tabs else ""
        out.append("WORKER NAME JOIN & COMMISSION (rulebook): when a transaction log records short worker nicknames alongside a staff lookup table" + w_note + ", "
                   "join the lookup table matching lower(regexp_extract(trim(log_col), '[^.\\s]+$')) = lower(regexp_extract(trim(full_name), '[^.\\s]+$')) and always output the full name from the lookup table." + rate_note + " "
                   "For commission tables or rankings (TYPE: table), return EXACTLY 2 columns: (full_name, ROUND(SUM(amount * rate))) ordered by commission DESC — do NOT include total revenue as a 3rd column unless explicitly requested.")
    if EXCLUSION_CUE.search(t):
        out.append("NULL-SAFE EXCLUSION: in SQL, NULL != 'x' and NULL NOT LIKE '%x%' drop rows whose column is NULL. Wrap nullable tag/note columns with COALESCE(col, '') (e.g. replace(strip_accents(lower(COALESCE(col, ''))), 'đ', 'd') NOT LIKE '%...%').")
    has_debt_layer = bool(meta and any(str(tab.get("name", "")) == "v_debt_orders" for tab in meta.get("tables", [])))
    if DEBT_WORDS.search(t) and not has_debt_layer:
        pay_tabs = list(dict.fromkeys(
            tab["name"] for tab in (meta.get("tables", []) if meta else [])
            if not re.search(r"^v_|^calendar$|__excluded$", str(tab.get("name", "")))
            and (
                re.search(r"(?:^|_)(?:so_?quy|thanh_?toan|phieu_?thu|thu_?tien|payment|receipt)", ckey(tab.get("name", "")))
                or any(re.search(r"(?:^|_)(?:so_tien_thu|gia_tri|tien_thu|ngay_gio_thu|thoi_gian_thu)(?:_|$)", ckey(_col_unpack(c)[0])) for c in tab.get("columns", []))
            )
        ))
        cust_tabs = list(dict.fromkeys(
            tab["name"] for tab in (meta.get("tables", []) if meta else [])
            if not re.search(r"^v_|^calendar$|__excluded$", str(tab.get("name", "")))
            and re.search(r"(?:^|_)(?:khach_?hang|danh_?sach_?khach_?hang|customer)", ckey(tab.get("name", "")))
        ))
        pay_note = f" (payment/receipt table: {', '.join(quote(x) for x in pay_tabs[:2])})" if pay_tabs else ""
        cust_note = f" (customer master: {', '.join(quote(x) for x in cust_tabs[:2])})" if cust_tabs else ""
        out.append(
            "CUSTOMER DEBT / RECEIVABLES (rulebook)" + pay_note + cust_note + ": "
            "when a dated payment/receipt table exists, NEVER trust static snapshot columns ('Còn nợ', 'Khách đã trả', 'Đã thu') on order headers because they reflect later payments after the asked date. "
            "Deduplicate orders to 1 row per order_id and exclude walk-in customers ('khách lẻ', 'kl', 'lẻ', 'vãng lai', blank). "
            "(1) Debt at date D: valid non-cancelled, non-COD, non-marketplace orders with order_date <= D -> order_total - COALESCE(SUM(payment WHERE pay_date <= D), 0) > 0, grouped by customer (JOIN customer master for canonical name if present). "
            "(2) New debt in [a, b): valid non-cancelled credit orders ('ghi nợ') dated in [a, b) -> SUM(order_total - paid_on_or_before_order_date). "
            "(3) Debt repaid in [a, b): SUM(payment) where pay_date IN [a, b) AND pay_date > order_date on valid non-cancelled credit orders (exclude same-day purchase payments)."
        )
    inst_cols = _schema_cols(meta, r"(?:^|_)(?:so_ky|han_gop|gop_thang|tra_gop|da_gop|tra_truoc|ngay_gop)(?:_|$)")
    if INSTALLMENT_CUE.search(t) or (meta and "qua_han" in t and inst_cols):
        inst_tab_info = ""
        id_col_hint = "<contract_id>"
        if inst_cols and meta:
            t_inst = inst_cols[0][0]
            tab_obj = next((tab for tab in meta.get("tables", []) if tab.get("name") == t_inst), None)
            if tab_obj:
                all_c = [_col_unpack(c)[0] for c in tab_obj.get("columns", []) if not _col_unpack(c)[0].startswith("_")]
                inst_tab_info = f" (table {quote(t_inst)} with columns {', '.join(quote(c) for c in all_c)})"
                id_match = next((c for c in all_c if re.search(r"^(?:stt|ma_.*|so_hd|so_hop_dong|order_id|id)$", ckey(c))), None)
                if id_match:
                    id_col_hint = quote(id_match)
        out.append("GRAIN: INSTALLMENT CONTRACTS & SCHEDULES" + inst_tab_info + ": in single-sheet installment ledgers mixing initial contracts and continuation/payment rows, "
                   "the contract date may repeat on continuation rows while the installment payment date may fall after as_of; contract header terms (principal/price, upfront, total periods, monthly amount, due day-of-month) appear only on the contract header row (NULL on continuation rows), whereas paid amount and payment date appear across payment rows. "
                   f"ALWAYS aggregate per contract GROUP BY {id_col_hint} (and join valid orders on the contract/order ID filtering contract_date <= as_of when order-linked): "
                   "take contract_date = MIN(CAST(contract_date_col AS DATE)), contract terms via MAX(...), and paid_to_date = COALESCE(SUM(paid_col) FILTER (WHERE CAST(COALESCE(pay_date_col, contract_date_col) AS DATE) <= as_of), 0) — NEVER write row-level SUM(price - upfront - paid)! "
                   "Total remaining contract debt (including future not-yet-due periods, 'tính cả kỳ chưa tới hạn' / 'kể cả kỳ chưa tới hạn') = GREATEST((price - upfront) - paid_to_date, 0). "
                   "For overdue schedules, generate period n in 1..periods using CROSS JOIN generate_series(1, CAST(periods AS BIGINT)) AS _gs(n) (ALWAYS specify BOTH table and column alias AS _gs(n) so _gs.n is BIGINT, never STRUCT) with due_date = CAST(date_trunc('month', contract_date) + _gs.n * INTERVAL '1 month' + (due_day - 1) * INTERVAL '1 day' AS DATE): "
                   "period _gs.n is unpaid if _gs.n * monthly > paid_to_date (remaining on period = GREATEST(0, LEAST(monthly, _gs.n * monthly - paid_to_date))), and overdue as of as_of when due_date < as_of AND unpaid.")
    if SUBJECTIVE_CUE.search(t):
        out.append("UNANSWERABLE SUBJECTIVE TRAIT (rulebook §7): adjectives like 'uy tín', 'đáng tin cậy' (reputable/trustworthy supplier), 'nhiệt tình', 'thân thiện', 'vui vẻ', 'trung thực', 'ngon nhất', 'chất lượng tốt nhất' are subjective qualities NOT defined in the rulebook (do NOT confuse 'nhà cung cấp uy tín / đáng tin cậy' with 'nhà cung cấp chính', and do NOT confuse 'thợ nhiệt tình nhất' with 'thợ làm nhiều nhất / chăm chỉ nhất'). Unless a table explicitly has a rating/review column recording that exact trait, output TYPE: unanswerable and SELECT 1.")
    veh_cols = _schema_cols(meta, REPAIR_VEH_COL)
    work_cols = [
        x for x in _schema_cols(meta, REPAIR_WORK_COL)
        if any((tab.get("rows") is None or tab.get("rows") >= 200 or any(v[0] == tab.get("name") for v in veh_cols)) for tab in (meta.get("tables", []) if meta else []) if tab.get("name") == x[0])
    ]
    if (veh_cols or work_cols) and not ORDER_PAY.search(t) and re.search(
        r"(?:^|_)(?:bao_nhieu|may|so|ty_le|ti_le|doanh_thu|tong|xe|dong_xe|bien_so|ca|sua|thay|lam|va|dien|lap|hop_so|luot|lan|khach_quen|quay_lai|bao_hanh|nhieu_nhat|cao_nhat|it_nhat|top|binh_quan|trung_binh)(?:_|$)",
        t,
    ):
        parts = [
            "FREE-TEXT SERVICE & VEHICLE MATCHING (rulebook): DuckDB strip_accents('đ') keeps 'đ', so normalize free-text columns with replace(strip_accents(lower(COALESCE(col, ''))), 'đ', 'd') before keyword matching, check SCHEMA values and VALUES MATCHING THE QUESTION for synonyms (e.g. gear oil: '%lap%' OR '%hop so%'), and use word-bounded regexp_matches(..., '(^|[^a-z])<kw>([^a-z]|$)') for short tokens (e.g. 'va' for tire patching).",
            "Follow the Rulebook on free warranty rows (amount = 0 or note matching '%bảo hành%'): total tickets/visits ('lượt xe, số phiếu') and total distinct vehicles include warranty rows, whereas average paid ticket ('trung bình 1 phiếu / phiếu thu tiền'), specific repair work counts, and repeat/regular visits ('khách quen / >= 2 lần') count PAID tickets only (amount > 0 AND COALESCE(note_col, '') NOT ILIKE '%bảo hành%').",
        ]
        if veh_cols:
            v_col_ref = f"{quote(veh_cols[0][0])}.{quote(veh_cols[0][1])}"
            parts.append(
                f"For vehicle column {v_col_ref}, extract normalized license plates via NULLIF(upper(regexp_replace(regexp_extract({quote(veh_cols[0][1])}, '[0-9]{{2}}\\s*[A-Za-z][0-9]?\\s*[-.]?\\s*[0-9]{{3}}[.]?[0-9]{{2}}', 0), '[^A-Za-z0-9]', '', 'g')), '') (filter plate IS NOT NULL when counting distinct plates). "
                f"For vehicle model grouping ('dòng xe'), strip the trailing plate via trim(regexp_replace({quote(veh_cols[0][1])}, '[0-9]{{2}}\\s*[A-Za-z].*$', '')) and normalize shorthands/abbreviations observed in SCHEMA values into a canonical model column in a CTE BEFORE filtering or GROUP BY (never add a second raw-column filter requiring the full spelling after mapping abbreviations)."
            )
        out.append(" ".join(parts))
    return out


def split_table_hints(meta):
    """Detect non-excluded raw tables that share an identical schema (split-period partitions)."""
    if not meta or not isinstance(meta, dict):
        return []
    groups: dict[frozenset[str], list[str]] = {}
    for tab in meta.get("tables", []):
        tname = str(tab.get("name", ""))
        if not tname or re.search(r"^v_|^calendar$|__excluded$", tname, re.IGNORECASE):
            continue
        cols = frozenset(
            ckey(_col_unpack(c)[0])
            for c in tab.get("columns", [])
            if _col_unpack(c)[0] and not str(_col_unpack(c)[0]).startswith("_")
        )
        if len(cols) < 4:
            continue
        groups.setdefault(cols, []).append(tname)
    out = []
    for names in groups.values():
        if len(names) >= 2:
            quoted = ", ".join(quote(n) for n in names)
            out.append(
                f"SPLIT LEDGER TABLES: {quoted} are partitions of the same table with identical schema — "
                "UNION ALL all of them in a CTE before filtering, joining, or aggregating."
            )
    return out


def data_span(meta):
    los: list[str] = []
    his: list[str] = []
    cal_fallback = (0, None, None)
    non_tx_date = re.compile(
        r"(^|_)(han|han_dung|het_han|hsd|nsx|sinh|san_xuat|expir\w*|phai_tra|han_thanh_toan|han_tra|han_no|"
        r"tao|tao_luc|khai_truong|nhan_viec|vao_lam|thoi_viec|created|updated|birth|joined|opened)(_|$)"
    )
    for t in meta["tables"]:
        tname = str(t.get("name", ""))
        if tname.endswith("__excluded"):
            continue
        ds = [
            v
            for c in t["columns"]
            for col, typ, d, v in [_col_unpack(c)]
            if d is None
            and str(typ).startswith(("DATE", "TIMESTAMP"))
            and v
            and v[0] != "None"
            and re.search(r"ngay|date|thoi_gian|time", ckey(col))
            and not non_tx_date.search(ckey(col))
        ]
        if not ds:
            continue
        lo, hi = min(v[0][:10] for v in ds), max(v[1][:10] for v in ds)
        rows = int(t.get("rows") or 0)
        if re.match(r"^calendar(?:_|$)", tname, re.IGNORECASE):
            if rows >= cal_fallback[0]:
                cal_fallback = (rows, lo, hi)
        else:
            los.append(lo)
            his.append(hi)
    if los and his:
        return (min(los), max(his))
    return cal_fallback[1:]


def outside(periods, span):
    w = [m for p in periods for m in re.findall(r"\[(\d{4}-\d\d-\d\d), (\d{4}-\d\d-\d\d)\)", p)[:1]]
    lo, hi = span
    return bool(w and lo) and all(e <= lo or s > hi for s, e in w)


DEBT_WORDS = re.compile(r"(?:^|_)(?:no|nowj|cong_no|mua_chiu|ghi_no|thieu_tien|con_thieu|chua_tra_het)(?:_|$)")


def question_hints(question, as_of, db, meta):
    return period_hints(question, as_of, db) + grain_hints(question, meta) + lot_hint(question, meta) + split_table_hints(meta)


RULE_STOP = set("trong ky cua mot cac va theo x la co nhat".split())
RULE_GENERIC = set("nhan vien khach hang mat don tho thang tuan nam ngay quy so".split())
_RULE_TABLE_HEADERS = frozenset({"Luật", "Cách nói", "Cách ghi", "Từ", "type", "Tên quy tắc", "Quy tắc"})
_RULE_BULLET_RE = re.compile(r"^\s*[-*]\s+\*\*([^*]{2,80}?)\*\*\s*[:：\-–]\s*(.+?)\s*$")


def rule_rows(rulebook):
    """Extract `(name, text)` rule entries from Markdown tables or bold-headed bullets."""
    if not rulebook:
        return []
    out = []
    for line in str(rulebook).splitlines():
        m = re.match(r"^\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*$", line)
        if m:
            name, text = m.group(1).strip(), m.group(2).strip()
            if not (set(name) <= set("-: ")) and name not in _RULE_TABLE_HEADERS:
                out.append((name, text))
            continue
        b = _RULE_BULLET_RE.match(line)
        if b:
            out.append((b.group(1).strip(), b.group(2).strip()))
    return out


def rule_lines(question, rows, k=3):
    """Return up to `k` rulebook rows whose term name is spelled out in full in `question`."""
    if not question or not rows:
        return []
    qn = norm(question)
    words = set(qn.split("_"))
    hits = []
    for name, text in rows:
        if re.search(r"thứ\s+X\b", name, re.IGNORECASE):
            term = [w for w in norm(name).split("_") if w and w not in RULE_STOP and w not in ("ngay", "thu")]
            if re.search(r"thu_(hai|ba|tu|nam|sau|bay|[2-7])(_|$)|chu_nhat|(^|_)cn(_|$)", qn) and all(w in words for w in term):
                hits.append((set(term), name, text))
            continue
        best = set()
        for part in name.split(","):
            term = {w for w in norm(part).split("_") if w and w not in RULE_STOP and not w.isdigit()}
            if len(term) >= 2 and not (term <= RULE_GENERIC) and term <= words and len(term) > len(best):
                best = term
        if best:
            hits.append((best, name, text))
    hits = [h for h in hits if not any(h[0] and h[0] < o[0] for o in hits)]
    hits.sort(key=lambda h: -len(h[0]))
    return [f"{name}: {text.replace('**', '')}" for _, name, text in hits[:k]]
