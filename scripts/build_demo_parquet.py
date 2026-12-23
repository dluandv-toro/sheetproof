#!/usr/bin/env python3
"""Generate a 100% synthetic Vietnamese retail demo dataset for SheetProof Browser Wasm mode.

Creates:
- web/public/demo/demo_retail.parquet
- web/public/demo/demo_retail.csv
- web/public/demo/demo_manifest.json

Zero real data from `data/` or `workspaces/` is read or referenced.
"""
from __future__ import annotations

import json
import random
from datetime import date, timedelta
from pathlib import Path

import duckdb

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "web" / "public" / "demo"
PARQUET_PATH = OUT_DIR / "demo_retail.parquet"
CSV_PATH = OUT_DIR / "demo_retail.csv"
MANIFEST_PATH = OUT_DIR / "demo_manifest.json"

RNG = random.Random(20260401)

# 100% fictional catalog ("Tạp Hóa Minh An")
CATALOG: list[tuple[str, list[tuple[str, float]]]] = [
    ("Nước suối Minh An 500ml", [("chai", 6_000.0), ("thùng", 138_000.0)]),
    ("Sữa tươi Đồng Xanh 180ml", [("hộp", 9_000.0), ("thùng", 205_000.0)]),
    ("Trà xanh Lá Non 455ml", [("chai", 12_000.0)]),
    ("Mì gói Hương Quê 75g", [("gói", 4_500.0)]),
    ("Gạo thơm Ngọc Việt 5kg", [("túi", 115_000.0)]),
    ("Dầu ăn Hướng Dương 1L", [("chai", 52_000.0)]),
    ("Nước mắm Phú Hải 500ml", [("chai", 48_000.0)]),
    ("Đường mía Tinh Khiết 1kg", [("túi", 26_000.0)]),
    ("Cà phê rang mộc Bình Nguyên 250g", [("gói", 68_000.0)]),
    ("Bánh quy Bơ Sữa 160g", [("hộp", 29_000.0)]),
    ("Nước rửa chén Chanh Tươi 750ml", [("chai", 34_000.0)]),
    ("Khăn giấy Lụa Trắng 100 tờ", [("gói", 18_000.0)]),
]

CUSTOMERS = [
    "Khách lẻ",
    "Khách lẻ",
    "Khách lẻ",
    "Nguyễn Minh Khôi",
    "Trần Thu Hà",
    "Lê Quốc Bảo",
    "Phạm Ngọc Lan",
    "Võ Thành Đạt",
    "Đặng Thảo My",
    "Huỳnh Gia Huy",
    "Bùi Phương Anh",
    "Đỗ Hoàng Nam",
    "Quán cơm Bé Tư",
    "Tiệm bánh Mây Hồng",
    "Cửa hàng tiện lợi Sao Mai",
]

RULEBOOK = """# Quy tắc kinh doanh — Tạp Hóa Minh An (Demo)

> Bộ dữ liệu **giả lập 100%** để dùng thử SheetProof ngay trên trình duyệt (DuckDB-Wasm + OPFS).

1. **Mốc đổi nhãn trạng thái giữa năm**:
   - Từ `2025-01-01` đến `2025-08-31`: đơn hoàn tất ghi là **`đã xong`**.
   - Từ `2025-09-01` đến `2026-06-30`: hệ thống đổi sang **`Hoàn thành`**.
   - Khi tính doanh thu/số đơn hoàn tất cả kỳ, phải gộp **cả hai nhãn** `đã xong` và `Hoàn thành`.
2. **Đơn hủy và trả hàng**:
   - Không tính `Hủy đơn` và `Đang giao hàng` vào doanh thu thực nhận.
   - `Trả hàng` có `Số lượng` và `Thành tiền` âm — trừ trực tiếp khi tính doanh thu thuần.
3. **Đơn vị tính trộn lẫn (`chai`/`hộp` vs `thùng`)**:
   - Hai mặt hàng `Nước suối Minh An 500ml` và `Sữa tươi Đồng Xanh 180ml` có bán lẻ theo `chai`/`hộp` và bán sỉ theo `thùng` (24 đơn vị). Cần nhóm theo cột `Đơn vị` trước khi cộng `Số lượng` hoặc so sánh `Đơn giá`.
4. **Dòng loại trừ (`sales__excluded`)**:
   - Dòng trùng lặp khi xuất file và các dòng `Tổng cộng` / ghi chú cuối kỳ được tách riêng sang `sales__excluded` (giữ nguyên `__source_row` để đối soát).
"""


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    start = date(2025, 1, 1)
    end = date(2026, 6, 30)
    span_days = (end - start).days

    rows: list[tuple[object, ...]] = []
    order_seq = 1
    current_day = start
    while current_day <= end and len(rows) < 3560:
        daily_orders = RNG.randint(2, 5)
        for _ in range(daily_orders):
            oid = f"MA{current_day.strftime('%y')}-{order_seq:04d}"
            order_seq += 1
            customer = RNG.choice(CUSTOMERS)

            # Choose status with deliberate mid-year shift
            r = RNG.random()
            if r < 0.055:
                status = "Hủy đơn"
            elif r < 0.10:
                status = "Trả hàng"
            elif current_day >= date(2026, 6, 15) and r < 0.18:
                status = "Đang giao hàng"
            else:
                status = "đã xong" if current_day <= date(2025, 8, 31) else "Hoàn thành"

            n_lines = RNG.choices([1, 2, 3], weights=[55, 32, 13])[0]
            chosen_products = RNG.sample(CATALOG, k=n_lines)
            for product, units in chosen_products:
                # 35% of mixed-unit orders sell by case ("thùng")
                if len(units) > 1:
                    unit, base_price = units[1] if RNG.random() < 0.35 else units[0]
                else:
                    unit, base_price = units[0]

                price = round(base_price * RNG.choice([1.0, 1.0, 1.0, 1.04]), 0)
                qty = RNG.randint(1, 6) if unit != "thùng" else RNG.randint(1, 4)
                amount = qty * price
                note = ""

                if status == "Trả hàng":
                    qty = -qty
                    amount = -amount
                    note = "Khách trả lại hàng lỗi bao bì"
                elif status == "Hủy đơn":
                    note = "Khách đổi ý hủy đơn"
                elif status == "Đang giao hàng":
                    note = "Chờ xác nhận giao"
                elif unit == "thùng":
                    note = "Đơn sỉ theo thùng"

                rows.append(
                    (
                        oid,
                        current_day.isoformat(),
                        customer,
                        product,
                        unit,
                        int(qty),
                        float(price),
                        float(amount),
                        status,
                        note,
                    )
                )
        # Advance roughly 1 day while covering the full 18-month range
        current_day += timedelta(days=1 if RNG.random() < 0.92 else 0)
        if (current_day - start).days > span_days:
            break

    # Plant 18 exact duplicate export rows
    dup_samples = RNG.sample(rows[: min(1200, len(rows))], k=18)
    rows.extend(dup_samples)

    # Plant 4 non-data summary / footer rows
    rows.extend(
        [
            (None, None, None, "Tổng cộng", None, sum(int(r[5]) for r in rows), None, float(sum(float(r[7]) for r in rows)), None, "Dòng tổng hợp cuối bảng"),
            (None, None, None, "Cộng trang", None, 120, None, 4_250_000.0, None, "Tổng phụ trang"),
            (None, None, None, None, None, None, None, None, None, "Ghi chú: Báo cáo xuất tự động từ máy POS"),
            (None, None, None, None, None, None, None, None, None, "Người lập biểu: Phòng kế toán Minh An"),
        ]
    )

    con = duckdb.connect(":memory:")
    try:
        con.execute(
            """
            CREATE TABLE demo_sales (
                "Mã đơn" VARCHAR,
                "Ngày" DATE,
                "Khách hàng" VARCHAR,
                "Mặt hàng" VARCHAR,
                "Đơn vị" VARCHAR,
                "Số lượng" INTEGER,
                "Đơn giá" DOUBLE,
                "Thành tiền" DOUBLE,
                "Trạng thái" VARCHAR,
                "Ghi chú" VARCHAR
            )
            """
        )
        con.executemany(
            "INSERT INTO demo_sales VALUES (?, CAST(? AS DATE), ?, ?, ?, ?, ?, ?, ?, ?)",
            rows,
        )
        out_sql_path = str(PARQUET_PATH).replace("'", "''")
        con.execute(
            f"COPY demo_sales TO '{out_sql_path}' (FORMAT PARQUET, COMPRESSION ZSTD)"
        )
        csv_sql_path = str(CSV_PATH).replace("'", "''")
        con.execute(
            f"COPY demo_sales TO '{csv_sql_path}' (FORMAT CSV, HEADER, DELIMITER ',')"
        )
    finally:
        con.close()

    manifest = {
        "workspace_id": "demo_retail",
        "display_name": "Tạp Hóa Minh An (Demo)",
        "csv_url": "/demo/demo_retail.csv",
        "parquet_url": "/demo/demo_retail.parquet",
        "table_name": "sales",
        "source_file": "demo_retail.csv",
        "row_count_raw": len(rows),
        "rulebook": RULEBOOK,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    pq_kb = PARQUET_PATH.stat().st_size / 1024.0
    csv_kb = CSV_PATH.stat().st_size / 1024.0
    print(f"Generated {len(rows)} synthetic rows -> {PARQUET_PATH} ({pq_kb:.1f} KB)")
    print(f"Generated {len(rows)} synthetic rows -> {CSV_PATH} ({csv_kb:.1f} KB)")
    print(f"Manifest written -> {MANIFEST_PATH}")


if __name__ == "__main__":
    main()
