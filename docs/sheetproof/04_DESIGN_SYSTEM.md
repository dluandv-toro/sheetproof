# SheetProof — Design System, Frontend Stack & Wireframes (`v1`)

> Tài liệu nguồn chân lý cho toàn bộ giao diện **SheetProof** (`web/`). Mọi phiên triển khai UI tiếp theo bắt buộc tuân thủ quy ước stack, palette, typography, wireframe và checklist UX dưới đây.

---

## 1. Frontend Stack & Conventions (Khóa cứng)

Không tự ý thay thế công cụ trong các phiên chat sau:

| Hạng mục | Lựa chọn bắt buộc | Cấm dùng |
| :--- | :--- | :--- |
| **Node runtime** | Quản lý bằng `fnm` (`v26.15.1` mặc định local) | Node toàn cục không qua `fnm` |
| **Package manager** | **`pnpm`** (`>= 12`) | `npm`, `yarn` |
| **Framework** | **Next.js (App Router `src/app/`)** + **TypeScript strict** | Pages Router (`pages/`) |
| **Styling & UI** | **Tailwind CSS** + **`shadcn/ui`** + **`lucide-react`** | Emoji làm icon cấu trúc |
| **Lint & Format** | **`Biome`** (`biome.json`, cấu hình tương thích gọn với code sinh bởi `shadcn/ui`) | `ESLint`, `Prettier` |
| **Data Table** | **`@tanstack/react-table`** bọc trên semantic `<Table>` của `shadcn/ui` | Div grid giả lập bảng |
| **SQL Editor** | **CodeMirror 6 modular** (`@codemirror/view`, `@codemirror/state`, `@codemirror/commands`, `@codemirror/language`, `@codemirror/lang-sql`, `@lezer/highlight` — ~45 KB gzip) trong Client Component `<SqlEditor />` (`ssr: false`) | Monaco Editor (~2 MB), wrapper React cũ xung đột React 19 |
| **Markdown** | **`react-markdown`** + **`remark-gfm`** (render read-only `rulebook.md`) | `dangerouslySetInnerHTML` |
| **API Proxy** | `rewrites` trong `web/next.config.ts`: `/api/:path*` → `${BACKEND_URL ?? "http://127.0.0.1:8000"}/api/:path*` | Gọi thẳng URL hardcoded `localhost:8000` từ browser gây lỗi CORS |

### Quy tắc cấu hình bắt buộc ở Pass 2
1. **Timeout & giới hạn upload 50 MB**:
   - Đặt `experimental.proxyTimeout` >= `300_000` ms (`300s`, đủ cho `mode="thorough"` và upload Excel lớn).
   - **Kiểm tra giới hạn body size 50 MB** khi proxy `POST /api/workspaces` qua `next.config.ts` (bổ sung cấu hình `proxyClientMaxBodySize` hoặc streaming Route Handler fallback nếu Next.js cắt request body lớn trước khi tới FastAPI).
2. **Biome tương thích `shadcn/ui`**: Tắt/nới các rule không cần thiết đối với file sinh tự động (vd `noArrayIndexKey` ở skeleton/static, `useSemanticElements` hoặc override gọn cho `src/components/ui/**` nếu cần), giữ strict cho code nghiệp vụ trong `src/components/sheetproof/**` và `src/lib/**`.
3. **Ranh giới Server / Client Component**: Giữ `page.tsx`, `layout.tsx` và shell tĩnh là Server Component; chỉ gắn `'use client'` ở các leaf component có tương tác (Upload Dialog, Chat Composer, Proof Inspector, SqlEditor, DataTable).
4. **Lệnh verify chuẩn trong `web/`**:
   ```bash
   pnpm biome check . && pnpm typecheck && pnpm build
   ```

---

## 2. Hướng Thẩm Mỹ: Sổ Kiểm Toán Số (Paper-Ledger & Proof Workbench)

Lấy cảm hứng trực tiếp từ case thực tế **`dev_001`** (`So_chi_tiet_ban_hang.xlsx`, **90,297** dòng, `answer=19773`, đồng thuận `2/2` trong `1.93s`, SQL `6.6ms`):

- **Tinh thần chủ đạo**: Giống một **sổ đối chiếu kế toán số hiện đại kết hợp bàn kiểm chứng SQL** — nền giấy ấm, đường kẻ mảnh `1px`, khoảng thở thoáng quanh con số kết quả, bằng chứng đặt **song song** ngay cạnh câu trả lời.
- **Đặc trưng hiển thị cho 2 bẫy thực tế của `dev_001`**:
  1. **`STATUS_FINGERPRINTS` (Mốc đổi nhãn trạng thái)**: Hiển thị bảng đối chiếu hành vi từng nhãn (`label`, `rows`, `orders`, `date_span`, `classification`: `completed` / `ambiguous` / `cancelled` / `returned`) ngay trong thẻ cảnh báo để mắt nhận ra ngay bước ngoặt **`2025-01-01..2025-08-31` (`đã xong`, 36,173 dòng)** → **`2025-09-01..2026-07-08` (`Hoàn thành`, 50,135 dòng)** và nhãn đang giao (`Đang giao hàng`, 47 dòng).
  2. **`EXCLUDED_SUMMARY_ROWS` (Tách dòng phi phá hủy)**: Hiển thị rõ con số **`554 dòng → so_chi_tiet_ban_hang__excluded`** và bảng mẫu `sample_rows` có vết nguồn đầy đủ (`__source_file`, `__source_sheet`, `__source_row`, `__excluded_reason`) kèm các cột dữ liệu khác rỗng.
- **Chống mùi template AI (Anti-patterns bị cấm)**:
  - KHÔNG gradient tím / xanh neon / mesh background.
  - KHÔNG glassmorphism mờ, bóng đổ nặng, hay SaaS card kit rỗng nghĩa.
  - KHÔNG hero banner marketing hay biểu tượng sparkle trang trí.
  - KHÔNG dùng emoji làm icon điều hướng hoặc cảnh báo.
  - KHÔNG giấu cảnh báo bẫy dữ liệu trong tooltip chỉ hiện khi hover.

---

## 3. Palette (6 Mã Hex Cốt lõi), Semantic Tokens & Typography

**Light Mode (Paper-Ledger)** là mặc định duy nhất cho `v1`. Toàn bộ màu định nghĩa bằng CSS custom properties tại `src/app/globals.css` để có thể mở Dark Mode sau mà không sửa component.

### 3.1. Sáu màu cốt lõi + Neutral/Info hỗ trợ

| Vai trò | Hex | Token CSS | Ngữ nghĩa sử dụng |
| :--- | :--- | :--- | :--- |
| **Canvas (Giấy ấm)** | `#F7F7F5` | `--bg-canvas` | Nền trang chính, giảm chói mắt khi đọc bảng dài |
| **Surface (Trắng sạch)** | `#FFFFFF` | `--bg-surface` | Bề mặt thẻ, bảng, khung Inspector *(phụ `--bg-recessed: #F0EFEA` cho `thead`, SQL block)* |
| **Ink Primary (Mực đậm)** | `#132A2E` | `--ink-primary` | Chữ chính, tiêu đề, nút CTA chính *(tương phản > 13:1 trên trắng)* |
| **Verified (Xanh ngọc kiểm toán)** | `#0F766E` | `--status-verified` | `answered`, `completed`, đồng thuận `2/2` *(nền `#ECFDF5`, viền `#A7F3D0`)* |
| **Warning (Hổ phách cảnh báo)** | `#B45309` | `--status-warning` | `warning`, `ambiguous`, `abstain`, `LLM_TIMEOUT` *(nền `#FFFBEB`, viền `#FDE68A`)* |
| **Danger (Đỏ son chặn/lỗi)** | `#B91C1C` | `--status-danger` | `high` trap, Guard 2 chặn SQL (`400`), `error` *(nền `#FEF2F2`, viền `#FECACA`)* |
| *Muted Ink (hỗ trợ)* | `#525B60` | `--ink-muted` | Nhãn phụ, metadata, timestamp *(tương phản > 6.5:1)* |
| *Hairline Border (hỗ trợ)* | `#DDDCD6` | `--border-hairline` | Viền `1px` sắc mảnh chia vùng không cần bóng đổ |
| *Info / Rulebook (hỗ trợ)* | `#1D4ED8` | `--status-info` | `info`, `unanswerable`, chip trích dẫn `rulebook` *(nền `#EFF6FF`, viền `#BFDBFE`)* |

> **Quy tắc mã hóa 3 tín hiệu (Triple-coding)**: Mọi badge/banner trạng thái (`high`, `warning`, `abstain`, `verified`, `info`, `error`) **bắt buộc** kết hợp đủ: **(1) Màu semantic** + **(2) Icon `lucide-react`** (`strokeWidth={1.75}`, `aria-hidden="true"`) + **(3) Nhãn chữ tiếng Việt ngắn**.

### 3.2. Typography (`next/font/google`, `subsets: ["vietnamese", "latin"]`)

- **UI & Tiêu đề**: **`Be Vietnam Pro`** (`400`, `500`, `600`, `700`) — hiển thị sắc nét dấu tiếng Việt (`ư/ơ/đ`, dấu chồng `ễ/ộ/ử`).
- **SQL, Số liệu, Provenance, Mốc ngày**: **`JetBrains Mono`** (`400`, `500`, `600`).
- **Quy tắc số thẳng cột**: Bắt buộc áp dụng **`tabular-nums`** (`font-variant-numeric: tabular-nums`) cho **tất cả** tiền VND, số dòng, số đơn, tỷ lệ %, độ trễ (`1.93s`, `6.6ms`) và tỷ số phiếu (`2/2`, `3/4`).

---

## 4. Wireframe ASCII cho 2 Màn hình Chính

### 4.1. Màn hình (a): Workspace & Data-Trap Audit (`/workspaces/[id]` — tab `Kiểm tra dữ liệu`)

Trên mobile (`< 1024px`), thanh trái chuyển thành Drawer; nội dung chính giữ luồng dọc rõ ràng.

```text
+---------------------------------------------------------------------------------------------------+
| [=] SheetProof   Sổ kiểm toán & bằng chứng SQL                       [LLM: Gemini • Sẵn sàng]     |
+------------------------+--------------------------------------------------------------------------+
| SỔ DỮ LIỆU             | shop_test                                         [ + Tải sổ mới ]       |
|                        | 1 bảng • 90,297 dòng • 2 cảnh báo (0 cao, 2 cần lưu ý)                   |
| [+ Tải sổ mới]         | Semantic: Chưa dựng view (chạy trực tiếp bảng gốc)   [ Mở Hỏi đáp -> ]   |
|                        +--------------------------------------------------------------------------+
| > shop_test            | [ Kiểm tra dữ liệu (2) ]  [ Rulebook nguyên văn ]  [ Cấu trúc bảng ]     |
|   90,297 dòng          +--------------------------------------------------------------------------+
|   [!] 2 lưu ý          | BẪY DỮ LIỆU PHÁT HIỆN TỰ ĐỘNG (0 LLM)           [Tất cả|Cao|Lưu ý|TT]    |
|                        |                                                                          |
|   demo_q1              | +----------------------------------------------------------------------+ |
|   12,450 dòng          | | [!] CẦN LƯU Ý  STATUS_FINGERPRINTS        36,220 dòng • Trạng thái   | |
|   [x] 1 cao  [!] 1     | | Nhãn trạng thái cần đối chiếu rulebook (2 nhãn mơ hồ: đã xong, ...)  | |
|                        | |----------------------------------------------------------------------| |
|   (Di chuột/menu:      | | Nhãn           | Số dòng | Số đơn | Khoảng ngày             | Phân loại| |
|    Xóa sổ có xác nhận) | | Hoàn thành     |  50,135 | 19,773 | 2025-09-01..2026-07-08  | [v] Xong | |
|                        | | đã xong        |  36,173 | 14,165 | 2025-01-01..2025-08-31  | [!] Mơ hồ| |
|                        | | Đã hủy đơn     |   1,442 |    603 | 2025-09-01..2026-07-08  | Hủy      | |
|                        | | khách hủy      |   1,080 |    443 | 2025-01-01..2025-08-31  | Hủy      | |
|                        | | Đã hoàn hàng   |     843 |    338 | 2025-09-01..2026-07-02  | Hoàn     | |
|                        | | hàng trả về    |     577 |    228 | 2025-01-03..2025-08-31  | Hoàn     | |
|                        | | Đang giao hàng |      47 |     14 | 2026-07-06..2026-07-08  | [!] Mơ hồ| |
|                        | +----------------------------------------------------------------------+ |
|                        |                                                                          |
|                        | +----------------------------------------------------------------------+ |
|                        | | [!] CẦN LƯU Ý  EXCLUDED_SUMMARY_ROWS      554 dòng • __excluded      | |
|                        | | Đã tách 554 dòng tổng cộng / header lặp / footer (phi phá hủy)       | |
|                        | |----------------------------------------------------------------------| |
|                        | | File nguồn              | Sheet  | Dòng | Lý do       | Nội dung mẫu | |
|                        | | So_chi_tiet_ban_hang... | Sheet1 |  139 | footer_note | Tổng trang.. | |
|                        | | So_chi_tiet_ban_hang... | Sheet1 |  284 | footer_note | Tổng trang.. | |
|                        | +----------------------------------------------------------------------+ |
|------------------------|                                                                          |
| API: /api/health (OK)  | * Tab "Rulebook nguyên văn": Toggle [Bản định dạng | Văn bản thô],       |
| Read-only DuckDB 2.0   |   chỉ đọc 100% — hệ thống không tự chỉnh sửa quy tắc của bạn.            |
+------------------------+--------------------------------------------------------------------------+
```

### 4.2. Màn hình (b): Q&A Workbench (`/workspaces/[id]` — tab `Hỏi đáp & Bằng chứng`)

Desktop chia 2 cột: **Trái ~42%** (luồng hội thoại + composer IME-safe Enter), **Phải ~58%** (Proof Inspector đồng bộ theo câu trả lời đang chọn). Mobile chuyển thành 2 tab `Hỏi đáp` / `Bằng chứng`.

```text
+------------------------------------------+--------------------------------------------------------+
| <- shop_test  [Kiểm tra dữ liệu] [Hỏi]  | PROOF INSPECTOR — Câu #1                               |
+------------------------------------------+--------------------------------------------------------+
| HỘI THOẠI                                | [v] ĐÃ KIỂM CHỨNG  [2/2 đồng thuận]  1.93s  •  2 calls |
|                                          | Kết quả:  19,773                                       |
| +--------------------------------------+ | Quy tắc áp dụng: [Doanh thu: chỉ tính đơn Hoàn thành]  |
| | Bạn: Có bao nhiêu đơn "Hoàn thành"?  | +--------------------------------------------------------+
| |--------------------------------------| | [ Bằng chứng SQL & Bảng ] [ Đồng thuận & QT ] [ SQL ]  |
| | 19,773   [v 2/2]  1.93s  SQL 6.6ms   | +--------------------------------------------------------+
| | * Đang xem bằng chứng bên phải       | | SQL ĐÃ THỰC THI (Read-only)      [Sao chép] [Mở ở SQL]|
| +--------------------------------------+ | | SELECT COUNT(DISTINCT "Mã đơn hàng")                 |
|                                          | | FROM so_chi_tiet_ban_hang                            |
| Gợi ý nhanh:                             | | WHERE "Trạng thái" = 'Hoàn thành'                    |
| [Doanh thu theo tháng] [Đếm đơn đã xong] | +--------------------------------------------------------+
|                                          | | BẢNG KẾT QUẢ (1 dòng • 6.6ms)                        |
| +--------------------------------------+ | | count_distinct_ma_don_hang                           |
| | Chế độ: [Nhanh (2+2) v]              | | |                     19,773  (JetBrains Mono right) |
| | Ngày chốt: [2026-07-08]              | | +--------------------------------------------------------+
| |--------------------------------------| | [v] Cảnh báo đi kèm (2 lưu ý cấp sổ dữ liệu)           |
| | Hỏi bằng tiếng Việt...               | | [>] Lập luận mô hình (ẩn mặc định, mở khi cần)         |
| | Enter để gửi • Shift+Enter xuống dòng| +--------------------------------------------------------+
| |                          [ Gửi -> ]  |
| +--------------------------------------+
```

#### Trạng thái đặc biệt trong Proof Inspector: `abstain` (Bất đồng luồng SQL)

```text
+---------------------------------------------------------------------------------------------------+
| [!] CHƯA ĐỦ ĐỒNG THUẬN (abstain) — Tìm thấy 2 kết quả đối lập, không tự chọn số                  |
+---------------------------------------------------------------------------------------------------+
| PHÂN BỔ PHIẾU (vote_groups)                                                                       |
|  Nhóm A: 19,773  (2 phiếu • mẫu #0, #2)     |  Nhóm B: 33,938  (2 phiếu • mẫu #1, #3)            |
|  [ Mở SQL nhóm A trong Playground ]         |  [ Mở SQL nhóm B trong Playground ]                |
|---------------------------------------------------------------------------------------------------|
| Gợi ý kiểm chứng: Đối chiếu STATUS_FINGERPRINTS — nhóm B gộp thêm nhãn 'đã xong' (14,165 đơn).   |
+---------------------------------------------------------------------------------------------------+
```

#### Tab `SQL Playground` (Chỉ đọc — Guard 2)

```text
+---------------------------------------------------------------------------------------------------+
| [Lock] CHẾ ĐỘ CHỈ ĐỌC (Read-only Sandbox)                           Ctrl/Cmd+Enter  [ Chạy SQL ] |
|---------------------------------------------------------------------------------------------------|
| 1 | SELECT replace(strip_accents(lower("Trạng thái")), 'đ', 'd') AS tt,                           |
| 2 |        COUNT(DISTINCT "Mã đơn hàng") AS so_don                                                |
| 3 | FROM so_chi_tiet_ban_hang GROUP BY 1 ORDER BY 2 DESC;                                         |
|---------------------------------------------------------------------------------------------------|
| • Khi vi phạm Guard 2 (HTTP 400): Banner ĐỎ [ShieldAlert] "Đã chặn theo chế độ chỉ đọc: ..."     |
| • Khi lỗi cú pháp DuckDB (HTTP 200 + error): Alert HỔ PHÁCH/ĐỎ gọn ngay dưới editor, không crash |
| • Thành công: @tanstack/react-table (sticky thead, sort cột, tabular-nums, scroll shadow)         |
+---------------------------------------------------------------------------------------------------+
```

---

## 5. Quy tắc Copywriting tiếng Việt & UX / Accessibility Checklist

### 5.1. Từ điển Microcopy thống nhất (Ngắn, rõ, sát nghiệp vụ bán lẻ VN)

| Thuật ngữ backend | Nhãn hiển thị UI |
| :--- | :--- |
| `answered` | **Đã kiểm chứng** |
| `abstain` | **Chưa đủ đồng thuận** *(kèm số nhóm đối lập)* |
| `unanswerable` | **Chưa đủ dữ liệu để trả lời** |
| `error` | **Không thể hoàn tất truy vấn** |
| `high` / `warning` / `info` | **Cần xử lý** / **Cần lưu ý** / **Thông tin** |
| `mode: "fast"` / `"thorough"` | **Nhanh (2+2)** / **Kiểm toán sâu (8+4)** |
| Guard 2 (`HTTP 400` ở `/sql`) | **Đã chặn theo chế độ chỉ đọc** |
| `HTTP 503` (chưa cấu hình LLM) | **Chưa cấu hình mô hình LLM** *(vẫn xem bẫy và chạy SQL được)* |
| `HTTP 502` / `504` | **Máy chủ LLM trả lỗi** / **Quá thời gian chờ LLM** |
| `EXCLUDED_SUMMARY_ROWS` | **Dòng đã tách khỏi tính toán** *(giữ nguyên vết nguồn)* |
| `STATUS_FINGERPRINTS` | **Dấu vết nhãn trạng thái** |
| `missing_filter_values` | **Giá trị lọc không khớp dữ liệu** *(kèm gợi ý gần đúng)* |

### 5.2. Checklist Kỹ thuật & Trải nghiệm Bắt buộc

- [ ] **IME-safe Enter cho tiếng Việt (Telex/VNI)**: Trong `<textarea>` hỏi đáp, **chỉ gửi** khi `!e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229 && !isComposingRef.current` (bắt cả `onCompositionStart` / `onCompositionEnd`).
- [ ] **Resilient Badges / Chips**: Luôn dùng `whitespace-nowrap`, `min-w-0`; tên file/cột quá dài phải rút gọn an toàn kèm khả năng mở xem đầy đủ bằng click/bàn phím (không phụ thuộc `title` hover-only).
- [ ] **Accessible Responsive Data Tables**: Dùng semantic `<table>/<thead>/<tbody>/<th>`, bọc trong vùng cuộn có `tabIndex={0}`, `role="region"`, `aria-label`; sticky `thead`; căn phải số liệu `tabular-nums`; thêm gợi ý bóng cuộn (scrollability shadow hint) cho bảng rộng.
- [ ] **Form & Validation**: Mọi input/select đều có `<label>` hiển thị rõ (không dùng placeholder thay label); chỉ hiện lỗi sau khi người dùng tương tác/submit (`:user-invalid`, `aria-invalid`, `aria-describedby` chỉ gắn khi lỗi hiển thị).
- [ ] **Live status & Motion**: Dùng **một** vùng `role="status"` (`aria-live="polite"`) cho cập nhật bất đồng bộ (chạy SQL / hoàn tất hỏi đáp); tôn trọng `prefers-reduced-motion: reduce`; mọi control tương tác có `focus-visible:ring-2` rõ ràng và `cursor-pointer`.
- [ ] **Bảo vệ dữ liệu**: Không lưu hay hiển thị `OPENAI_API_KEY`; mọi nút xóa workspace phải qua `Dialog` xác nhận.

---

## 6. Tự Phản Biện & Cắt bỏ Chi tiết Thừa trước khi Code

| Hạng mục cân nhắc | Quyết định cho `v1` | Lý do |
| :--- | :--- | :--- |
| Dark Mode | **Hoãn sang sau v1** | Tối ưu tương phản kiểm toán sắc nét trên Light Paper-Ledger trước; tokens CSS đã sẵn để thêm Dark Mode không tốn công refactor. |
| Biểu đồ tròn/cột trên màn Audit | **Bỏ** | Bảng `STATUS_FINGERPRINTS` có `tabular-nums` + `date_span` phơi bày bước ngoặt `2025-09-01` nhanh và chính xác hơn biểu đồ. |
| Trình sửa `rulebook.md` trên web | **Bỏ** | Tuân thủ chặt Guard 2 — hệ thống không tự sửa/ghi đè rulebook người dùng. |
| Giả lập streaming token | **Bỏ** | Backend trả `ProofResponse` nguyên khối sau Wave Voting; hiển thị tiến trình trung thực (*"Đang chạy 2 luồng SQL độc lập..."*). |
| Monaco Editor | **Bỏ** | Nặng ~2 MB và phức tạp với Next.js/React 19; CodeMirror 6 modular (~45 KB gzip) đủ highlight SQL, line numbers, `Cmd/Ctrl+Enter` và read-only mode. |
| Tự động gọi `build_views=true` lúc upload | **Mặc định tắt (`false`)** | Upload trả về `<2s` (0 LLM calls), hiển thị Data-Trap Dashboard ngay kể cả khi chưa cấu hình API key. |

---

## 7. Lộ trình Triển khai `web/` (Pass 2 – Pass 5 — Hoàn tất v1)

- **Pass 1** *(Done)*: Tạo tài liệu Design System & Wireframes (`04_DESIGN_SYSTEM.md`).
- **Pass 2** *(Done)*: Khởi tạo `web/` (`fnm` + `pnpm`, Next.js App Router, Tailwind CSS v4, `shadcn/ui` v4, Biome, CodeMirror 6 modular, `@tanstack/react-table` v9, `react-markdown`), cấu hình `next.config.ts` (`rewrites` + `proxyTimeout: 300_000` + `proxyClientMaxBodySize: "60mb"`), cập nhật `.gitignore` (`/workspaces/`, `web/node_modules/`, `web/.next/`, `web/out/`), tạo `src/lib/types.ts`, `api.ts`, `format.ts`.
- **Pass 3** *(Done)*: Màn **(a) Workspace & Data-Trap Audit** (`/`, `/workspaces/[id]`: Upload Dialog, Delete Confirm Dialog, `STATUS_FINGERPRINTS`, `EXCLUDED_SUMMARY_ROWS`, Rulebook viewer, Schema tables).
- **Pass 4** *(Done)*: Màn **(b) Q&A Workbench** (`/workspaces/[id]/ask`: IME-safe Enter composer, `vote_groups`/`alternative_proofs` khi `abstain`, SQL Proof + Evidence Table, Read-only SQL Playground với CodeMirror 6).
- **Pass 5** *(Done)*: Kiểm thử E2E trên trình duyệt thật với `shop_test` (`dev_001`) ở desktop `1440×900` và mobile `390×844` + đồng bộ stack/lệnh verify FE vào root `AGENTS.md`.
