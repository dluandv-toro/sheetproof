# SheetProof — Kiến trúc Mục tiêu & Lộ trình 4 Giai đoạn Core Refactor

## 1. Kiến trúc 2 Pha cho Web Interactive

Thay vì nạp lại file và chạy batch từ đầu mỗi lần, **SheetProof** tách thành 2 pha rõ ràng:

```mermaid
flowchart TD
    subgraph P1["Pha 1: Workspace Onboarding (Chạy 1 lần khi upload sổ dữ liệu)"]
        U["Upload Excel / CSV / SQLite + Rulebook"] --> ING["Non-Destructive Ingest<br/>(calamine + __source_row + tách __excluded)"]
        ING --> SCAN["Deterministic Trap Scanner (0 LLM, <2s)<br/>(total_rows, order_level, non_item, unit_spread, status_fingerprints)"]
        SCAN --> SEM["Semantic Layer Cache (Tùy chọn)<br/>(v_sales + cost/catalog, v_orders + order_level, debt macros)"]
        SEM --> WS[("Persistent Workspace<br/>shop.duckdb + meta.json + traps.json")]
    end

    subgraph P2["Pha 2: Interactive Proof Q&A (Mỗi câu hỏi)"]
        Q["Câu hỏi VN + as_of_date + mode (fast|thorough)"] --> CTX["Context Builder<br/>(5-pass Schema + Entity Hits + Period/Rule Lines + Few-shot)"]
        WS --> CTX
        CTX --> LLM["Pluggable LLM Provider<br/>(OpenAI-Compat HTTP | Optional vLLM)"]
        LLM --> WAVE["Anytime Wave Voting<br/>Fast: Wave 1 (2 mẫu) -> Dừng sớm nếu 2/2<br/>Bất đồng -> Wave 2 (+2 thinking, có cap call & timeout)"]
        WAVE --> EXEC["Sandboxed DuckDB Executor<br/>(Read-only + Denylist + Watchdog + missing_filters)"]
        WS --> EXEC
        EXEC --> PROOF["ProofResponse JSON<br/>Answer + Confidence + Winning SQL + Table + Rules + Trap Warnings"]
    end
```

---

## 2. Lộ trình 4 Giai đoạn Triển khai (Trước khi dựng FastAPI + Web UI)

### Giai đoạn 1: Tách tầng LLM Provider & Hợp đồng Dữ liệu (`src/llm.py` + `src/contracts.py`)
- **`src/llm.py` [MODIFY]**:
  - Định nghĩa giao diện backend thống nhất (`chat()`, `n_tokens()`, `supports_thinking`, `params()`).
  - Bổ sung **`OpenAICompatEngine`** gọi `/chat/completions` qua HTTP (hỗ trợ `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `MODEL_NAME`, xử lý cả `reasoning_content` và `<think>`, hỗ trợ concurrency an toàn bằng `ThreadPoolExecutor`, có `timeout_s` cứng cho mỗi request).
  - Giữ **`VLLMEngine`** (và alias `Engine` tương thích ngược) lazy-import `vllm` để môi trường CPU/local không cần cài CUDA/vLLM.
  - Bổ sung factory `create_engine(...)`.
- **`src/contracts.py` [NEW]**:
  - Định nghĩa các dataclass/dict contract sạch, sẵn sàng serialize cho FastAPI:
    - `TrapWarning(code, severity, scope, table, column, title, detail, affected_rows, sample_rows)`
    - `SqlExecutionProof(sql, columns, rows, total_rows_returned, elapsed_ms, error, missing_filter_values, sample_index)`
    - `ProofResponse(question_id, question, as_of_date, answer, confidence, status, vote_groups, winning_proof, alternative_proofs, applied_rules, trap_warnings, thinking, elapsed_ms, llm_calls_used)`
- **Kiểm chứng GĐ 1**: Unit tests cho `OpenAICompatEngine` (mock HTTP response có/không có `reasoning_content`, timeout, retry) + serialization `ProofResponse` + giữ xanh toàn bộ 95 test cũ.

---

### Giai đoạn 2: Ingest Phi Phá Hủy, Quét Bẫy 0-LLM & Làm giàu Views (`src/ingest.py` + `src/traps.py` + `src/views.py`)
- **`src/ingest.py` [MODIFY]**:
  - Gắn cột provenance `__source_file`, `__source_sheet`, `__source_row` (1-based).
  - Tách dòng tổng cộng/footer/header lặp (`detect_total_rows` dùng running-sum toán học + `shape_outliers`) sang bảng `<table>__excluded` thay vì xóa mất.
  - Thêm `detect_order_level_columns(db, table)` gắn metadata `order_level`.
  - Thêm `canon_staff(db, tables)` chuẩn hóa danh xưng (`a Đạt`/`A.Đạt` -> `Đạt`) bằng **`CREATE OR REPLACE TABLE`** (tuyệt đối không dùng `UPDATE` in-place trên DuckDB 2.0).
  - Nâng cấp `profile()` thêm `all_rows` cho bảng tra cứu nhỏ (`<= 12` dòng, `<= 10` cột).
  - Bổ sung `SET max_temp_directory_size = '4GB'` trong `sandbox_db()` và đảm bảo không đụng chạm hay ghi đè rulebook.
- **`src/traps.py` [NEW]**:
  - `scan_raw_traps(db, meta) -> list[TrapWarning]`: phát hiện `EXCLUDED_SUMMARY_ROWS`, `ORDER_LEVEL_REPEAT`, `NON_ITEM_ADJUST_LINES`, `MIXED_UNIT_PRICE_SPREAD`, `INLINE_ADDON_OR_COMBO`, `CONTINUATION_BLANK_FILL`, `DUPLICATE_EXPORT_ROWS`, `STATUS_FINGERPRINTS` (hành vi từng nhãn trạng thái).
  - `scan_view_traps(db, meta, view_sql, as_of_date) -> list[TrapWarning]`: kiểm tra `order_ts` mất giờ, lệch `raw_status` vs `view_status`, khách lẻ `walk_in`, thiếu cột `staff`/`channel`/`payment`, dòng vượt `as_of_date`.
- **`src/views.py` [MODIFY]**:
  - Hỗ trợ tùy chọn `cost`, `qty_recorded`, `unit_recorded` + `cost_test` + `qty_by_price` ưu tiên tính từ `qty_recorded`/`unit_recorded`.
  - Thêm `add_order_level(db, sql)` đưa cột tiền cấp đơn lên `v_orders`/`v_orders_all` và `add_catalog(db)` nối thuộc tính danh mục lên `v_sales`.
  - Giữ nguyên repeating watchdog `_timed_run`.
- **Kiểm chứng GĐ 2**: `tests/test_traps.py` + chạy `scan_raw_traps` trên dữ liệu `data/public_test` để kiểm tra chất lượng cảnh báo thực tế.

---

### Giai đoạn 3: Workspace Bền vững & Cache Tầng Ngữ nghĩa (`src/workspace.py`)
- **`src/workspace.py` [NEW]**:
  - `WorkspaceManager.create(workspace_id, source_paths, rulebook_text=None, calendar_path=None, engine=None, build_views=True)`:
    - Nạp dữ liệu vào DuckDB bền vững `workspaces/<id>/shop.duckdb`, lưu `meta.json`, `traps.json`, `rulebook.md` (chỉ lưu bản người dùng cung cấp, không tự sửa nội dung rulebook).
    - Nếu bật `build_views` và có LLM engine: dựng và lưu cache `v_sales`, `v_orders`, `debt_*` macros trực tiếp trong `shop.duckdb` + cập nhật `traps.json`.
  - `WorkspaceManager.open(workspace_id)`: mở kết nối read-only sandbox DuckDB trong `< 50ms` để phục vụ nhiều câu hỏi nối tiếp và SQL Playground.
- **Kiểm chứng GĐ 3**: `tests/test_workspace.py` (tạo workspace -> đóng -> mở lại read-only -> xác nhận chặn `ATTACH`/`COPY`/`LOAD`/`INSERT`/`read_csv`).

---

### Giai đoạn 4: Động cơ Hỏi đáp Interactive & Anytime Voting (`src/values.py` + `src/sqlexec.py` + `src/hints.py` + `src/engine.py`)
- **`src/values.py` [NEW]**:
  - `known_values(db)` (cache theo workspace) + `missing_filters(sql, known)` kiểm tra giá trị `= '...'` không tồn tại trong DB và gợi ý giá trị gần nhất (dùng cho cả repair SQL lẫn `TrapWarning` ở kết quả).
- **`src/sqlexec.py` [MODIFY]**:
  - Vá `asks_change()` loại trừ `tặng`/`tầng` khỏi từ khóa `tăng`.
  - Thêm `trace: dict | None = None` vào `execute()` để thu `sql` thực thi, `columns`, `rows` gốc và `elapsed_ms`.
  - Thêm `answer_warnings(kind, answer)` cảnh báo giá trị `0`, rỗng, hoặc tiền VND lẻ thập phân.
  - Siết chặt denylist (chặn đủ `ATTACH`/`DETACH`/`COPY`/`LOAD`/`INSTALL`/`EXPORT`/`IMPORT`/`PRAGMA`/file scans).
- **`src/hints.py` [MODIFY]**:
  - Bổ sung `rule_rows(rulebook)` + `rule_lines(question, rows)` để trích dẫn đúng dòng quy tắc khớp câu hỏi vào `ProofResponse.applied_rules`.
- **`src/engine.py` [NEW]**:
  - `ProofEngine.ask(workspace, question, as_of_date, mode="fast"|"thorough") -> ProofResponse`:
    - `fast`: Anytime Wave Voting (`wave1=2` -> dừng sớm khi `2/2` đồng thuận; bất đồng mới chạy `wave2=+2`, có **hard cap** tổng số LLM call & timeout!). Khi tranh chấp trả `abstain` kèm `alternative_proofs`.
    - `thorough`: chạy đầy đủ `k=8` + `think_k=4` như `v8`.
  - `ProofEngine.run_custom_sql(workspace, sql) -> SqlExecutionProof`: chạy SQL tự do cho SQL Playground trong sandbox read-only + repeating watchdog.
- **Kiểm chứng GĐ 4**: `tests/test_proof_engine.py` (dùng Mock LLM kiểm tra early-stop `2/2`, leo thang Wave 2, cap LLM calls/timeout, `missing_filters`, `run_custom_sql` sandbox).

---

## 3. Tiêu chuẩn Kiểm thử Toàn cục
- Luôn chạy và giữ xanh 100%:
  ```bash
  uv run pytest -v tests/
  ```
- Sau khi hoàn tất GĐ 4 mới bước sang pha xây dựng Web API (FastAPI) & giao diện SheetProof (Upload -> Dashboard Bẫy dữ liệu -> Khung Hỏi đáp kèm SQL Proof & SQL Playground).
