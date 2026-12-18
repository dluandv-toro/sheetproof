# SheetProof — Trạng thái Bàn giao & Prompt Mở đầu cho Chat Mới

## 1. Trạng thái Hiện tại của Repo

- **Nhánh & Commit hiện tại**: `main` tại `9965ba6` (`fix: handle union view failures (#23)`). Remote git của nhóm đã được tách để phát triển cá nhân.
- **Trạng thái Code**: **Chưa thực hiện bất kỳ chỉnh sửa code nào cho SheetProof** (đang ở điểm xuất phát sạch ngay trước **Giai đoạn 1**).
- **Trạng thái Kiểm thử**: Bộ test hiện có ở `tests/` gồm **95 unit tests** đang pass (chạy qua `uv run pytest -v tests/`).
- **Tài liệu ngữ cảnh đã chuẩn bị trong repo**:
  - `docs/sheetproof/01_CONTEXT_AND_DECISIONS.md`: định hướng SheetProof, 4 quyết định đã chốt, 2 guardrails bắt buộc và bảng tham chiếu có chọn lọc từ 2 repo ngoài.
  - `docs/sheetproof/02_ROADMAP_CORE_REFACTOR.md`: kiến trúc 2 pha và thiết kế chi tiết 4 giai đoạn Core Refactor.
- **Hai repo tham khảo nằm ngoài thư mục repo này** (chỉ đọc tham chiếu khi cần, không sửa):
  - `/home/diluan/Zalo AIC/zaic2026-datamate` (Giải nhất Fuho)
  - `/home/diluan/Zalo AIC/zalo-ai-challenge-datamate-26` (AIO bản cập nhật)

## 2. Bản đồ nhanh các file `src/` hiện có

| File | Vai trò hiện tại | Tác động ở Core Refactor |
| :--- | :--- | :--- |
| `src/llm.py` | Wrapper `vllm.LLM` in-process | **GĐ 1**: Tách thành `OpenAICompatEngine` + optional `VLLMEngine` |
| `src/ingest.py` | Load CSV/XLSX/SQLite vào DuckDB, `canon_spellings`, `sandbox_db` | **GĐ 2**: Thêm provenance, tách `__excluded`, `order_level`, `canon_staff`, `all_rows` |
| `src/views.py` | Dựng `v_sales`/`v_orders` + watchdog | **GĐ 2**: Thêm `cost`/`qty_recorded`, `add_order_level`, `add_catalog` |
| `src/debts.py` | Dựng `debt_at`/`debt_new`/`debt_repaid` + repeating watchdog | Giữ nguyên lõi an toàn, tái dùng trong `workspace.py` |
| `src/sqlexec.py` | Parse & chạy SQL read-only + repeating watchdog | **GĐ 4**: Vá `asks_change`, thêm `trace`, `answer_warnings`, siết denylist |
| `src/hints.py` | Date anchors, period/grain hints | **GĐ 4**: Thêm `rule_rows()` & `rule_lines()` |
| `src/voting.py` | Bỏ phiếu đồng thuận & `effective_threshold` | **GĐ 4**: Tái dùng trong Anytime Wave Voting |
| `src/schema.py` | 5-pass adaptive schema pruning | Giữ nguyên ưu điểm |
| `src/fewshot.py`, `src/prompts.py`, `src/scoring.py`, `src/pipeline.py`, `src/predict.py` | Pipeline batch & benchmark | Giữ tương thích ngược để chạy đánh giá hồi quy |

---

## 3. Câu Mở đầu cho Chat Mới (Copy-Paste để bắt tay làm GĐ 1)

```text
Mình đang phát triển dự án cá nhân SheetProof (demo web nội bộ hỏi đáp dữ liệu bán lẻ VN có bằng chứng SQL, bảng kết quả và cảnh báo bẫy dữ liệu) trên repo này.

Hãy đọc trước 3 file ngữ cảnh trong thư mục `docs/sheetproof/`:
1. `docs/sheetproof/01_CONTEXT_AND_DECISIONS.md`
2. `docs/sheetproof/02_ROADMAP_CORE_REFACTOR.md`
3. `docs/sheetproof/03_HANDOFF_START_PHASE1.md`

Sau khi đọc xong, hãy bắt tay triển khai **Giai đoạn 1** (`src/llm.py` với `OpenAICompatEngine` + giữ `VLLMEngine` optional tương thích ngược, và tạo mới `src/contracts.py` định nghĩa `TrapWarning`, `SqlExecutionProof`, `ProofResponse`), tuân thủ đủ 2 guardrails đã chốt, viết unit tests đầy đủ và chạy `uv run pytest -v tests/` để xác nhận tất cả test cũ + mới đều xanh (chưa cần commit git).
```
