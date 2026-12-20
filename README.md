# SheetProof

**Hỏi đáp dữ liệu bán lẻ Việt Nam có bằng chứng SQL, bảng đối chiếu và cảnh báo bẫy dữ liệu.**

SheetProof là ứng dụng web nội bộ phát triển từ lõi **DataMate** (bài thi Zalo AI Challenge 2026), thiết kế để kế toán, chủ cửa hàng và đội vận hành kiểm tra file Excel/CSV/SQLite bán lẻ lộn xộn mà **không bao giờ đoán mò con số**: mọi câu trả lời đều kèm câu SQL gốc, bảng kết quả kiểm chứng (xuất được CSV UTF-8 BOM), lịch sử hội thoại theo từng sổ và cảnh báo các bẫy dữ liệu thực tế.

---

## Tính năng chính

- **Quét bẫy dữ liệu 0-LLM (`src/traps.py`):** Tự động tách phi phá hủy dòng tổng cộng, tiêu đề lặp, footer và dòng xuất trùng lặp sang `<table>__excluded` (giữ nguyên vết `__source_file`, `__source_sheet`, `__source_row`). Phát hiện lệch đơn vị tính (`MIXED_UNIT_PRICE_SPREAD`), cột cấp đơn lặp lại (`ORDER_LEVEL_REPEAT`), và dấu vết nhãn trạng thái mơ hồ theo mốc thời gian (`STATUS_FINGERPRINTS`).
- **Hỏi đáp tiếng Việt có bằng chứng SQL (`src/engine.py`):** Hỗ trợ gõ tiếng Việt IME-safe (Telex/VNI), sinh nhiều luồng SQL độc lập và bỏ phiếu đồng thuận (`Nhanh 2+2` / `Kiểm toán sâu 8+4`). Khi các luồng mâu thuẫn sẽ chủ động `abstain` và mở bảng so sánh song song.
- **Lịch sử hội thoại bền vững theo sổ (`workspaces/<id>/history.jsonl`):** Chuyển tab hoặc bấm `F5` không mất cuộc chat đang dở; có nút **Cuộc chat mới** để xóa sạch lịch sử của sổ hiện tại.
- **Tối ưu ngữ nghĩa theo yêu cầu (`POST /api/workspaces/{id}/build-semantic`):** Dựng `v_sales` / `v_orders` và macro công nợ (`debt_at` / `debt_new`) sau khi upload mà không đụng tới dữ liệu gốc hay `rulebook.md`.
- **SQL Playground chỉ đọc (CodeMirror 6):** Cây Schema bên trái có ô lọc bảng/cột, click tên bảng để nạp `SELECT * ... LIMIT 20;`, click tên cột để chèn vào editor, hỗ trợ hàm tiếng Việt (`replace(strip_accents(...), 'đ', 'd')`), và nút **Xuất CSV** (UTF-8 BOM, chống CSV Formula Injection nhưng giữ nguyên số âm).
- **Giao diện Paper-Ledger / Warm Ink:** Hỗ trợ **Sáng | Tối | Hệ thống**, thanh kéo resize linh hoạt giữa khung Chat và Proof Pane.

---

## Kiến trúc tinh gọn (0 DB ngoài)

Không dùng Postgres, Redis hay MongoDB — toàn bộ dữ liệu nằm gọn trên local disk (`workspaces/<id>/`):

```text
Browser (Next.js App Router + TypeScript + Tailwind v4 + CodeMirror 6)
   │  /api/* rewrite proxy (next.config.ts, upload tới 50 MB)
   ▼
FastAPI Backend (src/api.py — stateless)
   ├── WorkspaceManager (src/workspace.py)
   │     ├── shop.duckdb       # DuckDB 2.0 mở ở chế độ read-only khi hỏi đáp/SQL
   │     ├── meta.json         # Schema, provenance, trạng thái semantic layer
   │     ├── traps.json        # Cảnh báo bẫy dữ liệu
   │     ├── rulebook.md       # Quy tắc nghiệp vụ nguyên văn (chỉ đọc)
   │     └── history.jsonl     # Lịch sử hội thoại theo workspace
   └── ProofEngine (src/engine.py)
         └── OpenAICompatEngine (Gemini / OpenRouter / Ollama / vLLM)
```

---

## Chạy nhanh trong 3 bước

1. **Cấu hình `.env`** (không commit key thật):
   ```bash
   cp .env.example .env
   # Điền OPENAI_BASE_URL, OPENAI_API_KEY, MODEL_NAME
   # Ví dụ Gemini OpenAI-compat: https://generativelanguage.googleapis.com/v1beta/openai
   ```
2. **Cài đặt dependencies:**
   ```bash
   uv sync --extra web
   pnpm --dir web install
   ```
3. **Khởi động đồng thời Backend + Frontend:**
   ```bash
   ./dev.sh
   ```
   - Frontend: `http://127.0.0.1:3000`
   - Backend API & Swagger: `http://127.0.0.1:8000/docs`
   - Nhấn `Ctrl+C` để tắt sạch cả hai tiến trình.

---

## Đánh giá & Số liệu kiểm chứng

Hai số liệu dưới đây được tách bạch rõ để minh bạch về mô hình và điều kiện đo:

### 1. Lõi tiền thân — DataMate (`Qwen/Qwen3.5-9B v8`, Zalo AI Challenge 2026)

| Hệ thống | Mô hình | Chế độ | Điểm leaderboard (Penalized Accuracy) |
| --- | --- | --- | ---: |
| DataMate `v8` (tiền thân) | `Qwen/Qwen3.5-9B` (BF16, offline 2× RTX 5090) | `k=8` + `think_k=4`, có `views` + `debts` | **0.853** |

*(Code chạy offline Docker/vLLM và manifest cũ vẫn được giữ tương thích trong `src/pipeline.py`, `predict.sh`, `Dockerfile`, `model_manifest.json`.)*

### 2. SheetProof Web — Đánh giá tương tác (`data/train/`)

| Hạng mục kiểm thử | Cấu hình | Kết quả |
| --- | --- | --- |
| Audit parser & formatter UI (`web/src/lib/answer.ts`) | 0-LLM, toàn bộ **3.000** đáp án `data/train/answers.jsonl` + 8 edge cases | **3.000 / 3.000** (`0` crash, `0` `[object Object]`, `0` `NaN`/`undefined`) |
| Hỏi đáp end-to-end (8 kiểu đáp án × 2 shop: `biz_109` Excel, `biz_123` SQLite) | `models/gemini-3.5-flash-lite`, `mode="fast"`, **`build_views=false`**, **`build_debts=false`** | **13 / 16 (81,25%)** — `biz_109` đạt **8/8 (100%)**, `biz_123` đạt **5/8** *(3 câu lệch đều thuộc nghiệp vụ công nợ khi chưa bật `build_debts`)* |

---

## Cơ chế an toàn (Guard 1 & Guard 2)

- **Guard 1 — Ngân sách & Timeout cứng ở `fast`:** Khóa tối đa `6` lượt gọi LLM (`wave1=2`, `wave2=+2`), `max_repairs=1`, `call_timeout_s=30s`, `total_timeout_s=90s`.
- **Guard 2 — DuckDB 2.0 Read-Only Sandbox:** Khi hỏi đáp và chạy SQL Playground, cơ sở dữ liệu mở `read_only=True`; bộ kiểm tra `sqlexec.validate_readonly_sql()` chặn mọi lệnh ghi (`INSERT`, `UPDATE`, `DELETE`, `CREATE`, `DROP`, `ATTACH`, `COPY`, `LOAD`, `PRAGMA`) và chặn hàm đọc file hệ thống, đồng thời không bao giờ tự ghi đè `rulebook.md`.

---

## Cấu trúc thư mục

```text
.
├── src/
│   ├── api.py             # FastAPI backend mỏng (workspaces, ask, sql, history, build-semantic)
│   ├── engine.py          # ProofEngine: Anytime Wave Voting + Guard 1
│   ├── workspace.py       # Quản lý DuckDB workspace, semantic cache & history.jsonl
│   ├── traps.py           # Quét bẫy dữ liệu 0-LLM (provenance, duplicate, mixed-unit, status)
│   ├── llm.py             # OpenAICompatEngine (timeout cứng) + VLLMEngine (optional)
│   ├── contracts.py       # TrapWarning, SqlExecutionProof, ProofResponse
│   ├── scoring.py         # Penalized Accuracy scorer (hỗ trợ cả alias dict và alias theo dòng)
│   └── ...                # ingest, views, debts, values, sqlexec, hints, prompts, pipeline
├── web/                   # Frontend Next.js App Router + Tailwind CSS v4 + shadcn/ui + Biome
├── tests/                 # Unit & integration tests (pytest)
├── docs/sheetproof/       # Quyết định kiến trúc, roadmap & design system
├── assets/fewshot_bank.jsonl
├── dev.sh                 # Chạy đồng thời Backend + Frontend bằng 1 lệnh
└── pyproject.toml         # Deps Python + extras [web] và [llm]
```

---

## Lệnh kiểm thử

```bash
# Backend
uv run pytest -v tests/

# Frontend (unit tests, lint/format, typecheck, build)
pnpm --dir web test
pnpm --dir web biome check .
pnpm --dir web typecheck
pnpm --dir web build
```
