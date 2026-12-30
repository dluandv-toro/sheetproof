"""Load one business (CSV/XLSX/SQLite) into DuckDB with typed, named tables and schema profiling."""
import atexit
import csv
import json
import re
import shutil
import sqlite3
import tempfile
import unicodedata
from collections import defaultdict
from pathlib import Path

import duckdb
import pandas as pd

from .schema import compact_schema_text
from .utils import ckey, norm, quote

HEADER_KEYS = (
    "stt", "ma", "ten", "ngay", "thoi_gian", "gio", "so_luong", "sl", "don_gia", "gia",
    "thanh_tien", "tien", "so_hoa_don", "trang_thai", "khach", "khach_hang", "hoa_don",
    "hang", "hang_hoa", "san_pham", "mon", "don_vi", "dvt", "tong_tien", "tong", "nhom",
    "loai", "ghi_chu", "nhan_vien", "tho", "xe", "lam_gi", "so", "size", "hang_sx",
    "qty", "price", "amount", "date", "status", "id", "name"
)


def header_score(row):
    vals = [str(v).strip() for v in row if pd.notna(v) and str(v).strip()]
    if len(vals) < 2:
        return -1
    hits = sum(any(ckey(v) == k or ckey(v).startswith(k + "_") for k in HEADER_KEYS) for v in vals)
    nums = sum(bool(re.fullmatch(r"[\d,. /:-]+", v)) for v in vals)
    return hits * 5 + min(len(set(vals)), 12) - nums * 2 if hits else -1


def fix_header(rows, *, row_numbers=None):
    scores = [header_score(r) for r in rows[:25]]
    idx = max(range(len(scores)), key=scores.__getitem__) if scores else 0
    if not scores or scores[idx] < 7:
        idx = 0
    names, counts = [], defaultdict(int)
    for i, v in enumerate(rows[idx] if rows else []):
        col = str(v).strip() if pd.notna(v) and str(v).strip() else f"col_{i + 1}"
        counts[col] += 1
        names.append(f"{col}_{counts[col]}" if counts[col] > 1 else col)
    width = max([len(names)] + [len(r) for r in rows[idx + 1:]])
    names += [f"col_{i + 1}" for i in range(len(names), width)]
    body = [list(r) + [None] * (width - len(r)) for r in rows[idx + 1:]]
    df = pd.DataFrame(body, columns=names, dtype=object)
    if row_numbers is not None:
        df["__source_row"] = [row_numbers[i] for i in range(idx + 1, len(rows))]
    return df


DMY = r"^(?P<day>\d{1,2})[/.-](?P<month>\d{1,2})[/.-](?P<year>\d{4})"
YMD = r"^(?P<year>\d{4})-(?P<month>\d{1,2})-(?P<day>\d{1,2})"
THG = r"^(?P<day>\d{1,2}) thg (?P<month>\d{1,2}),? (?P<year>\d{4})"
DM = r"^(?P<day>\d{1,2})/(?P<month>\d{1,2})"
HMS = r"(?:[ T,]+(?P<hour>\d{1,2})[:h](?P<minute>\d{2})(?::(?P<second>\d{2}))?(?:\.\d+)?)?$"


def to_dates(t, year=None):
    """Vectorized dd/mm/yyyy, yyyy-mm-dd, 'd thg m yyyy', d/m (+ sheet/file year), Excel serial, else NaT."""
    out = pd.Series(pd.NaT, index=t.index, dtype="datetime64[ns]")
    for pat in (DMY + HMS, YMD + HMS, THG + HMS) + ((DM + HMS,) if year else ()):
        p = t.str.extract(pat, flags=re.IGNORECASE)
        if "year" not in p:
            p["year"] = year
        p = p.dropna(subset=["day", "month"])
        if len(p):
            cols = ["year", "month", "day", "hour", "minute", "second"]
            p_num = p.reindex(columns=cols).apply(pd.to_numeric, errors="coerce").fillna(0).astype(int)
            out.loc[p.index] = out.loc[p.index].fillna(pd.to_datetime(p_num, errors="coerce"))
    serial = t.str.fullmatch(r"[3-6]\d{4}(\.0+)?").fillna(False)
    if serial.any():
        out.loc[serial] = pd.Timestamp("1899-12-30") + pd.to_timedelta(t[serial].astype(float).astype(int), unit="D")
    return out


def to_number(t):
    """'1.234.000', '1,234,000', '198 000', '55.000đ', '25k', '8tr600', '1,27tr' -> float, else NaN."""
    clean = t.str.replace(r"\s*(?:₫|vnđ|vnd|đ|đồng)\s*$", "", regex=True, flags=re.IGNORECASE).str.replace("\xa0", " ")
    clean = clean.where(~clean.str.fullmatch(r"[+-]?\d{1,3}(?: \d{3})+").fillna(False), clean.str.replace(" ", "", regex=False))
    out = pd.Series(float("nan"), index=t.index)
    m = clean.str.extract(r"^([+-]?\d+(?:[.,]\d+)?)\s*(k|tr|triệu)(\d{1,3})?$", flags=re.IGNORECASE).dropna(subset=[0])
    if len(m):
        scale = m[1].str.lower().map({"k": 1e3, "tr": 1e6, "triệu": 1e6})
        frac = m[2].fillna("").str.ljust(3, "0").replace("000", "0").astype(float) * scale / 1e3
        out.loc[m.index] = (m[0].str.replace(",", ".", regex=False).astype(float) * scale + frac.where(m[2].notna(), 0)).round()
    us = clean.str.fullmatch(r"[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?").fillna(False)
    eu = clean.str.fullmatch(r"[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?").fillna(False)
    clean.loc[us] = clean.loc[us].str.replace(",", "", regex=False)
    clean.loc[eu] = clean.loc[eu].str.replace(".", "", regex=False).str.replace(",", ".", regex=False)
    dec = clean.str.fullmatch(r"[+-]?\d+,\d+").fillna(False)
    clean.loc[dec] = clean.loc[dec].str.replace(",", ".", regex=False)
    parsed = pd.Series(pd.to_numeric(clean, errors="coerce"), index=clean.index, dtype="float64")
    return out.fillna(parsed)


ORDER_ID = r"(^|_)(ma|so|id)_?(don|hd|hoa_don|phieu|bill|ct|chung_tu|giao_dich)|^(ma|so)_?(dh|hd)$|^(hd|hoa_don|don_hang|don_so|so_don|order_?id|bill|stt)$"
STATUS_COL = r"(^|_)(trang_?thai|tinh_?trang|tien_?do|tt_?don|status|xu_?ly)"
NOTE_COL = r"(^|_)(ghi_?chu|note|chu_?thich)"
CANCELLED = r"(?:^|_)(?:huy|cancel\w*|khong_giao_duoc)(?:_|$)"
RETURNED = r"(?:^|_)(?:tra_hang|tra_ve|doi_tra|hoan_tra|hoan_hang|hang_tra_ve|return\w*)(?:_|$)|(?:^|(?<!kiem)_)(?:tra_lai|khach_(?:mang_)?tra(?:_hang|_lai)?)(?:_|$)"
NOTE_ROW = re.compile(r"(?i)^\s*(ghi chú|ghi chu|tổng|tong cong|cộng|total)\b")
ID_LIKE_COL = re.compile(r"(^|_)(ma|id|code|stt|sdt|phone|dien_thoai|barcode|mst|bien_so|so_dt|imei|serial|so_seri|dia_chi)(_|$)")
STAFF_COL = r"(?:^|_)(?:tho|nhan_vien|nv|ktv|ky_thuat(?:_vien)?|nguoi_(?:ban|lam|xu_ly|thu|phu_trach|giao)|thu_ngan|phuc_vu|staff|seller|cashier)(?:_|$)"
STAFF_TITLE = re.compile(r"(?i)^\s*(?:a|anh|c|chi|chị|e|em|cô|co|chú|chu|bác|bac)\s*[.\s]\s*(\S.*)$")


def _code_shape(value):
    return re.sub(r"[^\W\d_]", "A", re.sub(r"\d", "9", str(value).strip()))


def detect_total_rows(df, data_cols, labelled=None):
    """Detect subtotal/total rows via running sums and footer context without mutating rulebooks."""
    if len(df) < 4 or not data_cols:
        return pd.Series(False, index=df.index, dtype=bool)
    non_empty = df[data_cols].astype("string").apply(lambda col: col.str.strip()).replace("", pd.NA)
    filled = non_empty.notna().mean(axis=1).to_numpy()
    values = {}
    for col in data_cols:
        if ID_LIKE_COL.search(ckey(col)):
            continue
        txt = non_empty[col]
        if txt.dropna().str.match(r"^0\d+$").any():
            continue
        parsed = to_number(txt)
        if parsed.notna().mean() > 0.5:
            values[col] = parsed.to_numpy(dtype=float, na_value=float("nan"))
    if not values:
        return pd.Series(False, index=df.index, dtype=bool)

    since_last = {c: [0.0, 0] for c in values}
    since_start = {c: [0.0, 0] for c in values}
    marked = labelled.to_numpy() if labelled is not None else [False] * len(df)

    common = pd.Series(False, index=df.index)
    for col in data_cols:
        if col in values:
            continue
        strs = non_empty[col].map(lambda v: str(v).strip() if isinstance(v, str) and str(v).strip() else None)
        counts = strs.value_counts()
        frequent = set(counts[counts >= 3].index)
        if frequent:
            common |= strs.isin(frequent)
    common_arr = common.to_numpy()

    mask = []
    footer_zone = max(0, len(df) - 3)
    for i in range(len(df)):
        is_total = False
        low = 0.5 if marked[i] else (0.8 if i >= footer_zone else 0.995)
        high = 1.02 if marked[i] or i >= footer_zone else 1.005
        if filled[i] < 0.7 and (marked[i] or not common_arr[i]):
            for col, array in values.items():
                value = array[i]
                if value != value or value == 0:
                    continue
                for total, count in (since_last[col], since_start[col]):
                    if count >= 3 and total > 0 and low <= value / total <= high:
                        is_total = True
                        break
                if is_total:
                    break
        mask.append(is_total)
        if is_total:
            for col in values:
                since_last[col] = [0.0, 0]
            continue
        for col, array in values.items():
            value = array[i]
            if value == value:
                since_last[col][0] += value
                since_last[col][1] += 1
                since_start[col][0] += value
                since_start[col][1] += 1
    return pd.Series(mask, index=df.index, dtype=bool)


def detect_shape_outliers(df, data_cols):
    """Detect dateless rows whose order code breaks the table's dominant code pattern."""
    dates = [c for c in data_cols if pd.api.types.is_datetime64_any_dtype(df[c]) and df[c].notna().mean() > 0.9]
    if not dates or len(df) < 50:
        return pd.Series(False, index=df.index, dtype=bool)
    for col in data_cols:
        series = df[col]
        if (
            pd.api.types.is_numeric_dtype(series)
            or pd.api.types.is_datetime64_any_dtype(series)
            or pd.api.types.is_bool_dtype(series)
            or series.notna().mean() < 0.9
        ):
            continue
        shapes = series.dropna().map(_code_shape)
        common = shapes.value_counts()
        if not len(common) or common.iloc[0] < 0.9 * len(shapes) or not re.search(r"9", common.index[0]):
            continue
        odd = (
            series.notna()
            & (series.map(lambda v: _code_shape(v) if pd.notna(v) else "") != common.index[0])
            & df[dates[0]].isna()
        )
        if 0 < odd.sum() < 0.1 * len(df):
            return odd.astype(bool)
    return pd.Series(False, index=df.index, dtype=bool)


def prepare(df, year=None, *, return_excluded=False):
    df = df.copy()
    data_cols = [c for c in df.columns if not str(c).startswith("__")]
    df = df.dropna(how="all", subset=data_cols or None).copy()

    excluded_parts = []
    excluded_counts = defaultdict(int)

    def _split_out(frame, mask, reason):
        if mask is None or not bool(mask.any()):
            return frame
        part = frame.loc[mask].copy()
        part["__excluded_reason"] = reason
        excluded_parts.append(part)
        excluded_counts[reason] += len(part)
        return frame.loc[~mask].copy()

    if not df.empty and len(data_cols) > 1:
        text = df[data_cols].astype("string").apply(lambda col: col.str.strip().str.normalize("NFC")).replace("", pd.NA)
        repeats = sum(text[c].eq(str(c)).fillna(False).astype(int) for c in data_cols)  # repeated header rows
        df = _split_out(df, repeats >= max(2, len(data_cols) // 2), "repeated_header")
        if not df.empty:
            text = text.loc[df.index]
            sparse = text.notna().sum(axis=1) <= max(2, len(data_cols) // 3)
            note = text.apply(lambda col: col.str.match(NOTE_ROW).fillna(False)).any(axis=1)  # footer/subtotal rows
            keys = [c for c in data_cols if re.search(ORDER_ID + r"|(^|_)(ngay|date)", ckey(c))]
            keyless = (
                text[keys].isna().any(axis=1) | text[keys].apply(lambda col: col.str.match(NOTE_ROW).fillna(False)).any(axis=1)
                if keys
                else pd.Series(False, index=df.index)
            )
            df = _split_out(df, note & (sparse | keyless), "footer_note")
        if not df.empty:
            tot_mask = detect_total_rows(df, data_cols, labelled=note.loc[df.index])
            df = _split_out(df, tot_mask, "total_row")

    for c in [col for col in list(df.columns) if not str(col).startswith("__")]:
        s = df[c]
        if pd.api.types.is_datetime64_any_dtype(s) or pd.api.types.is_bool_dtype(s):
            continue
        native = s.map(lambda v: hasattr(v, "year") and hasattr(v, "month"))
        t = s.map(lambda v: None if v is None or (isinstance(v, float) and pd.isna(v)) else (str(int(v)) if isinstance(v, float) and v.is_integer() else str(v))).astype("string").str.strip().replace("", pd.NA)
        valid = t.dropna()
        if valid.empty:
            df[c] = t
            continue
        key = ckey(c)
        if native.any() or valid.str.contains(r"^\d{1,4}[/.-]\d|\d thg \d", regex=True).mean() > 0.8 or re.search(r"(^|_)(ngay|date|thoi_gian)", key):
            dt = to_dates(t, year)
            if native.any():
                dt.loc[native] = pd.to_datetime(s[native].map(pd.Timestamp))
            if dt.notna().sum() / len(valid) > 0.8:
                df[c] = dt
                continue
        is_id = bool(ID_LIKE_COL.search(key))
        if is_id or valid.str.match(r"^0\d+$").any():
            df[c] = t
            continue
        num = to_number(t)
        if num.notna().sum() / len(valid) > 0.97:
            df[c] = num
            continue
        qty = t.str.extract(r"^([+-]?\d+(?:[.,]\d+)?)\s*([^\d\s.,=:/-][^=:/]{0,15})$")  # "2 gói", "1 ly"
        qty_num = pd.Series(
            pd.to_numeric(qty[0].str.replace(",", ".", regex=False), errors="coerce"),
            index=qty.index,
            dtype="float64",
        )
        both = num.fillna(qty_num)
        if both.notna().sum() / len(valid) > 0.97 and qty[1].notna().any():
            df[c] = both
            df.insert(df.columns.get_loc(c) + 1, f"{c} (đơn vị ghi kèm)", qty[1].astype("string"))
            continue
        df[c] = t

    data_cols = [c for c in df.columns if not str(c).startswith("__")]

    # Coalesce dedicated unit column and inline "(đơn vị ghi kèm)" unit column when both exist on a table
    inline_cols = [
        c for c in data_cols
        if str(c).endswith(" (đơn vị ghi kèm)")
        and re.search(r"(^|_)(so_luong|sl|sluong|slg)(_|$)", ckey(str(c).removesuffix(" (đơn vị ghi kèm)")))
        and pd.api.types.is_string_dtype(df[c])
    ]
    unit_cols = [
        c for c in data_cols
        if not str(c).endswith(" (đơn vị ghi kèm)")
        and re.search(r"^(don_vi|don_vi_tinh|dvt|unit|dv)$", ckey(c))
        and pd.api.types.is_string_dtype(df[c])
    ]
    if inline_cols and unit_cols:
        ucol, icol = unit_cols[0], inline_cols[0]
        df[ucol] = df[ucol].fillna(df[icol].astype("string"))
        df[icol] = df[icol].fillna(df[ucol].astype("string"))

    if not df.empty:
        shape_mask = detect_shape_outliers(df, data_cols)
        df = _split_out(df, shape_mask, "shape_outlier")

    # Rulebook §8: continuation lines of a grouped order leave order-level cells blank -> copy from first line
    continuation_filled_rows = 0
    ids = sorted((c for c in data_cols if re.search(ORDER_ID, ckey(c))), key=lambda c: ckey(c) == "stt")  # STT last
    if ids and len(df) and df[ids[0]].iloc[0] is not pd.NA and pd.notna(df[ids[0]].iloc[0]):
        blank = df[ids[0]].isna()
        if blank.mean() > 0.05:
            group = [c for c in data_cols if df.loc[blank, c].isna().mean() > 0.95]
            if group:
                first = df[group].groupby((~blank).cumsum()).transform("first")
                df.loc[blank, group] = first.loc[blank]
                continuation_filled_rows = int(blank.sum())
    if ids and not df.empty:
        # Rulebook: blank cells on later lines of an order take the order's value (date, customer, note, status...).
        g = df.groupby(df[ids[0]], sort=False)
        for c in data_cols:
            if c != ids[0] and df[c].isna().any() and not pd.api.types.is_numeric_dtype(df[c]) and (g[c].nunique() <= 1).mean() > 0.99:
                df[c] = df[c].fillna(g[c].transform("first"))
        dup_mask = df.duplicated(subset=data_cols, keep="first")
        df = _split_out(df, dup_mask, "duplicate_export_row")

    df = df.dropna(how="all", subset=[c for c in df.columns if not str(c).startswith("_")] or None)
    # Status classes as flags (prefer dedicated status columns over notes per rulebook)
    scols = [c for c in df.columns if not str(c).startswith("__") and re.search(STATUS_COL, ckey(c)) and df[c].dtype == "string"]
    ncols = [c for c in df.columns if not str(c).startswith("__") and c not in scols and re.search(NOTE_COL, ckey(c)) and df[c].dtype == "string"]
    for c in scols + ncols:
        k = df[c].map(lambda v: norm(v) if isinstance(v, str) else "")
        huy, tra = k.str.contains(CANCELLED), k.str.contains(RETURNED)
        if huy.any() or tra.any():
            df["_huy"], df["_tra"] = huy, tra
            if ids:
                order = df[ids[0]]
                df["_don_huy"] = df["_huy"].groupby(order).transform("any").fillna(df["_huy"]).astype(bool)
                df["_don_tra"] = df["_tra"].groupby(order).transform("any").fillna(df["_tra"]).astype(bool)
            break

    df.attrs["ingest_stats"] = {
        "continuation_filled_rows": continuation_filled_rows,
        "excluded_counts": dict(excluded_counts),
    }

    if not return_excluded:
        return df

    if excluded_parts:
        excluded_df = pd.concat(excluded_parts, ignore_index=True)
    else:
        excluded_df = pd.DataFrame(columns=list(df.columns) + ["__excluded_reason"])
    return df, excluded_df


def union_key(name):
    """Monthly/yearly split tables share a base name once periods are removed."""
    periods = (
        r"(?:^|_)20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?=_|$)"
        r"|(?:^|_)(?:t|thang|nam)?_?(?:0?[1-9]|1[0-2])?_?20\d{2}(?=_|$)"
        r"|(?:^|_)(?:t|thang)_?(?:0?[1-9]|1[0-2])(?=_|$)"
    )
    return re.sub(r"_+", "_", re.sub(periods, "_", name)).strip("_")


def source_series(label):
    """Use a shared key only when a period is present in the source label."""
    normalized = norm(label)
    base = union_key(normalized)
    return (base != normalized, base if base != normalized else label)


def available_name(base, used):
    name, i = base, 2
    while name in used:
        name, i = f"{base}_{i}", i + 1
    used.add(name)
    return name


def read_rows(f):
    """Yield (table_name, sheet, rows) for every sheet/table in a file."""
    ext = f.suffix.lower()
    if ext == ".xlsx":
        try:
            from python_calamine import CalamineWorkbook
            book = CalamineWorkbook.from_path(str(f))
            try:
                for sheet in book.sheet_names:
                    rows = book.get_sheet_by_name(sheet).to_python(skip_empty_area=False)
                    yield f"{f.stem}_{sheet}" if len(book.sheet_names) > 1 else f.stem, sheet, rows
            finally:
                book.close()
        except ImportError:
            # Fallback to pandas openpyxl engine
            excel = pd.ExcelFile(f, engine="openpyxl")
            for sheet in excel.sheet_names:
                df = excel.parse(sheet, header=None)
                rows = df.to_numpy().tolist() if isinstance(df, pd.DataFrame) else []
                yield f"{f.stem}_{sheet}" if len(excel.sheet_names) > 1 else f.stem, sheet, rows
    elif ext == ".csv":
        try:
            text = f.read_text(encoding="utf-8-sig")
        except UnicodeError:
            text = f.read_text(encoding="cp1258")
        try:
            dialect = csv.Sniffer().sniff(text[:16384], delimiters=",;\t|")
        except csv.Error:
            dialect = csv.excel
        yield f.stem, None, list(csv.reader(text.splitlines(), dialect))
    elif ext in (".db", ".sqlite", ".sqlite3"):
        with sqlite3.connect(f"file:{f.resolve()}?mode=ro", uri=True) as src:
            for (table,) in src.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
                cur = src.execute(f"SELECT * FROM {quote(table)}")
                yield table, None, [[d[0] for d in cur.description]] + [list(r) for r in cur.fetchall()]


def profile(db, n, source):
    """Row count, per-column stats, and full rows for small lookup tables."""
    prof = []
    for col, typ in [(r[0], r[1]) for r in db.execute(f"DESCRIBE {quote(n)}").fetchall()]:
        if col.startswith("__"):
            continue
        if typ in ("VARCHAR",):
            d = db.execute(f"SELECT count(DISTINCT {quote(col)}) FROM {quote(n)}").fetchone()[0]
            vals = [r[0] for r in db.execute(f"SELECT {quote(col)} FROM {quote(n)} WHERE {quote(col)} IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT {25 if d <= 25 else 4}").fetchall()]
            prof.append((col, typ, d, vals))
        else:
            lo, hi = db.execute(f"SELECT min({quote(col)}), max({quote(col)}) FROM {quote(n)}").fetchone()
            prof.append((col, typ, None, [str(lo), str(hi)]))
    rows = db.execute(f"SELECT count(*) FROM {quote(n)}").fetchone()[0]
    out = {"name": n, "source": source, "rows": rows, "columns": prof}
    names = [c for c, *_ in prof if not c.startswith("_")]
    if 0 < rows <= 12 and len(names) <= 10 and not n.startswith("v_") and not n.endswith("__excluded"):
        fmt = lambda v: v.strftime("%Y-%m-%d") if hasattr(v, "strftime") else (v if isinstance(v, (int, float)) or v is None else str(v)[:40])
        out["all_rows"] = [names] + [
            [fmt(v) for v in r]
            for r in db.execute(f"SELECT {', '.join(quote(c) for c in names)} FROM {quote(n)}").fetchall()
        ]
    return out


def spelling_key(v):
    """A name without case, accents or extra spaces."""
    s = unicodedata.normalize("NFD", str(v).replace("đ", "d").replace("Đ", "D"))
    return " ".join("".join(c for c in s if unicodedata.category(c) != "Mn").lower().split())


def spelling_map(counts):
    groups = defaultdict(list)
    for v, n in counts.items():
        k = spelling_key(v)
        if k and len(k) <= 80 and any(c.isalpha() for c in k):
            groups[k].append((v, n))
    out = {}
    for k, vs in groups.items():
        if len(vs) < 2:
            continue
        forms = defaultdict(list)
        for v, n in vs:
            forms[" ".join(unicodedata.normalize("NFC", str(v)).lower().split())].append((v, n))
        accented = [f for f in forms if f != k]
        best = lambda m: max(m, key=lambda x: (not x[0].isupper(), x[1], x[0]))[0]
        if len(accented) == 1:
            forms = {accented[0]: vs}
        elif accented:
            forms.pop(k, None)
        for m in forms.values():
            use = best(m)
            out.update({v: use for v, _ in m if v != use})
    return out


def canon_spellings(db, tables):
    """Canonicalize minor spelling/case/accent variants across VARCHAR columns by rebuilding tables cleanly without in-place UPDATEs."""
    cols, counts = [], defaultdict(int)
    for t in tables:
        if t == "calendar" or t.endswith("__excluded"):
            continue
        for col, typ, *_ in db.execute(f"DESCRIBE {quote(t)}").fetchall():
            if typ == "VARCHAR" and not col.startswith("_"):
                cols.append((t, col))
                for v, n in db.execute(f"SELECT {quote(col)}, count(*) FROM {quote(t)} WHERE {quote(col)} IS NOT NULL GROUP BY 1 ORDER BY 1").fetchall():
                    counts[v] += n
    mapping = spelling_map(counts)
    if not mapping:
        return 0
    db.register("_m", pd.DataFrame({"v": list(mapping), "c": list(mapping.values())}))
    try:
        db.execute("CREATE OR REPLACE TEMP TABLE _sp_spell AS SELECT * FROM _m")
    finally:
        db.unregister("_m")
    try:
        by_table = defaultdict(list)
        changed = 0
        for t, col in cols:
            n = db.execute(f"SELECT count(*) FROM {quote(t)} x JOIN _sp_spell m ON x.{quote(col)} = m.v").fetchone()[0]
            if n:
                by_table[t].append(col)
                changed += n
        if not by_table:
            return 0
        temp_tables = {r[0] for r in db.execute("SELECT table_name FROM duckdb_tables() WHERE temporary").fetchall()}
        for t, rep_cols in by_table.items():
            all_cols = [r[0] for r in db.execute(f"DESCRIBE {quote(t)}").fetchall()]
            rep_set = set(rep_cols)
            joins, selects = [], []
            for idx, col in enumerate(all_cols):
                qc = quote(col)
                if col in rep_set:
                    alias = f"__sp_{idx}"
                    joins.append(f"LEFT JOIN _sp_spell AS {alias} ON __sp_src.{qc} = {alias}.v")
                    selects.append(f"coalesce({alias}.c, __sp_src.{qc}) AS {qc}")
                else:
                    selects.append(f"__sp_src.{qc}")
            order = "" if any(c.lower() == "rowid" for c in all_cols) else " ORDER BY __sp_src.rowid"
            kind = "TEMP TABLE" if t in temp_tables else "TABLE"
            # Rebuild affected tables via CREATE OR REPLACE instead of in-place UPDATE to prevent DuckDB UpdateSegment<string_t> segfaults.
            db.execute(
                f"CREATE OR REPLACE {kind} {quote(t)} AS "
                f"SELECT {', '.join(selects)} FROM {quote(t)} AS __sp_src {' '.join(joins)}{order}"
            )
    finally:
        db.execute("DROP TABLE IF EXISTS _sp_spell")
    return changed


def canon_staff(db, tables):
    """Canonicalize prefixed staff titles ('a Đạt', 'A.Đạt' -> 'Đạt') via safe table rebuild (no in-place UPDATE)."""
    rows_to_map = []
    target_cols = defaultdict(set)
    for t in tables:
        if t == "calendar" or t.endswith("__excluded"):
            continue
        for col, typ, *_ in db.execute(f"DESCRIBE {quote(t)}").fetchall():
            if typ != "VARCHAR" or col.startswith("_") or not re.search(STAFF_COL, ckey(col)):
                continue
            vals = [v for (v,) in db.execute(f"SELECT DISTINCT {quote(col)} FROM {quote(t)} WHERE {quote(col)} IS NOT NULL ORDER BY 1").fetchall()]
            bare = defaultdict(list)
            for v in vals:
                bare[spelling_key(v)].append(v)
            for v in vals:
                m = STAFF_TITLE.match(v)
                if not m:
                    continue
                candidates = bare.get(spelling_key(m.group(1)), [])
                if len(candidates) == 1 and candidates[0] != v:
                    rows_to_map.append((t, col, v, candidates[0]))
                    target_cols[t].add(col)

    if not rows_to_map:
        return 0

    db.register(
        "_ms",
        pd.DataFrame(rows_to_map, columns=["tbl", "col", "v", "c"]),
    )
    try:
        db.execute("CREATE OR REPLACE TEMP TABLE _sp_staff AS SELECT * FROM _ms")
    finally:
        db.unregister("_ms")

    changed = 0
    try:
        temp_tables = {r[0] for r in db.execute("SELECT table_name FROM duckdb_tables() WHERE temporary").fetchall()}
        for t, rep_cols in target_cols.items():
            table_changed = 0
            for col in rep_cols:
                table_changed += db.execute(
                    f"SELECT count(*) FROM {quote(t)} x JOIN _sp_staff m "
                    f"ON m.tbl = ? AND m.col = ? AND x.{quote(col)} = m.v",
                    [t, col],
                ).fetchone()[0]
            if not table_changed:
                continue
            changed += table_changed
            all_cols = [r[0] for r in db.execute(f"DESCRIBE {quote(t)}").fetchall()]
            joins, selects = [], []
            t_lit = t.replace("'", "''")
            for idx, col in enumerate(all_cols):
                qc = quote(col)
                if col in rep_cols:
                    alias = f"__st_{idx}"
                    c_lit = col.replace("'", "''")
                    joins.append(
                        f"LEFT JOIN _sp_staff AS {alias} "
                        f"ON {alias}.tbl = '{t_lit}' AND {alias}.col = '{c_lit}' AND __sp_src.{qc} = {alias}.v"
                    )
                    selects.append(f"coalesce({alias}.c, __sp_src.{qc}) AS {qc}")
                else:
                    selects.append(f"__sp_src.{qc}")
            order = "" if any(c.lower() == "rowid" for c in all_cols) else " ORDER BY __sp_src.rowid"
            kind = "TEMP TABLE" if t in temp_tables else "TABLE"
            # Rebuild table cleanly to avoid DuckDB 2.0 UpdateSegment<string_t> crashes.
            db.execute(
                f"CREATE OR REPLACE {kind} {quote(t)} AS "
                f"SELECT {', '.join(selects)} FROM {quote(t)} AS __sp_src {' '.join(joins)}{order}"
            )
    finally:
        db.execute("DROP TABLE IF EXISTS _sp_staff")
    return changed


def detect_order_level_columns(db, table, *, min_repeated_orders=20):
    """Detect numeric columns holding one constant value per order repeated on every line of the order."""
    cs = [(r[0], r[1]) for r in db.execute(f"DESCRIBE {quote(table)}").fetchall()]
    ids = sorted((c for c, _ in cs if re.search(ORDER_ID, ckey(c))), key=lambda c: ckey(c) == "stt")
    if not ids:
        return []
    oid = quote(ids[0])
    rows, orders = db.execute(f"SELECT count(*), count(DISTINCT {oid}) FROM {quote(table)}").fetchone()
    if not orders or rows < 1.2 * orders:
        return []
    out, varies = [], False
    for c, typ in cs:
        if c in ids or c.startswith("_") or not typ.startswith(("DOUBLE", "BIGINT", "INTEGER", "DECIMAL", "FLOAT", "HUGEINT", "SMALLINT")):
            continue
        rep, same = db.execute(
            f"""SELECT count(*), count(*) FILTER (WHERE nd = 1) FROM (
                SELECT count(DISTINCT {quote(c)}) AS nd FROM {quote(table)}
                GROUP BY {oid} HAVING count({quote(c)}) >= 2 AND max(abs({quote(c)})) > 0
            )"""
        ).fetchone()
        if rep >= min_repeated_orders and same >= 0.99 * rep:
            out.append(c)
        varies |= (rep >= min_repeated_orders and same < 0.5 * rep)
    return out if varies else []


order_level = detect_order_level_columns


def _stringify_excluded(excluded_df):
    out = excluded_df.copy()
    for col in out.columns:
        if col == "__source_row":
            out[col] = pd.Series(pd.to_numeric(out[col], errors="coerce"), index=out.index).astype("Int64")
        else:
            out[col] = out[col].map(lambda v: None if v is None or (isinstance(v, float) and pd.isna(v)) or v is pd.NA else str(v)).astype(object)
    return out


def load_business(root, business, canon=False):
    """Load all tables of a business folder into in-memory DuckDB with non-destructive provenance."""
    root = Path(root)
    folder = root / "data" / business
    if not folder.is_dir():
        raise FileNotFoundError(folder)
    db = duckdb.connect(":memory:")
    tables = {}
    groups = defaultdict(list)
    excluded_tables = {}
    ingest_stats = {}
    calendar = root / "calendar.csv"
    used = {"calendar"} if calendar.exists() else set()
    for f in sorted(folder.rglob("*")):
        if not f.is_file() or f.name.startswith("~$"):
            continue
        for name, sheet, rows in read_rows(f):
            indexed = [(i + 1, r) for i, r in enumerate(rows) if any(v is not None and str(v).strip() for v in r)]
            if len(indexed) < 2:
                continue
            year = re.search(r"20\d{2}", str(sheet or "")) or re.search(r"20\d{2}", f.stem)
            df = fix_header([r for _, r in indexed], row_numbers=[rn for rn, _ in indexed])
            # Group on source columns before prepare adds optional derived/provenance columns.
            columns = tuple(c for c in df.columns if not str(c).startswith("__"))
            df["__source_file"] = f.name
            df["__source_sheet"] = sheet if sheet is not None else ""
            df, excluded_df = prepare(df, int(year.group()) if year else None, return_excluded=True)
            if df.empty:
                continue
            if sheet is not None:
                df["_sheet"] = sheet
            base = norm(name) or "table"
            table = available_name(base, used)
            db.register("_src", df)
            db.execute(f"CREATE TABLE {quote(table)} AS SELECT * FROM _src")
            db.unregister("_src")
            tables[table] = f.name + (f"#{sheet}" if sheet else "")
            if not excluded_df.empty:
                excl_name = f"{table}__excluded"
                excl_safe = _stringify_excluded(excluded_df)
                db.register("_excl", excl_safe)
                db.execute(f"CREATE TABLE {quote(excl_name)} AS SELECT * FROM _excl")
                db.unregister("_excl")
                reasons = {str(k): int(v) for k, v in excluded_df["__excluded_reason"].value_counts().items()}
                excluded_tables[excl_name] = {
                    "source_table": table,
                    "rows": int(len(excluded_df)),
                    "reasons": reasons,
                }
            stats = dict(df.attrs.get("ingest_stats") or {})
            if stats.get("continuation_filled_rows") or stats.get("excluded_counts"):
                ingest_stats[table] = stats
            member = sheet if sheet is not None else name if name != f.stem else ""
            key = (f.parent, f.suffix.lower(), source_series(f.stem), source_series(member), columns)
            groups[key].append((table, base))
    if not tables:
        raise ValueError(f"No usable tables: {folder}")
    if canon:
        canon_spellings(db, list(tables))
        canon_staff(db, list(tables))
    if calendar.exists():
        db.execute("CREATE TABLE calendar AS SELECT * FROM read_csv_auto(?, header=true)", [str(calendar)])
        tables["calendar"] = "calendar.csv"

    hidden = set()
    view_info, fallback_views = [], {}
    for members in groups.values():
        if len(members) < 2:
            continue
        names = [table for table, _ in members]
        base = members[0][1]
        view = available_name((union_key(base) or base) + "_all", used)
        sources = [tables[n] for n in names]
        parts = []
        for name, source in zip(names, sources):
            literal = source.replace("'", "''")
            parts.append(f"SELECT *, '{literal}' AS _source FROM {quote(name)}")
        try:
            db.execute(f"CREATE VIEW {quote(view)} AS " + " UNION ALL BY NAME ".join(parts))
            view_info.append(profile(db, view, f"UNION of {len(names)} tables: " + ", ".join(sources)))
        except duckdb.Error as e:
            print(f"[view fallback] {business}: {view}, using source tables {', '.join(names)}: {e}", flush=True)
            fallback_views[view] = names
            continue
        hidden.update(names)

    info = [profile(db, n, tables[n]) for n in tables if n not in hidden] + view_info
    for t in info:
        if t["name"] != "calendar":
            lv = detect_order_level_columns(db, t["name"])
            if lv:
                t["order_level"] = lv

    readme = "\n\n".join(p.read_text(encoding="utf-8-sig") for p in sorted(folder.rglob("*.md")))
    meta = {"tables": info, "readme": readme}
    if fallback_views:
        meta["fallback_views"] = fallback_views
    if excluded_tables:
        meta["excluded_tables"] = excluded_tables
    if ingest_stats:
        meta["ingest_stats"] = ingest_stats
    return db, meta


def _extract_capitalized_last_words(question: str) -> set[str]:
    """O(n) replacement for nested capitalized-phrase regex (prevents polynomial ReDoS)."""
    out: set[str] = set()
    run: list[str] = []

    def _flush() -> None:
        if len(run) >= 2:
            last = run[-1]
            if len(last) >= 2:
                out.add(norm(last))
        run.clear()

    for raw_tok in str(question or "").split():
        tok = raw_tok.strip(".,;:!?()[]{}\"'`“”‘’/\\")
        if tok and (tok[0].isupper() or tok[0] == "Đ"):
            run.append(tok)
        else:
            _flush()
    _flush()
    return out


def entity_hits(db, meta, question, limit=12):
    """Exact values of text columns whose words appear in the question (product/customer names, statuses)."""
    q = norm(question)
    qw = set(q.split("_"))
    q_nums = set(re.findall(r"\d+", q))
    cap_lasts = _extract_capitalized_last_words(question)
    hits, pfx_counts = [], defaultdict(int)
    for t in meta["tables"]:
        for col, typ, d, _ in t["columns"]:
            if col.startswith("_") or typ != "VARCHAR" or not d or d > 20000:
                continue
            is_worker = bool(re.search(r"(?:^|_)(?:tho|nhan_vien|ky_thuat|ktv)(?:_|$)", ckey(col)))
            for (v,) in db.execute(f"SELECT DISTINCT {quote(col)} FROM {quote(t['name'])} WHERE {quote(col)} IS NOT NULL ORDER BY 1").fetchall():
                nv = norm(v)
                if len(nv) < 2 or nv.isdigit():
                    continue
                vw = nv.split("_")
                w = set(vw)
                v_nums = set(re.findall(r"\d+", nv))
                if len(nv) >= 3 and ("_" + nv + "_") in ("_" + q + "_"):
                    hits.append((3, len(nv), t["name"], col, v))
                elif len(nv) >= 3 and len(w) >= 2 and len(w & qw) / len(w) >= 0.75 and (not v_nums or v_nums <= q_nums):
                    hits.append((2, len(nv), t["name"], col, v))
                elif is_worker and cap_lasts and len(vw) <= 2 and vw[-1] in cap_lasts:
                    hits.append((2, len(nv), t["name"], col, v))
                elif len(vw) >= 3:
                    for k in range(len(vw) - 1, 1, -1):
                        if any(re.fullmatch(r"\d{1,2}", tok) and tok not in q_nums for tok in vw[k : k + 2]):
                            continue
                        pfx = "_".join(vw[:k])
                        if len(pfx) >= 6 and ("_" + pfx + "_") in ("_" + q + "_"):
                            if pfx_counts[t["name"], col, pfx] < 4:
                                pfx_counts[t["name"], col, pfx] += 1
                                hits.append((1, len(pfx), t["name"], col, v))
                            break
    hits.sort(reverse=True)
    return [f"{quote(t)}.{quote(c)} = '{str(v).replace(chr(39), chr(39) * 2)}'" for _, _, t, c, v in hits[:limit]]


def schema_text(meta):
    """Default schema text formatter (full fidelity up to 24,000 chars, adaptive compaction above)."""
    schema = compact_schema_text(meta, max_chars=24000, max_distinct=25)
    notes = []
    for t in meta.get("tables", []):
        if all_rows := t.get("all_rows"):
            hdr = ", ".join(json.dumps(c, ensure_ascii=False) for c in all_rows[0])
            body = "; ".join(json.dumps(r, ensure_ascii=False, default=str) for r in all_rows[1:])
            notes.append(f'-- {quote(t["name"])} all {len(all_rows) - 1} rows ({hdr}): {body}')
        if ol := t.get("order_level"):
            notes.append(
                f'-- {quote(t["name"])} ORDER-LEVEL: {", ".join(quote(c) for c in ol)} hold ONE value per order, '
                "repeated on every line of the order: take it once per order_id before summing or averaging, never SUM over lines"
            )
    if notes:
        schema += "\n\n" + "\n".join(notes)
    if groups := meta.get("fallback_views"):
        schema += "\n\nSOURCE TABLE GROUPS: Read every relevant table in a group when answering across periods."
        for view, names in groups.items():
            schema += f"\n{view} is unavailable. Use: " + ", ".join(map(quote, names))
    return schema


def sandbox_db(db, label="shop", meta=None, memory_limit="6GB", max_temp_directory_size="4GB"):
    """Assign an isolated temp directory before locking down external access."""
    tmp_dir = tempfile.mkdtemp(prefix=f"duckdb_{norm(label) or 'shop'}_")
    atexit.register(shutil.rmtree, tmp_dir, ignore_errors=True)
    esc = tmp_dir.replace("'", "''")
    db.execute(f"SET temp_directory = '{esc}'")
    db.execute(f"SET memory_limit = '{memory_limit}'")
    db.execute(f"SET max_temp_directory_size = '{max_temp_directory_size}'")
    db.execute("SET enable_external_access = false")
    if meta is not None:
        meta["_tmp_dir"] = tmp_dir
    return tmp_dir


def cleanup_db(db, meta=None):
    """Close a DuckDB connection and remove its isolated temp directory."""
    try:
        if db is not None:
            db.close()
    finally:
        tmp_dir = meta.pop("_tmp_dir", None) if isinstance(meta, dict) else None
        if tmp_dir:
            shutil.rmtree(tmp_dir, ignore_errors=True)
