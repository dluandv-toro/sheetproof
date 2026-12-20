"""Zero-LLM deterministic trap scanner for raw ingested sheets and canonical views."""
from __future__ import annotations

import re
import unicodedata
from typing import Any

from . import ingest, views
from .contracts import TrapWarning
from .utils import ckey, norm, quote

_PROD_COL = re.compile(
    r"(?:^|_)(?:ten_)?(?:sp|san_pham|hang|hang_hoa|hang_ban|mat_hang|mon|thuoc|product(?:_name)?|item)(?:_|$)"
)
_PROD_COL_EXACT = re.compile(
    r"(?:^|_)(?:san_pham|mat_hang|ten_sp|ten_hang|hang_ban|hang_hoa|ten_mon|ten_thuoc|product(?:_name)?|item)(?:_|$)"
)
_NON_PROD_COL = re.compile(
    r"(?:^|_)(?:khach|khach_hang|customer|nguoi_mua|cua_hang|chi_nhanh|"
    r"nha_cung_cap|ncc|nha_sx|hang_sx|nha_van_chuyen|dvvc|kenh|channel|"
    r"dia_chi|address|nhan_vien|staff|cashier|ghi_chu|note|trang_thai|"
    r"status|thanh_toan|payment|phuong_thuc|ngan_hang|bank|hinh_thuc)(?:_|$)"
)


def _select_prod_cols(data_cols: list[tuple[str, str]]) -> list[str]:
    """Select likely product-name VARCHAR columns, excluding customer/store/channel false-positives."""
    candidates: list[str] = []
    for col, ty in data_cols:
        if ty != "VARCHAR":
            continue
        k = ckey(col)
        if _NON_PROD_COL.search(k):
            continue
        if _PROD_COL.search(k):
            candidates.append(col)
    candidates.sort(key=lambda c: 0 if _PROD_COL_EXACT.search(ckey(c)) else 1)
    return candidates
_QTY_COL = re.compile(r"(?:^|_)(?:so_luong|sl|sluong|slg|qty|quantity)(?:_|$)")
_AMT_COL = re.compile(r"(?:^|_)(?:thanh_tien|tien|doanh_thu|amount|tong_tien|revenue)(?:_|$)")
_UNIT_COL = re.compile(r"(?:^|_)(?:dvt|don_vi|don_vi_tinh|unit|dv)(?:_|$)")
_EXCLUDED_REASONS_NOISE = ("total_row", "footer_note", "repeated_header", "shape_outlier")

_ADJUST_LABEL_RE = re.compile(
    r"(?i)^\s*(?:voucher|chiết khấu|chiet khau|giảm giá|giam gia|phí ship|phi ship|"
    r"phí giao hàng|phi giao hang|dùng\s+\d+\s+điểm|dung\s+\d+\s+diem|đổi điểm|doi diem)\b"
)
_PRICED_ADDON_RE = re.compile(
    r"\s+\+\s+.+\(\s*[0-9][0-9.,\s]*(?:đ|d|vnđ|vnd|k|nghìn|tr[0-9]*)?\s*\)\s*$",
    re.IGNORECASE,
)
_PLUS_SPLIT = re.compile(r"\s+\+\s+")
_LEADING_COUNT = re.compile(r"^\s*\d+\s*(?:x\s*)?", re.IGNORECASE)
_COMPLETED_STATUS = re.compile(
    r"(?:^|_)(?:hoan_thanh|hoan_tat|da_giao|thanh_cong|da_thanh_toan|completed|complete|done|paid|ok)(?:_|$)"
)
_RAW_STATUS_WORD = re.compile(
    r"(?i)(?:h[uủ]y|hu[ỷy]|hoàn|hoan|trả|tra hang|đổi trả|doi tra|không giao|khong giao|returned|cancel)"
)

_NUMERIC_TYPES = ("DOUBLE", "BIGINT", "INTEGER", "DECIMAL", "FLOAT", "HUGEINT", "SMALLINT")


def _combo_key(value: Any) -> str:
    s = unicodedata.normalize("NFD", str(value).lower().replace("đ", "d"))
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]", "", s)


def _describe_cols(db, table: str) -> list[tuple[str, str]]:
    return [(r[0], r[1].upper()) for r in db.execute(f"DESCRIBE {quote(table)}").fetchall()]


def _existing_tables(db) -> set[str]:
    return {
        r[0]
        for r in db.execute(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'main'"
        ).fetchall()
    }


def _raw_table_names(db, meta: dict[str, Any] | None) -> list[str]:
    existing = _existing_tables(db)
    names: list[str] = []
    if meta and meta.get("tables"):
        for t in meta["tables"]:
            name = t.get("name", "")
            if (
                name in existing
                and name != "calendar"
                and not name.startswith(("v_", "_cand_", "_"))
                and not name.endswith("__excluded")
            ):
                names.append(name)
    else:
        for name in sorted(existing):
            if (
                name != "calendar"
                and not name.startswith(("v_", "_cand_", "_"))
                and not name.endswith("__excluded")
            ):
                names.append(name)
    return names


def _fetch_sample_dicts(db, table: str, cols: list[str], where_sql: str = "", params: list[Any] | None = None, limit: int = 3) -> list[dict[str, Any]]:
    if not cols:
        return []
    sel = ", ".join(quote(c) for c in cols)
    sql = f"SELECT {sel} FROM {quote(table)}"
    if where_sql:
        sql += f" WHERE {where_sql}"
    sql += f" LIMIT {int(limit)}"
    rows = db.execute(sql, params or []).fetchall()
    return [dict(zip(cols, r)) for r in rows]


def _fetch_excluded_sample_dicts(
    db,
    table: str,
    prov_cols: list[str],
    data_cols: list[str],
    where_sql: str = "",
    params: list[Any] | None = None,
    limit: int = 3,
    max_data_cols: int = 4,
) -> list[dict[str, Any]]:
    all_cols = prov_cols + data_cols
    if not all_cols:
        return []
    sel = ", ".join(quote(c) for c in all_cols)
    sql = f"SELECT {sel} FROM {quote(table)}"
    if where_sql:
        sql += f" WHERE {where_sql}"
    sql += f" LIMIT {int(limit)}"
    rows = db.execute(sql, params or []).fetchall()
    samples: list[dict[str, Any]] = []
    n_prov = len(prov_cols)
    for r in rows:
        item = {col: r[i] for i, col in enumerate(prov_cols)}
        non_empty = [
            (col, r[n_prov + j])
            for j, col in enumerate(data_cols)
            if r[n_prov + j] is not None and str(r[n_prov + j]).strip() != ""
        ]
        if non_empty:
            for col, val in non_empty[:max_data_cols]:
                item[col] = val
        else:
            for j, col in enumerate(data_cols[: min(3, len(data_cols))]):
                item[col] = r[n_prov + j]
        samples.append(item)
    return samples


def scan_raw_traps(db, meta: dict[str, Any] | None = None) -> list[TrapWarning]:
    """Deterministically scan ingested raw tables & __excluded tables for spreadsheet data traps."""
    meta = meta or {}
    warnings: list[TrapWarning] = []
    existing = _existing_tables(db)
    raw_tables = _raw_table_names(db, meta)
    meta_by_name = {t.get("name"): t for t in meta.get("tables", []) if t.get("name")}

    # 1 & 2. Excluded summary/noise rows and duplicate export rows from *__excluded
    excluded_tables = sorted(name for name in existing if name.endswith("__excluded"))
    for excl_table in excluded_tables:
        base_table = excl_table[: -len("__excluded")]
        cols = [c for c, _ in _describe_cols(db, excl_table)]
        if "__excluded_reason" not in cols:
            continue
        prov_cols = [c for c in ("__source_file", "__source_sheet", "__source_row", "__excluded_reason") if c in cols]
        data_cols = [c for c in cols if not c.startswith("_")]

        placeholders = ", ".join("?" for _ in _EXCLUDED_REASONS_NOISE)
        noise_cnt = db.execute(
            f'SELECT count(*) FROM {quote(excl_table)} WHERE "__excluded_reason" IN ({placeholders})',
            list(_EXCLUDED_REASONS_NOISE),
        ).fetchone()[0]
        if noise_cnt:
            samples = _fetch_excluded_sample_dicts(
                db,
                excl_table,
                prov_cols,
                data_cols,
                f'"__excluded_reason" IN ({placeholders})',
                list(_EXCLUDED_REASONS_NOISE),
            )
            warnings.append(
                TrapWarning(
                    code="EXCLUDED_SUMMARY_ROWS",
                    severity="warning",
                    scope="workspace",
                    table=base_table,
                    title=f"Đã tách {noise_cnt} dòng tổng cộng / tiêu đề lặp / footer sang {excl_table}",
                    detail=(
                        f"Phát hiện {noise_cnt} dòng không phải dòng giao dịch (tổng cộng, tiêu đề lặp, footer, sai cấu trúc) "
                        f"và đã tách phi phá hủy sang bảng {excl_table} (còn nguyên vết nguồn)."
                    ),
                    affected_rows=int(noise_cnt),
                    sample_rows=samples,
                )
            )

        dup_cnt = db.execute(
            f"""SELECT count(*) FROM {quote(excl_table)} WHERE "__excluded_reason" = 'duplicate_export_row'"""
        ).fetchone()[0]
        if dup_cnt:
            samples = _fetch_excluded_sample_dicts(
                db,
                excl_table,
                prov_cols,
                data_cols,
                '"__excluded_reason" = \'duplicate_export_row\'',
            )
            warnings.append(
                TrapWarning(
                    code="DUPLICATE_EXPORT_ROWS",
                    severity="warning",
                    scope="workspace",
                    table=base_table,
                    title=f"Phát hiện {dup_cnt} dòng trùng lặp y hệt trong cùng mã đơn",
                    detail=(
                        f"{dup_cnt} dòng xuất bị lặp hoàn toàn trong cùng mã đơn đã được tách sang {excl_table} "
                        "để tránh tính trùng doanh thu / số lượng."
                    ),
                    affected_rows=int(dup_cnt),
                    sample_rows=samples,
                )
            )

    # Check direct DuckDB tables (not run through prepare) for exact duplicate rows on non-_ columns
    for tname in raw_tables:
        if f"{tname}__excluded" in existing:
            continue
        cols_info = _describe_cols(db, tname)
        data_cols = [c for c, _ in cols_info if not c.startswith("_")]
        oid_cols = [c for c in data_cols if re.search(ingest.ORDER_ID, ckey(c))]
        if not oid_cols or not data_cols:
            continue
        sel_cols = ", ".join(quote(c) for c in data_cols)
        total_rows = db.execute(f"SELECT count(*) FROM {quote(tname)}").fetchone()[0]
        distinct_rows = db.execute(f"SELECT count(*) FROM (SELECT DISTINCT {sel_cols} FROM {quote(tname)})").fetchone()[0]
        dup_direct = int(total_rows - distinct_rows)
        if dup_direct > 0:
            warnings.append(
                TrapWarning(
                    code="DUPLICATE_EXPORT_ROWS",
                    severity="warning",
                    scope="workspace",
                    table=tname,
                    title=f"Phát hiện {dup_direct} dòng trùng lặp hoàn toàn trong {tname}",
                    detail=f"Bảng {tname} có {dup_direct} dòng lặp y hệt trên các cột dữ liệu.",
                    affected_rows=dup_direct,
                    sample_rows=[],
                )
            )

    # 3..8 Per-table scans on raw tables
    ingest_stats = meta.get("ingest_stats") or {}
    for tname in raw_tables:
        cols_info = _describe_cols(db, tname)
        data_cols = [(c, ty) for c, ty in cols_info if not c.startswith("_")]
        n_rows = db.execute(f"SELECT count(*) FROM {quote(tname)}").fetchone()[0]
        if not n_rows:
            continue

        # 7. Continuation blank fill warning (if provenance stats recorded it)
        filled_rows = int((ingest_stats.get(tname) or {}).get("continuation_filled_rows", 0))
        if filled_rows > 0:
            warnings.append(
                TrapWarning(
                    code="CONTINUATION_BLANK_FILL",
                    severity="info",
                    scope="workspace",
                    table=tname,
                    title=f"Đã điền tiếp {filled_rows} dòng nối tiếp bị để trống ô cấp đơn",
                    detail=(
                        f"Bảng {tname} có {filled_rows} dòng hàng kế tiếp của đơn gộp bị để trống mã/ngày/khách hàng "
                        "và đã được kế thừa từ dòng đầu đơn."
                    ),
                    affected_rows=filled_rows,
                )
            )

        # 3. Order-level repeated numeric columns
        t_meta = meta_by_name.get(tname) or {}
        ol_cols = list(t_meta.get("order_level") or [])
        if not ol_cols:
            ol_cols = ingest.detect_order_level_columns(db, tname)
        oid_cols = sorted((c for c, _ in data_cols if re.search(ingest.ORDER_ID, ckey(c))), key=lambda c: ckey(c) == "stt")
        if ol_cols and oid_cols:
            oid = oid_cols[0]
            for ol_col in ol_cols:
                rep_rows = db.execute(
                    f"""SELECT coalesce(sum(cnt), 0) FROM (
                        SELECT count(*) AS cnt FROM {quote(tname)}
                        WHERE {quote(ol_col)} IS NOT NULL
                        GROUP BY {quote(oid)} HAVING count(*) >= 2
                    )"""
                ).fetchone()[0]
                samples = _fetch_sample_dicts(
                    db,
                    tname,
                    [oid, ol_col],
                    f"{quote(oid)} IN (SELECT {quote(oid)} FROM {quote(tname)} GROUP BY 1 HAVING count(*) >= 2 LIMIT 2)",
                )
                warnings.append(
                    TrapWarning(
                        code="ORDER_LEVEL_REPEAT",
                        severity="high",
                        scope="workspace",
                        table=tname,
                        column=ol_col,
                        title=f"Cột tiền cấp đơn '{ol_col}' bị lặp trên từng dòng hàng",
                        detail=(
                            f"Cột '{ol_col}' giữ 1 giá trị cho cả đơn nhưng lặp lại trên các dòng con "
                            f"({rep_rows} dòng thuộc đơn nhiều dòng). Không được SUM trực tiếp qua từng dòng hàng."
                        ),
                        affected_rows=int(rep_rows),
                        sample_rows=samples,
                    )
                )

        # 4. Non-item adjust lines (explicit voucher/discount/ship labels OR structural non-item lines)
        adj_hits = 0
        adj_col = None
        adj_samples: list[dict[str, Any]] = []
        vcols_prod_note = [
            c for c, ty in data_cols
            if ty == "VARCHAR" and (_PROD_COL.search(ckey(c)) or re.search(ingest.NOTE_COL, ckey(c)))
        ]
        for vc in vcols_prod_note:
            cnt = db.execute(
                f"SELECT count(*) FROM {quote(tname)} WHERE {quote(vc)} IS NOT NULL "
                f"AND regexp_matches(lower(trim({quote(vc)})), "
                f"'^(voucher|chiết khấu|chiet khau|giảm giá|giam gia|phí ship|phi ship|phí giao hàng|phi giao hang|dùng [0-9]+ điểm|dung [0-9]+ diem|đổi điểm|doi diem)\\b')"
            ).fetchone()[0]
            if cnt > adj_hits:
                adj_hits = int(cnt)
                adj_col = vc
                adj_samples = _fetch_sample_dicts(
                    db,
                    tname,
                    [vc],
                    f"{quote(vc)} IS NOT NULL AND regexp_matches(lower(trim({quote(vc)})), "
                    f"'^(voucher|chiết khấu|chiet khau|giảm giá|giam gia|phí ship|phi ship|phí giao hàng|phi giao hang|dùng [0-9]+ điểm|dung [0-9]+ diem|đổi điểm|doi diem)\\b')",
                )

        struct_hits = 0
        if n_rows >= 20:
            num_cols = [
                c for c, ty in data_cols
                if ty.startswith(_NUMERIC_TYPES) and not ingest.ID_LIKE_COL.search(ckey(c))
            ]
            usual = []
            for c in num_cols:
                fill_rate = db.execute(f"SELECT avg(CAST({quote(c)} IS NOT NULL AS INT)) FROM {quote(tname)}").fetchone()[0] or 0
                if fill_rate >= 0.5:
                    usual.append(c)
            if len(usual) >= 3:
                null_sum = " + ".join(f"CAST({quote(c)} IS NULL AS INT)" for c in usual)
                struct_hits = int(
                    db.execute(
                        f"SELECT count(*) FROM {quote(tname)} WHERE ({null_sum}) >= 2 AND ({null_sum}) < {len(usual)}"
                    ).fetchone()[0]
                )
                if not (struct_hits >= 3 and struct_hits >= 0.01 * n_rows):
                    struct_hits = 0

        if adj_hits > 0 or struct_hits > 0:
            total_adj = max(adj_hits, struct_hits)
            warnings.append(
                TrapWarning(
                    code="NON_ITEM_ADJUST_LINES",
                    severity="warning",
                    scope="workspace",
                    table=tname,
                    column=adj_col,
                    title=f"Phát hiện {total_adj} dòng voucher / chiết khấu / phí không phải sản phẩm",
                    detail=(
                        f"Bảng {tname} chứa {total_adj} dòng điều chỉnh (voucher, giảm giá, phí ship, điểm thưởng hoặc thiếu cột số lượng/đơn giá). "
                        "Cần tách line_kind='adjust' theo rulebook khi tính doanh thu."
                    ),
                    affected_rows=int(total_adj),
                    sample_rows=adj_samples,
                )
            )

        # 5. Mixed unit price spread (3x P95/P05 gap)
        prod_cols = _select_prod_cols(data_cols)
        qty_cols = [c for c, ty in data_cols if ty.startswith(_NUMERIC_TYPES) and _QTY_COL.search(ckey(c))]
        amt_cols = [
            c for c, ty in data_cols
            if ty.startswith(_NUMERIC_TYPES) and _AMT_COL.search(ckey(c)) and not re.search(r"(^|_)don_gia($|_)", ckey(c))
        ]
        unit_cols = [c for c, ty in data_cols if ty == "VARCHAR" and _UNIT_COL.search(ckey(c))]
        if prod_cols and qty_cols and amt_cols:
            pc, qc, ac = prod_cols[0], qty_cols[0], amt_cols[0]
            bad_items = db.execute(
                f"""SELECT {quote(pc)}, count(*), quantile_cont(pr, 0.95) / NULLIF(quantile_cont(pr, 0.05), 0) AS ratio
                    FROM (
                        SELECT {quote(pc)}, TRY_CAST({quote(ac)} AS DOUBLE) / TRY_CAST({quote(qc)} AS DOUBLE) AS pr
                        FROM {quote(tname)}
                        WHERE {quote(pc)} IS NOT NULL AND TRY_CAST({quote(qc)} AS DOUBLE) > 0 AND TRY_CAST({quote(ac)} AS DOUBLE) > 0
                    )
                    GROUP BY 1
                    HAVING count(*) >= 10 AND quantile_cont(pr, 0.95) > 3 * quantile_cont(pr, 0.05)
                    ORDER BY count(*) DESC"""
            ).fetchall()
            unit_gap_items = []
            if len(bad_items) == 1 and unit_cols:
                uc = unit_cols[0]
                unit_gap_items = db.execute(
                    f"""WITH t AS (
                        SELECT {quote(pc)} AS p, lower(trim({quote(uc)})) AS u,
                               median(TRY_CAST({quote(ac)} AS DOUBLE) / TRY_CAST({quote(qc)} AS DOUBLE)) AS mp
                        FROM {quote(tname)}
                        WHERE {quote(pc)} IS NOT NULL AND {quote(uc)} IS NOT NULL
                          AND TRY_CAST({quote(qc)} AS DOUBLE) > 0 AND TRY_CAST({quote(ac)} AS DOUBLE) > 0
                        GROUP BY 1, 2 HAVING count(*) >= 3
                    )
                    SELECT p, max(mp) / NULLIF(min(mp), 0) AS r FROM t GROUP BY 1 HAVING count(*) >= 2 AND max(mp) >= 2.0 * min(mp)"""
                ).fetchall()
            if len(bad_items) >= 2 or (len(bad_items) == 1 and unit_gap_items):
                warnings.append(
                    TrapWarning(
                        code="MIXED_UNIT_PRICE_SPREAD",
                        severity="high",
                        scope="workspace",
                        table=tname,
                        column=qc,
                        title=f"Lệch đơn vị tính trên {len(bad_items)} mặt hàng (đơn giá lệch >3x)",
                        detail=(
                            f"Trong {tname}, ít nhất {len(bad_items)} sản phẩm (vd: '{bad_items[0][0]}') có đơn giá "
                            f"amount/qty ở phân vị 95 cao gấp >3x phân vị 5. Cần quy đổi về 1 đơn vị cơ bản."
                        ),
                        affected_rows=int(sum(r[1] for r in bad_items)),
                        sample_rows=[
                            {"product": r[0], "lines": int(r[1]), "p95_p05_ratio": round(float(r[2]), 2)}
                            for r in bad_items[:3]
                        ],
                    )
                )

        # 6. Inline priced add-ons OR combo lists joined by " + "
        for pc in prod_cols:
            vals_plus = [
                r[0]
                for r in db.execute(
                    f"SELECT {quote(pc)} FROM {quote(tname)} WHERE {quote(pc)} IS NOT NULL AND strpos({quote(pc)}, ' + ') > 0"
                ).fetchall()
            ]
            if not vals_plus:
                continue
            addon_examples = [v for v in vals_plus if _PRICED_ADDON_RE.search(v)]
            addon_count = len(addon_examples)
            combo_examples: list[str] = []
            combo_count = 0
            plain_plus = [v for v in vals_plus if not _PRICED_ADDON_RE.search(v)]
            if len(plain_plus) >= 3:
                alone_rows = db.execute(
                    f"SELECT DISTINCT {quote(pc)} FROM {quote(tname)} WHERE {quote(pc)} IS NOT NULL AND strpos({quote(pc)}, ' + ') = 0"
                ).fetchall()
                alone_keys = {_combo_key(r[0]) for r in alone_rows if r[0]}
                if alone_keys:
                    for v in plain_plus:
                        parts = [p.strip() for p in _PLUS_SPLIT.split(v)]
                        if len(parts) < 2:
                            continue
                        ok = True
                        for part in parts:
                            stripped = _LEADING_COUNT.sub("", part).strip()
                            if _combo_key(stripped) not in alone_keys:
                                ok = False
                                break
                        if ok:
                            combo_count += 1
                            if len(combo_examples) < 3:
                                combo_examples.append(v)
            if addon_count >= 1 or combo_count >= 3:
                affected = addon_count + (combo_count if combo_count >= 3 else 0)
                examples = addon_examples[:3] if addon_count >= 1 else combo_examples[:3]
                warnings.append(
                    TrapWarning(
                        code="INLINE_ADDON_OR_COMBO",
                        severity="info",
                        scope="workspace",
                        table=tname,
                        column=pc,
                        title=f"Phát hiện {affected} dòng gộp topping/add-on hoặc combo bằng dấu ' + '",
                        detail=(
                            f"Cột '{pc}' trong {tname} có {addon_count} dòng kèm phụ phí '(...)' và "
                            f"{combo_count if combo_count >= 3 else 0} dòng combo ghép nhiều món bán rời."
                        ),
                        affected_rows=int(affected),
                        sample_rows=[{pc: ex} for ex in examples],
                    )
                )
                break

        # 8. Behavioral status fingerprints (warn only when ambiguous labels or anomalous completed negatives exist)
        scols = [c for c, ty in data_cols if ty == "VARCHAR" and re.search(ingest.STATUS_COL, ckey(c))]
        amt_col_fp = amt_cols[0] if amt_cols else None
        date_cols_fp = [c for c, ty in data_cols if "DATE" in ty or "TIMESTAMP" in ty]
        date_col_fp = date_cols_fp[0] if date_cols_fp else None
        oid_fp = oid_cols[0] if oid_cols else None

        for sc in scols:
            d_cnt = db.execute(f"SELECT count(DISTINCT {quote(sc)}) FROM {quote(tname)} WHERE {quote(sc)} IS NOT NULL").fetchone()[0]
            if not (2 <= d_cnt <= 20):
                continue
            oid_expr = f"count(DISTINCT {quote(oid_fp)})" if oid_fp else "count(*)"
            neg_expr = (
                f"coalesce(avg(CAST(TRY_CAST({quote(amt_col_fp)} AS DOUBLE) < 0 AS DOUBLE)), 0.0)"
                if amt_col_fp
                else "0.0"
            )
            span_expr = (
                f"CAST(min({quote(date_col_fp)}) AS VARCHAR), CAST(max({quote(date_col_fp)}) AS VARCHAR)"
                if date_col_fp
                else "NULL, NULL"
            )
            fp_rows = db.execute(
                f"""SELECT {quote(sc)}, count(*), {oid_expr}, {neg_expr}, {span_expr}
                    FROM {quote(tname)}
                    WHERE {quote(sc)} IS NOT NULL
                    GROUP BY 1
                    ORDER BY count(*) DESC, 1"""
            ).fetchall()

            fingerprints: list[dict[str, Any]] = []
            ambiguous_labels: list[str] = []
            ambiguous_rows = 0
            for label, r_cnt, o_cnt, neg_share, dmin, dmax in fp_rows:
                nl = norm(label)
                if re.search(ingest.CANCELLED, nl):
                    cls = "cancelled"
                elif re.search(ingest.RETURNED, nl):
                    cls = "returned"
                elif _COMPLETED_STATUS.search(nl):
                    cls = "completed"
                else:
                    cls = "ambiguous"

                neg_f = float(neg_share or 0.0)
                if cls == "ambiguous" or (cls == "completed" and neg_f > 0.2):
                    ambiguous_labels.append(str(label))
                    ambiguous_rows += int(r_cnt)

                fingerprints.append(
                    {
                        "label": str(label),
                        "rows": int(r_cnt),
                        "orders": int(o_cnt),
                        "negative_amount_share": round(neg_f, 4),
                        "date_span": f"{dmin or '?'}..{dmax or '?'}",
                        "classification": cls,
                    }
                )

            if ambiguous_labels:
                warnings.append(
                    TrapWarning(
                        code="STATUS_FINGERPRINTS",
                        severity="warning",
                        scope="workspace",
                        table=tname,
                        column=sc,
                        title=f"Nhãn trạng thái cần đối chiếu rulebook ({len(ambiguous_labels)} nhãn mơ hồ)",
                        detail=(
                            f"Cột trạng thái '{sc}' trong {tname} có nhãn cần đối chiếu rulebook: "
                            + ", ".join(repr(x) for x in ambiguous_labels[:5])
                            + ". Hệ thống giữ nguyên dữ liệu gốc để user kiểm tra."
                        ),
                        affected_rows=ambiguous_rows,
                        sample_rows=fingerprints,
                    )
                )

    return warnings


def scan_view_traps(
    db,
    meta: dict[str, Any] | None = None,
    view_sql: str | None = None,
    as_of_date: str | None = None,
    prefix: str = "v_",
) -> list[TrapWarning]:
    """Audit canonical views (v_sales / v_orders) for semantic, temporal, or quality traps."""
    existing = _existing_tables(db)
    needed = {f"{prefix}sales_all", f"{prefix}sales", f"{prefix}orders_all", f"{prefix}orders"}
    if not needed.issubset(existing):
        return []

    warnings: list[TrapWarning] = []
    meta = meta or {}
    used_tables = views.read_tables(db, view_sql) if view_sql else _raw_table_names(db, meta)
    sql_ctx = view_sql or " ".join(f'FROM "{t}"' for t in used_tables)

    n_all, n_items = db.execute(
        f"SELECT count(*), count(*) FILTER (WHERE line_kind = 'item') FROM {prefix}sales_all"
    ).fetchone()
    if not n_all:
        return []

    # 1. Missing time of day on order_ts
    try:
        views.time_test(db, prefix, sql_ctx)
    except ValueError as exc:
        warnings.append(
            TrapWarning(
                code="VIEW_MISSING_ORDER_TIME",
                severity="warning",
                scope="view",
                table=f"{prefix}sales_all",
                column="order_ts",
                title="Cột order_ts mất giờ/phút dù bảng gốc có ghi thời gian",
                detail=str(exc),
                affected_rows=int(n_all),
            )
        )

    # 2. Raw status vs canonical view status mismatch
    raw_status_src = None
    best_raw_rows = -1
    for tname in used_tables:
        if tname not in existing:
            continue
        cols_info = _describe_cols(db, tname)
        col_names = {c for c, _ in cols_info}
        if {"_don_huy", "_don_tra"}.issubset(col_names):
            oid_cols = sorted((c for c, _ in cols_info if re.search(ingest.ORDER_ID, ckey(c))), key=lambda c: ckey(c) == "stt")
            if oid_cols:
                r_cnt = db.execute(f"SELECT count(*) FROM {quote(tname)}").fetchone()[0]
                if r_cnt > best_raw_rows:
                    best_raw_rows = r_cnt
                    oid = oid_cols[0]
                    raw_c, raw_r = db.execute(
                        f'SELECT count(DISTINCT {quote(oid)}) FILTER (WHERE "_don_huy"), '
                        f'count(DISTINCT {quote(oid)}) FILTER (WHERE "_don_tra" AND NOT "_don_huy") '
                        f"FROM {quote(tname)}"
                    ).fetchone()
                    raw_status_src = (tname, int(raw_c or 0), int(raw_r or 0))

    view_c, view_r = db.execute(
        f"SELECT count(*) FILTER (WHERE is_cancelled), count(*) FILTER (WHERE is_returned AND NOT is_cancelled) "
        f"FROM {prefix}orders_all"
    ).fetchone()
    view_c, view_r = int(view_c or 0), int(view_r or 0)

    if raw_status_src is not None and (view_c, view_r) != (raw_status_src[1], raw_status_src[2]):
        warnings.append(
            TrapWarning(
                code="VIEW_STATUS_MISMATCH",
                severity="high",
                scope="view",
                table=f"{prefix}orders_all",
                title="Lệch số đơn hủy/trả giữa view và bảng gốc",
                detail=(
                    f"{prefix}orders_all ghi nhận {view_c} hủy / {view_r} trả, trong khi bảng gốc {raw_status_src[0]} "
                    f"có {raw_status_src[1]} hủy / {raw_status_src[2]} trả."
                ),
                affected_rows=abs(view_c - raw_status_src[1]) + abs(view_r - raw_status_src[2]),
            )
        )
    elif view_c + view_r == 0:
        hits = []
        for tname in used_tables:
            if tname not in existing:
                continue
            for col, ty in _describe_cols(db, tname):
                if ty != "VARCHAR" or col.startswith("_"):
                    continue
                cnt = db.execute(
                    f"SELECT count(*) FROM {quote(tname)} WHERE {quote(col)} IS NOT NULL "
                    f"AND length({quote(col)}) < 40 AND regexp_matches({quote(col)}, ? )",
                    [_RAW_STATUS_WORD.pattern],
                ).fetchone()[0]
                if cnt:
                    hits.append((f"{tname}.{col}", int(cnt)))
        if hits:
            warnings.append(
                TrapWarning(
                    code="VIEW_STATUS_MISMATCH",
                    severity="high",
                    scope="view",
                    table=f"{prefix}orders_all",
                    title="View không ghi nhận đơn hủy/trả dù bảng gốc có từ khóa hủy/trả",
                    detail="Phát hiện từ khóa trạng thái hủy/trả ở: " + ", ".join(f"{k} ({v} dòng)" for k, v in hits[:3]),
                    affected_rows=sum(v for _, v in hits),
                )
            )

    # 3. Walk-in customer label leaked into v_orders
    walkin_sql = ", ".join(f"'{w}'" for w in views._WALKIN_EXACT)
    key_sql = ", ".join(f"'{k}'" for k in views._WALKIN_KEYS)
    wk_sample, wk_cnt = db.execute(
        f"""SELECT coalesce(any_value(customer_name), any_value(customer_key)), count(*)
            FROM {prefix}orders
            WHERE lower(trim(customer_name)) IN ({walkin_sql}) OR customer_key IN ({key_sql})"""
    ).fetchone()
    if wk_cnt:
        warnings.append(
            TrapWarning(
                code="VIEW_WALKIN_LEAK",
                severity="high",
                scope="view",
                table=f"{prefix}orders",
                column="customer_name",
                title=f"Nhãn khách lẻ '{wk_sample}' bị lọt vào danh sách khách hàng",
                detail=f"Có {wk_cnt} đơn hợp lệ trong {prefix}orders mang nhãn khách lẻ thay vì NULL.",
                affected_rows=int(wk_cnt),
            )
        )
    else:
        top = db.execute(
            f"SELECT any_value(customer_name), count(*) AS n FROM {prefix}orders "
            "WHERE customer_key IS NOT NULL GROUP BY customer_key ORDER BY n DESC LIMIT 2"
        ).fetchall()
        nord = db.execute(f"SELECT count(*) FROM {prefix}orders").fetchone()[0]
        if top and nord and top[0][1] > 0.05 * nord and top[0][1] > 10 * (top[1][1] if len(top) > 1 else 0):
            warnings.append(
                TrapWarning(
                    code="VIEW_WALKIN_LEAK",
                    severity="high",
                    scope="view",
                    table=f"{prefix}orders",
                    column="customer_name",
                    title=f"Khách hàng '{top[0][0]}' chiếm bất thường {top[0][1]}/{nord} đơn (>10x khách tiếp theo)",
                    detail="Khả năng cao là nhãn khách lẻ/vãng lai chưa được chuyển thành NULL.",
                    affected_rows=int(top[0][1]),
                )
            )

    # 4. Missing staff / channel / payment dimensions when raw table records them
    for dim_col in ("staff", "channel", "payment"):
        pat = views.MISSING[dim_col]
        if db.execute(f"SELECT count({dim_col}) FROM {prefix}sales_all").fetchone()[0]:
            continue
        for tname in used_tables:
            if tname not in existing:
                continue
            found_dim = False
            for col, ty in _describe_cols(db, tname):
                if ty != "VARCHAR" or col.startswith("_") or not re.search(pat, ckey(col)):
                    continue
                if dim_col == "payment" and re.search(r"(?:^|_)(?:da|tien|so)_", ckey(col)):
                    continue
                d_val, filled, n_raw = db.execute(
                    f"SELECT count(DISTINCT {quote(col)}), count({quote(col)}), count(*) FROM {quote(tname)}"
                ).fetchone()
                if n_raw and 2 <= d_val <= 200 and filled > 0.5 * n_raw:
                    warnings.append(
                        TrapWarning(
                            code="VIEW_MISSING_DIMENSION",
                            severity="warning",
                            scope="view",
                            table=f"{prefix}sales_all",
                            column=dim_col,
                            title=f"Cột '{dim_col}' bị NULL hết trong view dù {tname}.{col} có dữ liệu",
                            detail=f"Bảng gốc {tname}.{col} có {d_val} giá trị ({filled}/{n_raw} dòng) nhưng chưa map sang {dim_col}.",
                            affected_rows=int(filled),
                        )
                    )
                    found_dim = True
                    break
            if found_dim:
                break

    # 5. Rows beyond as_of_date
    if as_of_date and str(as_of_date).strip():
        future_cnt = db.execute(
            f"SELECT count(*) FROM {prefix}sales_all WHERE order_date > TRY_CAST(? AS DATE)",
            [str(as_of_date).strip()],
        ).fetchone()[0]
        if future_cnt:
            warnings.append(
                TrapWarning(
                    code="VIEW_FUTURE_DATE_ROWS",
                    severity="high",
                    scope="view",
                    table=f"{prefix}sales_all",
                    column="order_date",
                    title=f"Có {future_cnt} dòng vượt mốc as_of_date ({as_of_date})",
                    detail=f"{prefix}sales_all chứa {future_cnt} dòng có order_date > {as_of_date}.",
                    affected_rows=int(future_cnt),
                )
            )

    # 6. Unit price spread inside valid item sales (2.5x median threshold)
    spread_rows = db.execute(
        f"""WITH s AS (
                SELECT product_name p, amount / qty pr
                FROM {prefix}sales
                WHERE qty > 0 AND amount > 0 AND product_name IS NOT NULL AND line_kind = 'item'
                  AND lower(product_name) NOT LIKE '%phí%'
            ),
            m AS (SELECT p, median(pr) md, count(*) n FROM s GROUP BY p HAVING count(*) >= 10),
            o AS (
                SELECT s.p, m.n,
                       count(*) FILTER (WHERE s.pr >= 2.5 * m.md OR s.pr <= m.md / 2.5) k,
                       round(max(s.pr) / NULLIF(min(s.pr), 0), 2) r
                FROM s JOIN m USING (p) GROUP BY s.p, m.n
            )
            SELECT p, n, k, r FROM o WHERE k >= 3 ORDER BY k DESC"""
    ).fetchall()
    if spread_rows:
        warnings.append(
            TrapWarning(
                code="VIEW_UNIT_PRICE_SPREAD",
                severity="high",
                scope="view",
                table=f"{prefix}sales",
                column="qty",
                title=f"View còn {len(spread_rows)} mặt hàng chênh giá/qty >= 2.5x",
                detail=(
                    f"Sản phẩm '{spread_rows[0][0]}' có {spread_rows[0][2]}/{spread_rows[0][1]} dòng lệch giá >= 2.5x "
                    "so với trung vị — dấu hiệu quy đổi đơn vị chưa đồng nhất."
                ),
                affected_rows=int(sum(r[2] for r in spread_rows)),
                sample_rows=[
                    {"product_name": r[0], "total_lines": int(r[1]), "outlier_lines": int(r[2]), "max_min_ratio": float(r[3])}
                    for r in spread_rows[:3]
                ],
            )
        )

    # 7. Negative or zero-amount item lines inside valid v_sales
    valid_items = db.execute(f"SELECT count(*) FROM {prefix}sales WHERE line_kind = 'item'").fetchone()[0]
    if valid_items:
        am0, neg = db.execute(
            f"""SELECT count(*) FILTER (WHERE amount IS NULL OR amount = 0),
                       count(*) FILTER (WHERE amount < 0 OR qty < 0)
                FROM {prefix}sales WHERE line_kind = 'item'"""
        ).fetchone()
        am0, neg = int(am0 or 0), int(neg or 0)
        if neg >= 3 or neg > 0.01 * valid_items or am0 > 0.05 * valid_items:
            warnings.append(
                TrapWarning(
                    code="VIEW_NEGATIVE_OR_ZERO_ITEMS",
                    severity="warning",
                    scope="view",
                    table=f"{prefix}sales",
                    column="amount",
                    title=f"Dòng hàng hợp lệ có {neg} dòng âm và {am0} dòng tiền = 0/NULL",
                    detail=f"Trong {valid_items} dòng 'item' của {prefix}sales có {neg} dòng âm (qty/amount < 0) và {am0} dòng amount=0/NULL.",
                    affected_rows=int(neg + am0),
                )
            )

    return warnings
