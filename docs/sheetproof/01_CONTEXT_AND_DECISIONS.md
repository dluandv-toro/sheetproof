# SheetProof — Ngữ cảnh Dự án, Quyết định Đã chốt & Tham chiếu Kiến trúc

## 1. Định hướng Sản phẩm (Pivot từ Competition sang Sản phẩm Nội bộ)

- **Tên dự án**: **SheetProof** (dự án cá nhân độc lập, đã tách khỏi remote Git của nhóm dự thi, gỡ bỏ hoàn toàn ràng buộc thể lệ/Docker chấm thi của Zalo AI Challenge).
- **Mục tiêu**: Xây dựng bản demo web nội bộ cho phép hỏi đáp tiếng Việt trên dữ liệu bán lẻ thực tế (Excel nhiều sheet, CSV, SQLite) với **3 trụ cột giá trị**:
  1. **Bằng chứng SQL (SQL Proof)**: Mỗi câu trả lời đều kèm câu DuckDB SQL đã thực thi thực tế trong sandbox read-only, quy tắc nghiệp vụ được áp dụng, và cho phép người dùng chạy lại / chỉnh sửa SQL kiểm chứng trực tiếp.
  2. **Bảng kết quả & Dữ liệu đối chiếu (Result & Evidence Tables)**: Trả về cả giá trị chuẩn hóa lẫn bảng kết quả/mẫu đối chiếu, độ tin cậy và phân bổ đồng thuận giữa các luồng suy luận (hoặc `abstain` kèm các luồng đối lập thay vì bịa số).
  3. **Cảnh báo bẫy dữ liệu (Data-Trap Warnings)**: Quét và cảnh báo rõ các bẫy phổ biến trong sổ bán lẻ VN (dòng tổng cộng/footer lẫn trong dữ liệu, cột tiền cấp đơn lặp trên từng dòng hàng, dòng voucher/phí ship lẫn dòng sản phẩm, lệch đơn vị tính, nhãn trạng thái mơ hồ, giá trị filter không tồn tại...).
- **Chiến lược thực hiện**: Tối ưu hóa và tái cấu trúc xong toàn bộ **Core Engine** (4 giai đoạn) trước khi dựng lớp Web API (FastAPI) & giao diện Frontend.

---

## 2. Các Quyết định Thiết kế Đã chốt

### 2.1. Bốn lựa chọn kiến trúc đã khóa
1. **Tầng LLM Provider**: Dùng chuẩn **OpenAI-Compatible HTTP** (`OPENAI_BASE_URL`, `OPENAI_API_KEY`, `MODEL_NAME`) làm backend mặc định (chạy linh hoạt với Gemini OpenAI-compat, OpenAI, OpenRouter, Ollama, vLLM server, SGLang trên máy local hoặc server) + giữ **`VLLMEngine` làm optional offline backend** khi cần chạy GPU trực tiếp.
2. **Chế độ suy luận mặc định cho Web**: **Fast Interactive (Anytime Wave Voting)** — Wave 1 chạy `2` mẫu độc lập; nếu `2/2` đồng thuận và không dính cảnh báo bất thường thì trả kết quả ngay; chỉ leo thang Wave 2 (`+2` mẫu thinking/repair) khi bất đồng hoặc lỗi. Đồng thời giữ preset **`thorough`** (`k=8, think_k=4`) cho chạy benchmark và kiểm toán sâu.
3. **Cấu trúc package**: Giữ nguyên thư mục **`src/`** hiện có (bổ sung các module mới `contracts.py`, `traps.py`, `workspace.py`, `values.py`, `engine.py`) để không làm vỡ tương thích ngược với codebase và CLI sẵn có.
4. **Thước đo định lượng**: Giữ lại toàn bộ **`tests/`** (95 unit tests), **`src/scoring.py`** và **`assets/fewshot_bank.jsonl`** (1,711 mẫu từ tập train) để đo kiểm hồi quy chất lượng & độ trễ trước/sau mỗi giai đoạn nâng cấp.

### 2.2. Hai Guardrails bắt buộc tuân thủ xuyên suốt
1. **Guard 1 — Giới hạn chi phí & độ trễ ở chế độ `fast`**:
   - Bắt buộc đặt trần cứng (`max_llm_calls`, `max_repairs`, `call_timeout_s`, `total_timeout_s`) cho mỗi câu hỏi ở chế độ `fast` (ví dụ tối đa `2` mẫu Wave 1 + `2` mẫu Wave 2 + sửa lỗi có giới hạn, timeout rõ ràng từng lượt gọi HTTP & tổng thời gian hỏi) để đảm bảo UX web ổn định, không bao giờ treo hoặc đốt token vô hạn.
2. **Guard 2 — An toàn Read-Only & Bất biến Rulebook**:
   - Mọi truy vấn SQL (từ LLM lẫn SQL Playground của người dùng) đều phải chạy trong DuckDB sandbox read-only: bật `SET enable_external_access = false`, `SET max_temp_directory_size = '4GB'`, repeating watchdog `db.interrupt()`, và **chặn tuyệt đối** `ATTACH`, `DETACH`, `COPY`, `LOAD`, `INSTALL`, `EXPORT`, `IMPORT`, `PRAGMA`, lệnh ghi (`INSERT`/`UPDATE`/`DELETE`/`CREATE`/`DROP`/`ALTER`) và mọi hàm đọc file (`read_csv`, `read_parquet`, `read_json`, `read_blob`, `parquet_scan`, `scan_csv`, `glob`).
   - **Không tự ý ghi đè rulebook hay áp đặt ngữ nghĩa nghiệp vụ ngầm**: Tiền xử lý phải phi phá hủy (tách dòng tổng cộng/footer sang bảng `<table>__excluded`, giữ vết nguồn `__source_file`/`__source_sheet`/`__source_row`), mọi quy tắc nghiệp vụ lấy từ rulebook người dùng chọn/cấu hình, nhãn mơ hồ chỉ cảnh báo chứ không âm thầm quyết định thay người dùng.

---

## 3. Tham chiếu Có chọn lọc từ 3 Codebase

| Nguồn | Đường dẫn local | Những gì GIỮ / HỌC HỎI cho SheetProof | Những gì BỎ QUA |
| :--- | :--- | :--- | :--- |
| **Repo hiện tại** | `/home/diluan/Zalo AIC/datamate-agent-zalo2026` | Lõi DuckDB Text-to-SQL; repeating watchdog (`0.1s` `db.interrupt()`); SQL denylist + `sandbox_db`/`cleanup_db`; `canon_spellings` dùng `CREATE OR REPLACE TABLE` (tránh segfault DuckDB 2.0); 5-pass schema pruning (`src/schema.py`); `python-calamine` đọc Excel nhanh; 95 unit tests. | Logic gắn cứng `vllm.LLM` in-process trong luồng web; cơ chế batch-only không lưu workspace. |
| **Giải nhất (Fuho)** | `/home/diluan/Zalo AIC/zaic2026-datamate` | `harness/preprocess.py`: lưu vết `__source_file`/`__source_sheet`/`__source_row`, tách `total_rows` & `shape_outliers` sang `__excluded`, phát hiện `order_level_note` & `non_item_note`, tách combo/add-on `" + "`; `harness/predict.py`: Anytime Wave Voting dừng sớm; `harness/align.py`: behavioral `fingerprints()` phát hiện nhãn trạng thái mơ hồ; `harness/kernel/kernel.py`: `answer_warnings()` cho giá trị `0`/rỗng/lẻ VND; giao tiếp LLM qua OpenAI-compat HTTP. | Fork Rust `codex-exec` + `bubblewrap` + Python REPL session dài; patched SGLang + train `DFlash2` drafter (`SpecForge`); 3×15 phút explorer agent (`brief.py`) lúc upload. |
| **AIO bản cập nhật** | `/home/diluan/Zalo AIC/zalo-ai-challenge-datamate-26` | `datamate/ingest.py`: `order_level()`, `canon_staff()` (viết lại bằng rebuild bảng an toàn), `profile().all_rows` cho bảng nhỏ `<=12` dòng; `datamate/views.py`: `cost`/`qty_recorded`/`unit_recorded`, `cost_test`, `add_order_level()`, `add_catalog()`; `datamate/values.py`: `known_values()` + `missing_filters()` gợi ý chính tả filter; `analysis/view_flags.py`: bộ audit sức khỏe dữ liệu 0-LLM; `datamate/sqlexec.py`: `asks_change()` sửa bẫy `tặng`/`tầng`, `trace=tr`; `datamate/hints.py`: `rule_rows()` + `rule_lines()`; `SET max_temp_directory_size = '4GB'`. | 2-pass LoRA v3 + LoRA v5 ensemble (`run_pool.sh`, `adapters/`); bộ sinh shop giả lập `synth/`; `UPDATE ... FROM` in-place trên DuckDB 2.0; `threading.Timer` 1 lần. |
