"""Unit tests for date/period hints and question-shape grain hints."""

from src.hints import date_anchors, grain_hints, period_hints

# ---------------------------------------------------------------------------
# date_anchors
# ---------------------------------------------------------------------------

def test_date_anchors_today():
    text = date_anchors("2025-06-15")
    assert "2025-06-15" in text
    assert "today" in text
    assert "yesterday" in text


def test_date_anchors_quarter():
    text = date_anchors("2025-06-15")
    assert "Q2" in text
    assert "2025-04-01" in text  # Q2 start


def test_date_anchors_last_7_30():
    text = date_anchors("2025-06-15")
    assert "last 7 days" in text
    assert "last 30 days" in text


# ---------------------------------------------------------------------------
# period_hints
# ---------------------------------------------------------------------------

def test_period_hints_month():
    hints = period_hints("Tháng 3/2025 bán được bao nhiêu?", "2025-06-15")
    assert any("2025-03-01" in h for h in hints)
    assert any("2025-04-01" in h for h in hints)


def test_period_hints_quarter():
    hints = period_hints("Quý 1 năm 2025 doanh thu?", "2025-06-15")
    assert any("2025-01-01" in h for h in hints)


def test_period_hints_year():
    hints = period_hints("Năm 2024 bán bao nhiêu?", "2025-06-15")
    assert any("2024-01-01" in h for h in hints)


def test_period_hints_n_days():
    hints = period_hints("30 ngày gần nhất bán được bao nhiêu?", "2025-06-15")
    assert any("30 ngày" in h for h in hints)


def test_period_hints_n_days_ke_tu():
    hints = period_hints("7 ngày kể từ 10/3/2025 bán được bao nhiêu và 7 ngày trước đó?", "2025-06-15")
    assert any("7 ngày kể từ" in h for h in hints)
    assert any("trước" in h for h in hints)


def test_period_hints_no_duplicates():
    hints = period_hints("Tháng 3/2025 và tháng 3/2025", "2025-06-15")
    assert len(hints) == len(set(hints))


def test_period_hints_shared_trailing_year_and_t_shorthand():
    hints = period_hints("Dthu th7, th8, th9/2025 là bao nhiêu?", "2026-08-08")
    assert any("2025-07-01" in h for h in hints)
    assert any("2025-08-01" in h for h in hints)
    assert any("2025-09-01" in h for h in hints)
    assert not any("2026-07-01" in h for h in hints)

    t_hints = period_hints("T4/2026 có mấy đơn bị huỷ ha?", "2026-08-08")
    assert any("2026-04-01" in h and "KHÔNG phải quý" in h for h in t_hints)

    r_hints = period_hints("T3/2026 tới T5/2026 bán được bao nhiêu?", "2026-08-08")
    assert any("[2026-03-01, 2026-06-01)" in h for h in r_hints)


# ---------------------------------------------------------------------------
# grain_hints
# ---------------------------------------------------------------------------

def test_grain_hints_count_days():
    hints = grain_hints("Có bao nhiêu ngày bán trên 10 triệu?")
    assert any("GRAIN" in h for h in hints)


def test_grain_hints_profit():
    hints = grain_hints("Lãi gộp tháng này là bao nhiêu?")
    assert any("PROFIT" in h for h in hints)


def test_grain_hints_trips():
    hints = grain_hints("Có bao nhiêu lượt giao hàng tháng này?")
    assert any("DELIVERY TRIPS" in h for h in hints)


def test_grain_hints_rulebook_industries():
    assert any("ORDER PAYABLE GRAIN" in h for h in grain_hints("Tổng khách phải trả sau thu máy cũ là bao nhiêu?"))
    assert any("PRODUCT LINE" in h for h in grain_hints("Dòng máy nào bán chạy nhất?"))
    assert any("WORKER NAME JOIN" in h for h in grain_hints("Hoa hồng của thợ tháng 3 là bao nhiêu?"))


def test_grain_hints_no_false_positive():
    # Normal revenue question should produce no grain hints
    hints = grain_hints("Tháng này bán được bao nhiêu tiền?")
    assert not any("GRAIN" in h for h in hints)
    assert not any("PROFIT" in h for h in hints)


def test_date_anchors_today_has_explicit_interval_and_gross_net_split():
    anc = date_anchors("2026-07-12")
    today_line = [ln for ln in anc.splitlines() if ln.startswith("today")][0]
    assert "half-open end" not in today_line
    assert "[2026-07-12, 2026-07-13)" in today_line
    assert "last month same days" in anc

    gross = grain_hints("Lãi gộp tháng 6 bao nhiêu?")
    net = grain_hints("Lãi ròng tháng 10 bao nhiêu?")
    assert any("GROSS PROFIT" in h and "Do NOT subtract operating expenses" in h for h in gross)
    assert any("NET PROFIT" in h and "NEVER LEFT JOIN expenses" in h for h in net)
    assert any("[2026-09-14, 2027-01-13)" in h for h in period_hints("từ 14/09/2026 đến hết 12/01/2027", "2026-09-14"))


def test_grain_hints_exclusion_installment_and_repair_text():
    meta_dev = {"tables": [{"name": "sp", "columns": [("Nhóm hàng", "VARCHAR", 2, ["Điện thoại", "Phụ kiện"])]}]}
    meta_rep = {"tables": [{"name": "suaxe", "columns": [("Làm gì", "VARCHAR", 50, ["Thay nhớt"]), ("Xe", "VARCHAR", 30, ["AB 29A"])]}]}
    meta_inst = {"tables": [{"name": "tragop", "columns": [("Số kỳ", "BIGINT", None, (1, 12)), ("Hạn góp (ngày)", "BIGINT", None, (1, 28))]}]}

    assert any("NULL-SAFE EXCLUSION" in h for h in grain_hints("Không tính các đơn bảo hành thì còn bao nhiêu đơn?"))
    assert any("INSTALLMENT CONTRACTS" in h for h in grain_hints("Đến hôm nay có bao nhiêu khách trả góp quá hạn?", meta_inst))
    assert any("DEVICE vs ACCESSORY & EXACT MODEL FILTER" in h for h in grain_hints("Tháng 3 bán được bao nhiêu máy iPhone 13?", meta_dev))
    assert any("FREE-TEXT" in h for h in grain_hints("Có bao nhiêu ca sửa điện xe Air Blade?", meta_rep))


def test_hints_debt_words_order_pay_due_date_and_repair_details():
    from src.hints import DEBT_WORDS, INSTALLMENT_CUE, ORDER_PAY, WORKER_JOIN, norm

    assert DEBT_WORDS.search(norm("Khách nào còn thiếu tiền nhiều nhất?"))
    assert DEBT_WORDS.search(norm("Đơn nào chưa trả hết tới hôm nay?"))
    assert ORDER_PAY.search(norm("Tổng tiền thu mua máy cũ và thu lại máy cũ là bao nhiêu?"))
    assert INSTALLMENT_CUE.search(norm("Tới hôm nay có bao nhiêu kỳ góp quá hạn?"))
    assert WORKER_JOIN.search(norm("Bảng huê hồng và hoa hồng của thợ tháng này?"))

    meta_due = {"tables": [{"name": "lich_hen_tra", "columns": [("Ngày phải trả", "DATE", None, ("2026-01-01", "2026-06-01")), ("Mã đơn", "VARCHAR", 10, ["D1"])]}]}
    due_hints = grain_hints("Tới hôm nay trong các đơn bán chịu có mấy đơn ghi ngày phải trả trước 2026-05-01?", meta_due)
    assert any("lich_hen_tra" in h and "order_date <= today" in h for h in due_hints)

    meta_tho = {"tables": [{"name": "DanhSachTho", "columns": [("Họ tên", "VARCHAR", 5, ["Nguyễn Văn Đạt"])]}]}
    worker_hints = grain_hints("Bảng hoa hồng thợ tháng 3 theo doanh thu", meta_tho)
    assert any("EXACTLY 2 columns" in h for h in worker_hints)

    meta_rep = {"tables": [{"name": "suaxe", "columns": [("Việc làm", "VARCHAR", 50, ["Làm điện"]), ("Xe", "VARCHAR", 30, ["AB 29A-123.45"])]}]}
    rep_hints = grain_hints("Có bao nhiêu chiếc xe khác nhau đến làm điện và vá xe?", meta_rep)
    assert any("biển số" in h or "regexp_extract" in h for h in rep_hints)
    assert any('"suaxe"."Xe"' in h and "FREE-TEXT" in h for h in rep_hints)


def test_hints_installment_and_khach_tra_warnings():
    from src import hints

    meta_inst = {
        "readme": "Trả góp mỗi kỳ góp ghi một dòng con",
        "tables": [{"name": "sono_tra_gop", "columns": [
            {"name": "STT"}, {"name": "Giá"}, {"name": "Trả trước"}, {"name": "Đã góp"}, {"name": "Ngày góp"}, {"name": "Còn lại"},
        ]}],
    }
    text_inst = "\n".join(hints.grain_hints(meta_inst))
    assert 'GROUP BY "STT"' in text_inst
    assert "Ngày góp" in text_inst

    meta_pay = {
        "readme": "Đơn bán hàng",
        "tables": [{"name": "don_hang", "columns": [
            {"name": "Mã đơn"}, {"name": "Tổng tiền"}, {"name": "Khách trả"}, {"name": "Thành tiền"},
        ]}],
    }
    text_pay = "\n".join(hints.grain_hints(meta_pay))
    assert "v_orders.revenue" in text_pay
    assert "Khách trả" in text_pay


def test_v7_period_and_grain_hints_and_vay_particle():
    from src.hints import grain_hints, period_hints
    from src.prompts import chat, repair_hint

    # Relative period bounds (today / bua nay / hom qua / this month vs same days last month)
    p_today = period_hints("Bữa nay quán bán được bao nhiêu tiền?", "2025-07-26")
    assert any("[2025-07-26, 2025-07-27)" in h for h in p_today)

    p_yest = period_hints("Hôm qua có mấy đơn?", "2026-06-10")
    assert any("[2026-06-09, 2026-06-10)" in h for h in p_yest)

    p_cmp = period_hints("Tháng này tới hôm nay, doanh thu so với cùng kỳ tháng trước tăng hay giảm bao nhiêu %?", "2026-06-30")
    assert any("[2026-06-01, 2026-07-01)" in h for h in p_cmp)
    assert any("[2026-05-01, 2026-05-31)" in h for h in p_cmp)
    assert not any("[2026-06-30, 2026-07-01)" in h for h in p_cmp)

    # Adjust fees, trade-ins (schema-driven), subjective unanswerable, and vay particle gloss
    meta_trade = {"tables": [{"name": "doi_may_cu", "columns": [("Mã phiếu", "VARCHAR", 10, ["P1"]), ("Tiền thu", "BIGINT", None, (100, 500))]}]}
    assert any("ORDER ADJUSTMENTS & SHIPPING FEES" in h for h in grain_hints("Tháng 5 tổng phí ship và voucher là bao nhiêu?"))
    assert any("doi_may_cu" in h and "GROUP BY" in h for h in grain_hints("Tổng tiền thu máy cũ tháng này là bao nhiêu?", meta_trade))
    assert any("UNANSWERABLE SUBJECTIVE TRAIT" in h for h in grain_hints("Nhà cung cấp nào uy tín nhất?"))
    assert any("UNANSWERABLE SUBJECTIVE TRAIT" in h for h in grain_hints("Ai là thợ nhiệt tình nhất?"))
    assert any("AS _gs(n)" in h for h in grain_hints("Có mấy khách trả góp quá hạn?"))

    msgs = chat("SYS", "CTX", {"question": "Hom qua tiem len duoc may don vay?", "as_of_date": "2026-06-10"})
    assert "vay (cuối câu hỏi) = vậy" in msgs[1]["content"]
    msgs_loan = chat("SYS", "CTX", {"question": "Khách nào còn tiền vay nhiều nhất?", "as_of_date": "2026-06-10"})
    assert "KHÔNG phải tiền vay" not in msgs_loan[1]["content"]
    assert "AS _gs(n)" in repair_hint("Binder Error: *(STRUCT(generate_series BIGINT), INTERVAL)")


def test_v8_generalized_hints_periods_and_slang():
    from src.hints import grain_hints, period_hints
    from src.prompts import chat

    # Explicit month compared with "tháng trước" must anchor to month before M/YYYY, not as_of_date - 1 month
    p_exp = period_hints("Thang 4 nam 2026 so thang truoc tien ban len hay xuong bao nhieu % z?", "2026-09-19")
    assert any("[2026-04-01, 2026-05-01)" in h for h in p_exp)
    assert any("[2026-03-01, 2026-04-01)" in h for h in p_exp)
    assert not any("[2026-08-01, 2026-09-01)" in h for h in p_exp)

    # Slang and colloquial glosses
    msgs = chat("SYS", "CTX", {"question": "Đơn xi ô đi lần nượt hết bao tền vậy?", "as_of_date": "2026-06-10"})
    user_msg = msgs[1]["content"]
    assert "COD" in user_msg
    assert "lần lượt" in user_msg
    assert "tiền" in user_msg

    # Dynamic worker table with rate > 1 scaling check
    meta_worker = {
        "tables": [
            {"name": "bang_tho_custom", "columns": [("Tên thợ", "VARCHAR", 5, ["An"]), ("Tỷ lệ %", "DOUBLE", None, (5.0, 20.0))]}
        ]
    }
    w_hints = "\n".join(grain_hints("Bảng hoa hồng thợ tháng 3", meta_worker))
    assert "bang_tho_custom" in w_hints
    assert "100" in w_hints

    # Pharmacy schema guard: thong_tin_thuoc + san_pham.mo_ta must NOT trigger worker or vehicle repair hints
    meta_pharm = {
        "tables": [
            {"name": "thong_tin_thuoc", "columns": [("Tên thuốc", "VARCHAR", 50, ["Paracetamol"])]},
            {"name": "san_pham", "columns": [("mo_ta", "VARCHAR", 50, ["Giảm đau"])]},
        ]
    }
    pharm_hints = "\n".join(grain_hints("Tháng 3 bán được mấy đơn?", meta_pharm))
    assert "FREE-TEXT" not in pharm_hints
    assert "biển số" not in pharm_hints
    assert "EXACTLY 2 columns" not in pharm_hints
    assert "thong_tin_thuoc" not in pharm_hints


def test_data_span_ignores_calendar_excluded_and_due_dates():
    from src.hints import data_span

    meta = {
        "tables": [
            {
                "name": "sobanhang_all",
                "rows": 32869,
                "columns": [
                    ("Thời gian", "TIMESTAMP_NS", None, ["2025-01-01 00:00:00", "2026-06-10 00:00:00"]),
                ],
            },
            {
                "name": "sohanno",
                "rows": 2568,
                "columns": [
                    ("Ngày phải trả", "TIMESTAMP_NS", None, ["2025-01-31 00:00:00", "2026-08-09 00:00:00"]),
                ],
            },
            {
                "name": "sobanhang_all__excluded",
                "rows": 99999,
                "columns": [
                    ("Thời gian", "TIMESTAMP_NS", None, ["2020-01-01 00:00:00", "2029-12-31 00:00:00"]),
                ],
            },
            {
                "name": "calendar",
                "rows": 1461,
                "columns": [
                    ("date", "DATE", None, ["2024-01-01", "2027-12-31"]),
                ],
            },
        ]
    }
    assert data_span(meta) == ("2025-01-01", "2026-06-10")

    # Even if sohanno were larger, Ngày phải trả must be ignored.
    meta_big_due = {
        "tables": [
            {
                "name": "sohanno",
                "rows": 50000,
                "columns": [
                    ("Ngày phải trả", "DATE", None, ["2025-01-01", "2026-08-09"]),
                ],
            },
            {
                "name": "orders",
                "rows": 1000,
                "columns": [
                    ("Ngày bán", "DATE", None, ["2025-03-01", "2026-06-10"]),
                ],
            },
        ]
    }
    assert data_span(meta_big_due) == ("2025-03-01", "2026-06-10")

    # Fallback to calendar only when no other table has valid date columns.
    meta_cal_only = {
        "tables": [
            {"name": "tonkho", "rows": 60, "columns": [("Tên hàng", "VARCHAR", 60, ["A"])]},
            {"name": "calendar", "rows": 1461, "columns": [("date", "DATE", None, ["2024-01-01", "2027-12-31"])]},
        ]
    }
    assert data_span(meta_cal_only) == ("2024-01-01", "2027-12-31")


def test_period_hints_thang_vua_roi():
    h1 = period_hints("ai là người mua nhiều nhất tháng vừa rồi", "2026-06-10")
    assert any("[2026-05-01, 2026-06-01)" in h for h in h1)
    h2 = period_hints("top 5 người mua nhiều nhất tháng rồi", "2026-06-10")
    assert any("[2026-05-01, 2026-06-01)" in h for h in h2)
    h3 = period_hints("doanh thu tháng vừa qua là bao nhiêu", "2026-06-10")
    assert any("[2026-05-01, 2026-06-01)" in h for h in h3)


def test_redos_safe_capitalized_extractor_and_prompts_vay():
    import time

    from src.ingest import _extract_capitalized_last_words
    from src.prompts import chat as build_chat

    t0 = time.perf_counter()
    caps = _extract_capitalized_last_words("A " * 500 + "Minh Anh!")
    assert "anh" in caps
    assert time.perf_counter() - t0 < 0.2

    t1 = time.perf_counter()
    adv_q = "bao nhiêu " + " " * 5000 + "x"
    msgs = build_chat("sys", "ctx", {"question": adv_q, "as_of_date": "2026-06-10"})
    assert len(msgs) == 2
    assert time.perf_counter() - t1 < 0.2

    # Particle "vay" at end still triggers gloss; loan "tiền vay" does not
    gloss_msgs = build_chat("sys", "ctx", {"question": "có mấy đơn vay?", "as_of_date": "2026-06-10"})
    assert "trợ từ" in gloss_msgs[1]["content"]
    loan_msgs = build_chat("sys", "ctx", {"question": "mấy khoản tiền vay?", "as_of_date": "2026-06-10"})
    assert "trợ từ" not in loan_msgs[1]["content"]


def test_data_span_unions_split_tables_and_ignores_entity_metadata_dates():
    from src.hints import data_span

    meta = {
        "tables": [
            {
                "name": "sales_part_1",
                "rows": 95000,
                "columns": [
                    ("Ngày bán", "TIMESTAMP_NS", None, ["2025-02-01 00:00:00", "2026-01-31 00:00:00"]),
                ],
            },
            {
                "name": "sales_part_2",
                "rows": 40000,
                "columns": [
                    ("Ngày bán", "TIMESTAMP_NS", None, ["2026-02-01 00:00:00", "2026-06-24 00:00:00"]),
                ],
            },
            {
                "name": "customers",
                "rows": 300,
                "columns": [
                    ("Ngày sinh", "DATE", None, ["1966-01-01", "2004-12-31"]),
                    ("TaoLuc", "TIMESTAMP_NS", None, ["2022-07-01 00:00:00", "2025-01-10 00:00:00"]),
                    ("Ngày tạo", "TIMESTAMP_NS", None, ["2023-03-01 00:00:00", "2025-01-15 00:00:00"]),
                ],
            },
            {
                "name": "staff",
                "rows": 5,
                "columns": [
                    ("NgayNhanViec", "DATE", None, ["2022-08-01", "2024-03-01"]),
                    ("NgayKhaiTruong", "DATE", None, ["2021-08-15", "2021-08-15"]),
                ],
            },
            {
                "name": "sales_part_1__excluded",
                "rows": 999,
                "columns": [
                    ("Ngày bán", "DATE", None, ["2020-01-01", "2029-12-31"]),
                ],
            },
            {
                "name": "calendar",
                "rows": 1461,
                "columns": [
                    ("date", "DATE", None, ["2024-01-01", "2027-12-31"]),
                ],
            },
        ]
    }
    assert data_span(meta) == ("2025-02-01", "2026-06-24")


def test_period_hints_cumulative_as_of_dates():
    cum_h = period_hints("Tính đến ngày 30/06/2026 ai còn nợ nhiều nhất?", "2026-06-30")
    assert any("cumulative up to 2026-06-30" in h and "< DATE '2026-07-01'" in h for h in cum_h)
    assert not any(h == "ngày 2026-06-30 = [2026-06-30, 2026-07-01)" for h in cum_h)

    at_h = period_hints("Tại ngày 28/06/2026 top 3 khách nợ?", "2026-06-28")
    assert any("cumulative up to 2026-06-28" in h for h in at_h)
    assert not any(h.startswith("ngày 2026-06-28 =") for h in at_h)

    single_h = period_hints("Ngày 10/03/2025 bán được bao nhiêu?", "2025-06-15")
    assert any(h == "ngày 2025-03-10 = [2025-03-10, 2025-03-11)" for h in single_h)

    range_h = period_hints("Từ 01/03/2025 đến hết 10/03/2025 doanh thu?", "2025-06-15")
    assert any("[2025-03-01, 2025-03-11)" in h for h in range_h)
    assert not any("cumulative up to" in h for h in range_h)


def test_debt_receivables_hint_and_split_table_hints():
    from src.hints import split_table_hints

    meta_raw = {
        "tables": [
            {
                "name": "orders_1",
                "rows": 50000,
                "columns": [
                    ("order_id", "VARCHAR", 50000, []),
                    ("order_date", "DATE", None, ["2025-01-01", "2025-12-31"]),
                    ("customer_id", "VARCHAR", 200, []),
                    ("total_amount", "DOUBLE", None, [0, 1000]),
                ],
            },
            {
                "name": "orders_2",
                "rows": 12000,
                "columns": [
                    ("order_id", "VARCHAR", 12000, []),
                    ("order_date", "DATE", None, ["2026-01-01", "2026-06-30"]),
                    ("customer_id", "VARCHAR", 200, []),
                    ("total_amount", "DOUBLE", None, [0, 1000]),
                ],
            },
            {
                "name": "so_quy",
                "rows": 40000,
                "columns": [
                    ("receipt_id", "VARCHAR", 40000, []),
                    ("order_id", "VARCHAR", 40000, []),
                    ("pay_date", "DATE", None, ["2025-01-01", "2026-06-30"]),
                    ("amount", "DOUBLE", None, [0, 1000]),
                ],
            },
            {
                "name": "khach_hang",
                "rows": 300,
                "columns": [
                    ("customer_id", "VARCHAR", 300, []),
                    ("name", "VARCHAR", 300, []),
                ],
            },
        ]
    }
    dh = grain_hints("Tháng 3 khách ghi nợ mới và thu nợ là bao nhiêu?", meta_raw)
    assert any("CUSTOMER DEBT / RECEIVABLES" in h and "so_quy" in h and "khach_hang" in h for h in dh)

    meta_with_vdebt = {
        "tables": meta_raw["tables"] + [{"name": "v_debt_orders", "rows": 62000, "columns": [("order_id", "VARCHAR", 62000, [])]}]
    }
    dh_suppressed = grain_hints("Tháng 3 khách ghi nợ mới là bao nhiêu?", meta_with_vdebt)
    assert not any("CUSTOMER DEBT / RECEIVABLES" in h for h in dh_suppressed)

    sh = split_table_hints(meta_raw)
    assert len(sh) == 1
    assert '"orders_1"' in sh[0] and '"orders_2"' in sh[0]
    assert "UNION ALL" in sh[0]

