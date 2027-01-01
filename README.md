<p align="center">
  <img src="web/public/logo.svg" width="54" height="54" alt="SheetProof logo" />
</p>

<h1 align="center">SheetProof</h1>

<p align="center">
  <strong>Verifiable spreadsheet Q&amp;A with read-only DuckDB SQL proof, evidence tables, and deterministic data-trap auditing.</strong>
</p>

<p align="center">
  <a href="https://github.com/dluandv-toro/sheetproof/actions/workflows/ci.yml">
    <img src="https://github.com/dluandv-toro/sheetproof/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://sheetproof-eta.vercel.app/">
    <img src="https://img.shields.io/badge/Live_Demo-Browser_Wasm-0F6B5B?style=flat" alt="Live Demo" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-10201C?style=flat" alt="MIT License" />
  </a>
</p>

<p align="center">
  <a href="https://sheetproof-eta.vercel.app/"><strong>Try Live Demo (Zero-Backend DuckDB-Wasm) →</strong></a><br />
  <sub>Runs 100% in your browser via OPFS — click <em>Load Demo Retail Ledger</em> to audit a synthetic retail workbook with no API key required.</sub>
</p>

---

SheetProof lets analysts, shop owners, and operations teams interrogate messy Excel, CSV, Parquet, and SQLite retail workbooks without guessing numbers. Every answer ships with the exact read-only SQL query, an exportable evidence table, multi-run consensus details, and automated warnings for hidden spreadsheet traps — with full support for both **English** and **Vietnamese** questions and data (including Telex/VNI IME input and optional voice dictation).

<p align="center">
  <img src="docs/assets/audit-traps.png" alt="SheetProof Data-Trap Audit view showing MIXED_UNIT_PRICE_SPREAD and STATUS_FINGERPRINTS on the synthetic retail ledger" width="100%" />
</p>

<p align="center">
  <sub><em>Data-Trap Audit on the synthetic <strong>Tạp Hóa Minh An (Demo)</strong> ledger — automatically flags mixed unit prices (23.92× spread) and a mid-year status shift (<code>đã xong</code> → <code>Hoàn thành</code>).</em></sub>
</p>

---

## Dual-Engine Architecture

SheetProof decouples the UI from execution through a single `ExecutionAdapter` boundary (`web/src/adapters/`), letting you run **the exact same workspace, trap audit, and SQL Playground UI** either against a Python backend or completely server-free inside the browser.

| Capability | Server Mode (FastAPI + DuckDB 2.0) | Browser Wasm Mode (DuckDB-Wasm + OPFS) |
| :--- | :--- | :--- |
| **Hosting cost** | Small CPU container (e.g., HF Spaces free tier) | **\$0 static hosting** (Vercel / CDN) |
| **Supported inputs** | `.xlsx`, `.csv`, `.sqlite`, `.db`, `.md` rulebook | Multi-sheet `.xlsx` (≤15 MB / 12 sheets / 100K rows), `.csv`, `.parquet`, `.md`/`.txt` Documents (`Rulebook` + `Notes`) *(+ 1-click demo)* |
| **Persistence** | Per-workspace `shop.duckdb` + SQLite WAL `app.db` | Per-workspace **OPFS** `.duckdb` + IndexedDB fallback |
| **Data-Trap Audit** | 0-LLM deterministic scanner (`src/traps.py`) | 0-LLM DuckDB-Wasm scanner (`browser-traps.ts`) |
| **SQL Guardrails** | `sqlglot` DuckDB AST validator + `read_only=True` | Client-side fail-closed read-only SQL guard |
| **LLM Integration** | Server `.env` (`OpenAI-compat` / optional `vLLM`) | Optional **BYOK** key in tab-scoped `sessionStorage` *(preferences in `localStorage`)* |
| **Streaming & Extras** | SSE `/ask/stream`, semantic views, voice dictation | Client-side streaming, offline synthetic `demo_retail.csv`, **BYOK Gemini voice dictation** (`gemini-transcribe-1`) |

```text
Browser SPA (Vite 8 · React 19 · TanStack Router & Query · Tailwind v4 · CodeMirror 6)
   │
   └── ExecutionAdapter (web/src/adapters/types.ts)
         ├── ServerExecutionAdapter ── /api/* proxy or VITE_API_BASE_URL ──► FastAPI (src/api.py)
         │                                                                      ├── ControlPlaneStore (workspaces/app.db, SQLite WAL)
         │                                                                      ├── WorkspaceManager (workspaces/<id>/shop.duckdb)
         │                                                                      └── ProofEngine (sqlglot AST guard + SSE voting)
         │
         └── BrowserExecutionAdapter ── single-threaded DuckDB-Wasm (eh) ──► OPFS (.duckdb) + IndexedDB metadata
                                         (no COOP/COEP headers required)        └── Optional BYOK LLM (direct HTTPS fetch)
```

---

## Highlights

- **0-LLM Data-Trap Auditing** — Non-destructively isolates titles, subtotals, footers, and duplicate export rows into `<table>__excluded` companion tables while preserving `__source_file`, `__source_sheet`, and `__source_row` provenance. Flags mixed unit prices (`MIXED_UNIT_PRICE_SPREAD`), repeated order-level columns (`ORDER_LEVEL_REPEAT`), and mid-year status label shifts (`STATUS_FINGERPRINTS`).
- **Multi-Run SQL Consensus & SSE Streaming** — Generates independent DuckDB queries with Anytime Wave Voting (**Fast** `2+2` early-stop / **Deep** `8+4`), streamed live with Stop/Cancel support. When streams disagree or return empty results, SheetProof abstains and shows side-by-side SQL comparisons instead of fabricating a figure.
- **Read-Only SQL Playground & Lineage** — Lazy-loaded CodeMirror 6 editor with collapsible schema explorer, auto-detected Recharts charts, column quick statistics drawer, `Run` button with OS-aware hover shortcut tooltip, SQL lineage chips (tables & columns), accent-insensitive Vietnamese helpers (`replace(strip_accents(...), 'đ', 'd')`), and UTF-8 BOM CSV export with formula-injection protection.
- **SQLite Control-Plane & Nested Threads** — Server mode tracks workspaces, multi-thread conversations, and message proofs in `workspaces/app.db` (WAL mode) with client-side Markdown export (`.md`), non-destructive renaming (`PATCH /api/workspaces/{id}`), and optional semantic view/debt builders (`POST /api/workspaces/{id}/build-semantic`).
- **Balanced 80-Question Fast Evaluation** — Reproducible stratified harness (`scripts/eval_benchmark.py`) scored via `src/scoring.py`: **92.5% Exact Match** / **96.1% Answered Precision** across 28 shops (`2.36 s` median latency, `2.30` avg calls; 24-q Before → After improved **75.0% → 87.5%**) — see [docs/EVALUATION.md](docs/EVALUATION.md).
- **Sage & Emerald Editorial UI (v6)** — Forest-Slate Crisp White Light and 4-level Obsidian Graphite Dark modes using `Newsreader`, `Inter`, and `JetBrains Mono`, GPU-composited Scene 2 interactive overview with Recharts benchmarks, Linear-style flat Data Traps triage, Master-Detail Schema Explorer, Hex/Perplexity answer-first Ask feed with split SQL & Evidence Proof pane, 2-column footerless Settings, standalone Local Profile dialog, `⌘/Ctrl+K` Command Palette with OS-aware hover shortcuts, and hairline `2px` progress feedback during first-visit DuckDB-Wasm loading.

<p align="center">
  <img src="docs/assets/sql-playground.png" alt="SheetProof Read-only SQL Playground executing an accent-insensitive Vietnamese DuckDB query" width="100%" />
</p>

<p align="center">
  <sub><em>Read-only SQL Playground in Browser Wasm mode running accent-insensitive Vietnamese grouping (<code>replace(strip_accents(lower("Trạng thái")), 'đ', 'd')</code>) directly against OPFS storage.</em></sub>
</p>

---

## Quick Start

### Prerequisites
- Python `3.14+` and [`uv`](https://docs.astral.sh/uv/)
- Node.js `26+` (LTS) and [`pnpm`](https://pnpm.io/) (`>= 12`)

### Run Locally in 3 Steps

1. **Configure environment variables** (never commit `.env`):
   ```bash
   cp .env.example .env
   # Set OPENAI_BASE_URL, OPENAI_API_KEY, and MODEL_NAME
   # Note: Upload, 0-LLM trap scanning, SQL Playground, and Browser Wasm mode work without LLM keys.
   ```
2. **Install dependencies:**
   ```bash
   uv sync --extra web
   pnpm --dir web install
   ```
   *(Optional local GPU `VLLMEngine` dependencies live in an isolated, lockfile-managed project at [`llm/`](llm/) so CUDA/`vllm` packages are never pulled into the web/Docker environment. Install locally with `uv sync --directory llm --locked`.)*
3. **Start both services together:**
   ```bash
   ./dev.sh
   ```
   - Web UI: `http://localhost:5173` *(switch between **Server** and **Browser Wasm** live in Settings)*
   - FastAPI & Swagger UI: `http://127.0.0.1:8000/docs`
   - Press `Ctrl+C` to stop both processes cleanly.

---

## Safety Guardrails

- **Guard 1 — Hard Call & Timeout Caps**: Fast mode enforces bounded LLM calls (`max_llm_calls=6`, `wave1=2`, `wave2=+2`), `max_repairs=1`, `call_timeout_s=30s`, and `total_timeout_s=90s`.
- **Guard 2 — Read-Only DuckDB Sandbox**: Every Q&A and SQL Playground query runs inside a read-only sandbox (`read_only=True`, `enable_external_access = false`, repeating `0.1s` watchdog `db.interrupt()` in Server mode) with fail-closed validation blocking multi-statements, DDL/DML writes, writable CTEs, `SELECT INTO`, single-quoted replacement scans (`FROM '/etc/hosts'`), and filesystem/network functions (`read_csv`, `read_parquet`, `read_json`, `glob`, `sqlite_scan`, etc.). Uploaded rulebooks are stored verbatim and never silently overwritten.

---

## Operations & Security (Server Mode)

- **Optional Bearer Auth (`SHEETPROOF_API_TOKEN`)**: Leave empty in local development (auth disabled). When set, every `/api/*` endpoint except `/api/health` and `OPTIONS` CORS preflights requires `Authorization: Bearer <token>` (constant-time `hmac.compare_digest`). `CORSMiddleware` runs outermost so `401` rejections still carry CORS headers. Intended for private internal Server-mode / reverse-proxy deployments — **never** embed this token in a public static frontend bundle.
- **Structured Request Logging**: `src/api.py` logs JSON `http_request` events (`method`, `path`, `status`, `elapsed_ms`) and masks configured API keys/tokens before logging LLM or SSE errors.
- **WAL-Safe Backups (`scripts/backup_workspaces.py`)**:
  ```bash
  uv run python scripts/backup_workspaces.py --source workspaces --keep 7
  ```
  Uses SQLite's online `.backup()` API for `app.db`, copies all workspace directories, and writes a SHA-256 `backup_manifest.json`.

---

## Project Structure

```text
.
├── .github/
│   ├── dependabot.yml         # Weekly grouped updates (uv /, uv /llm, npm, github-actions)
│   └── workflows/ci.yml       # CI: ruff, pyright, pytest-cov, web checks, E2E, Docker smoke, dependency-review
├── assets/
│   └── fewshot_bank.jsonl     # Canonical SQL few-shot retrieval bank
├── docs/
│   ├── assets/                # Synthetic demo UI screenshots embedded in README
│   ├── DESIGN_SYSTEM.md       # Sage & Emerald Editorial (v6) tokens, elevation & motion
│   └── EVALUATION.md          # Balanced 80-question benchmark report & error analysis
├── llm/
│   ├── pyproject.toml         # Isolated optional GPU vLLM backend manifest
│   └── uv.lock                # Isolated lockfile for local vLLM dependencies
├── scripts/
│   ├── build_demo_parquet.py  # Generates 100% synthetic Browser Wasm demo dataset
│   ├── backup_workspaces.py   # WAL-safe online backup CLI for app.db & workspaces/
│   └── eval_benchmark.py      # Balanced stratified evaluation harness & Markdown reporter
├── src/
│   ├── api.py                 # FastAPI endpoints, structured logging & optional Bearer auth
│   ├── store.py               # SQLite WAL control-plane (workspaces/app.db)
│   ├── engine.py              # ProofEngine: Anytime Wave Voting, SSE stream & Guard 1
│   ├── workspace.py           # DuckDB workspace lifecycle, rename & control-plane sync
│   ├── ingest.py              # Non-destructive Excel/CSV/SQLite ingestion (pandas 3 + calamine)
│   ├── traps.py               # 0-LLM deterministic data-trap detectors
│   ├── sqlexec.py             # Read-only DuckDB execution, sqlglot AST guard & lineage
│   ├── context.py             # Multi-turn follow-up question rewriter
│   ├── contracts.py           # Shared response & proof data structures
│   ├── llm.py                 # OpenAI-compatible HTTP client (+ optional vLLM)
│   ├── views.py / debts.py    # Optional semantic sales views & debt macros
│   └── ...                    # hints, prompts, values, voting, fewshot, schema, scoring, utils
├── tests/                     # Pytest unit, API, AST guard, SSE, store & backup tests
├── web/
│   ├── index.html             # Vite SPA entry, Google Fonts, FOUC-free theme init
│   ├── vite.config.ts         # Vite 8 config + /api proxy + duckdb-wasm sourcemap filter
│   ├── vercel.json            # SPA rewrite config for Vercel static hosting
│   ├── playwright.config.ts   # Playwright Chromium E2E configuration
│   ├── e2e/                   # Zero-backend Browser Wasm golden E2E spec
│   ├── public/                # icon.svg, logo.svg, _redirects & synthetic demo/ assets
│   └── src/
│       ├── main.tsx           # QueryClient, AdapterProvider, RouterProvider
│       ├── router.tsx         # TanStack Router route definitions
│       ├── globals.css        # Sage & Emerald Editorial (v6) tokens & Tailwind v4
│       ├── adapters/          # ExecutionAdapter + Server & Browser (DuckDB-Wasm) adapters
│       ├── components/        # layout, home, audit, ask, sql, shared, ui
│       └── lib/               # API client, SSE parser, Markdown/CSV export, queries, prefs, tests
├── Dockerfile                 # Lightweight CPU-only FastAPI + DuckDB image
├── dev.sh                     # Local dual-server launcher
├── pyproject.toml             # Python manifest, [web] extra, ruff, pyright & pytest-cov config
└── uv.lock                    # Reproducible Python lockfile
```

---

## Deployment

### 1. Zero-Backend Static Deploy (Browser Wasm — \$0 Server)
- **Vercel** (live at [`sheetproof-eta.vercel.app`](https://sheetproof-eta.vercel.app/)): import repo, set **Root Directory** to `web`, **Build Command** `pnpm build`, **Output Directory** `dist`, and env `VITE_ENGINE_DEFAULT=browser`. SPA routing is handled by `web/vercel.json`.
- **Cloudflare Pages**: `web/public/_redirects` ships SPA fallback (`/* /index.html 200`). *(Note: Cloudflare Pages free tier caps individual assets at 25 MiB, while the bundled single-threaded `duckdb-eh.wasm` asset is ~35 MiB raw / ~8.2 MiB gzip.)*

### 2. Split Full-Stack Deploy (Vercel Frontend + Docker Backend)
- **Backend — Hugging Face Spaces (Docker SDK, Free — 2 vCPU / 16 GB RAM)**: deploy the root CPU-only `Dockerfile` with `PORT=7860`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `MODEL_NAME`, and `SHEETPROOF_CORS_ORIGINS=https://<your-vercel-app>.vercel.app`. *(Free container storage is ephemeral — `/app/workspaces` resets on restart/rebuild.)*
- **Frontend — Vercel (Hobby)**: set **Root Directory** to `web` and env `VITE_API_BASE_URL=https://<your-backend-url>`. `CORSMiddleware` exposes `X-Conversation-Id` for streamed threads.

---

## Development & Testing

```bash
# Backend static quality, typecheck, and coverage-gated test suite
uv run ruff check src/ tests/ scripts/
uv run pyright
uv run pytest -v --cov=src --cov-report=term-missing --cov-fail-under=82 tests/

# Frontend unit tests, lint/format, typecheck, production build, and Playwright E2E
pnpm --dir web test
pnpm --dir web lint
pnpm --dir web typecheck
pnpm --dir web build
pnpm --dir web test:e2e

# Backend container build & health smoke check
docker build -t sheetproof-api .
```

---

## License

MIT © 2026 Vo Di Luan Dang — see [LICENSE](LICENSE).
