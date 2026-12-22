<p align="center">
  <img src="web/public/logo.svg" width="52" height="52" alt="SheetProof logo" />
</p>

<h1 align="center">SheetProof</h1>

<p align="center">
  <strong>Verifiable spreadsheet Q&amp;A with read-only DuckDB SQL proof, evidence tables, and deterministic data-trap auditing.</strong>
</p>

<p align="center">
  <a href="https://github.com/dluandv-toro/sheetproof/actions/workflows/ci.yml">
    <img src="https://github.com/dluandv-toro/sheetproof/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
</p>

SheetProof lets analysts, shop owners, and operations teams interrogate messy Excel, CSV, and SQLite retail workbooks without guessing numbers. Every answer ships with the exact read-only SQL query, an exportable evidence table, multi-run consensus details, and automated warnings for hidden spreadsheet traps — with full support for both **English** and **Vietnamese** questions and data (including Telex/VNI IME input and voice dictation).

---

## Highlights

- **0-LLM Data-Trap Auditing (`src/traps.py`)** — Non-destructively isolates titles, subtotals, footers, and duplicate export rows into `<table>__excluded` companion tables while preserving `__source_file`, `__source_sheet`, and `__source_row` provenance. Flags mixed unit prices (`MIXED_UNIT_PRICE_SPREAD`), repeated order-level columns (`ORDER_LEVEL_REPEAT`), and ambiguous status label shifts (`STATUS_FINGERPRINTS`).
- **Multi-Run SQL Consensus & SSE Streaming (`src/engine.py`)** — Generates independent DuckDB queries with Anytime Wave Voting (**Fast** `2+2` early-stop / **Deep** `8+4`), streamed live over `POST /api/workspaces/{id}/ask/stream` with Stop/Cancel support. When streams disagree or return empty results, SheetProof abstains and presents side-by-side SQL comparisons instead of fabricating a figure.
- **SQLite Control-Plane & Nested Threads (`src/store.py`, `src/workspace.py`)** — Tracks workspaces, multi-thread conversations, and message proofs in `workspaces/app.db` (WAL mode), while keeping per-workspace `shop.duckdb`, `meta.json`, `traps.json`, and verbatim `rulebook.md` on disk. Supports nested sidebar threads with client-side Markdown export (`.md`), non-destructive display-name renaming (`PATCH /api/workspaces/{id}`), and optional semantic view/debt builders (`POST /api/workspaces/{id}/build-semantic`).
- **Read-Only SQL Playground & Lineage (`src/sqlexec.py`)** — CodeMirror 6 editor with collapsible schema explorer, `Ctrl/⌘+Enter` execution, `sqlglot` DuckDB AST read-only validation, SQL lineage chips (tables & columns), accent-insensitive Vietnamese helpers (`replace(strip_accents(...), 'đ', 'd')`), and UTF-8 BOM CSV export with formula-injection protection.
- **Bilingual Q&A & Voice Dictation** — Multi-turn follow-up rewriting (`src/context.py`), IME-safe Enter handling for Vietnamese Telex/VNI, and optional microphone dictation (populates the input for review; never auto-submits).
- **Warm Parchment & Warm Espresso UI** — Light and Dark modes with `Newsreader`, `Inter`, and `JetBrains Mono`, 2-column / 1-column schema explorer, and resizable chat/proof split pane.

---

## Architecture

No external database or cache server is required. Each uploaded workspace persists directly on disk and reopens in strictly read-only DuckDB 2.0 mode for Q&A and SQL queries.

```text
Browser (Vite 8 · React 19 · TanStack Router & Query · ExecutionAdapter · Tailwind v4 · CodeMirror 6)
   │  /api/* Vite proxy (or direct VITE_API_BASE_URL + SSE /ask/stream)
   ▼
FastAPI Backend (src/api.py — stateless)
   ├── ControlPlaneStore (src/store.py)
   │     └── workspaces/app.db    # SQLite WAL: workspaces, conversations, messages
   ├── WorkspaceManager (src/workspace.py)
   │     └── workspaces/<id>/
   │           ├── shop.duckdb    # DuckDB 2.0 (opened read_only=True on query)
   │           ├── meta.json      # Schema profile, provenance, display_name, semantic status
   │           ├── traps.json     # Deterministic data-trap warnings
   │           └── rulebook.md    # Verbatim business rules (read-only)
   └── ProofEngine (src/engine.py)
         └── OpenAICompatEngine (Gemini / OpenRouter / Ollama / vLLM)
```

---

## Quick Start

### Prerequisites
- Python `3.12+` and [`uv`](https://docs.astral.sh/uv/)
- Node.js `26+` (LTS) and [`pnpm`](https://pnpm.io/) (`>= 12`)

### Run Locally in 3 Steps

1. **Configure environment variables** (never commit `.env`):
   ```bash
   cp .env.example .env
   # Set OPENAI_BASE_URL, OPENAI_API_KEY, and MODEL_NAME
   # Note: Upload, 0-LLM trap scanning, and SQL Playground work even without LLM keys.
   ```
2. **Install dependencies:**
   ```bash
   uv sync --extra web
   pnpm --dir web install
   ```
3. **Start both services together:**
   ```bash
   ./dev.sh
   ```
   - Web UI: `http://localhost:5173`
   - FastAPI & Swagger UI: `http://127.0.0.1:8000/docs`
   - Press `Ctrl+C` to stop both processes cleanly.

---

## Safety Guardrails

- **Guard 1 — Hard Call & Timeout Caps**: Fast mode enforces bounded LLM calls (`max_llm_calls=6`, `wave1=2`, `wave2=+2`), `max_repairs=1`, `call_timeout_s=30s`, and `total_timeout_s=90s`.
- **Guard 2 — Read-Only DuckDB Sandbox**: Every Q&A and SQL Playground query opens `shop.duckdb` with `read_only=True`, `enable_external_access = false`, a repeating `0.1s` watchdog (`db.interrupt()`), and a fail-closed **`sqlglot` DuckDB AST validator** blocking multi-statements, DDL/DML writes, writable CTEs, `SELECT INTO`, single-quoted replacement scans (`FROM '/etc/hosts'`), and filesystem/network functions (`read_csv`, `read_parquet`, `read_json`, `glob`, `sqlite_scan`, etc.). Uploaded rulebooks are stored verbatim and never silently overwritten.

---

## Project Structure

```text
.
├── .github/
│   ├── dependabot.yml         # Weekly dependency updates (uv, npm, github-actions)
│   └── workflows/ci.yml       # CI: ruff, pyright, pytest-cov, web checks, E2E, Docker smoke, dependency-review
├── scripts/
│   ├── build_demo_parquet.py  # Generates synthetic Browser Wasm demo dataset
│   └── backup_workspaces.py   # WAL-safe online backup CLI for app.db & workspaces/
├── assets/
│   └── fewshot_bank.jsonl     # Canonical SQL few-shot retrieval bank
├── docs/
│   └── DESIGN_SYSTEM.md       # Color tokens, typography, and motion guidelines
├── src/
│   ├── api.py                 # FastAPI endpoints (workspaces, ask/stream, conversations, sql, transcribe)
│   ├── store.py               # SQLite WAL control-plane (workspaces/app.db)
│   ├── engine.py              # ProofEngine: Anytime Wave Voting, SSE stream + Guard 1
│   ├── workspace.py           # DuckDB workspace lifecycle, rename, control-plane sync
│   ├── ingest.py              # Non-destructive Excel/CSV/SQLite ingestion
│   ├── traps.py               # 0-LLM data-trap detectors
│   ├── sqlexec.py             # Read-only DuckDB execution, sqlglot AST guard & lineage
│   ├── context.py             # Multi-turn follow-up question rewriter
│   ├── contracts.py           # Shared response & proof data structures
│   ├── llm.py                 # OpenAI-compatible HTTP client (+ optional vLLM)
│   ├── views.py / debts.py    # Optional semantic sales views & debt macros
│   └── ...                    # hints, prompts, values, voting, fewshot, schema, scoring, utils
├── tests/                     # Pytest unit & API integration tests
├── web/
│   ├── index.html             # Vite SPA entry, fonts, FOUC-free theme init
│   ├── vite.config.ts         # Vite 8 config + /api proxy to FastAPI
│   ├── public/                # icon.svg favicon and standalone logo.svg
│   └── src/
│       ├── main.tsx           # QueryClient, AdapterProvider, RouterProvider
│       ├── router.tsx         # TanStack Router route definitions
│       ├── globals.css        # Warm Parchment / Warm Espresso tokens & Tailwind v4
│       ├── adapters/          # ExecutionAdapter interface + ServerExecutionAdapter
│       ├── components/
│       │   ├── layout/        # Shell, nested sidebar threads, settings dialog, topbar, logo
│       │   ├── home/          # Landing composer & ambient contours
│       │   ├── audit/         # Data Traps, Rulebook viewer, Schema grid
│       │   ├── ask/           # Q&A workbench, SSE timeline, proof inspector, lineage, dictate
│       │   ├── sql/           # SQL Playground, lazy CodeMirror 6 editor, schema tree
│       │   ├── shared/        # Evidence table, InfoHint, status badges, workspace dialogs
│       │   └── ui/            # shadcn/ui primitives (@base-ui/react)
│       └── lib/               # API client, SSE parser, Markdown/CSV export, queries, prefs, tests
├── Dockerfile                 # Lightweight CPU-only FastAPI + DuckDB image
├── dev.sh                     # Local dual-server launcher
├── pyproject.toml             # Python package manifest & extras ([web], [llm])
└── uv.lock                    # Reproducible Python lockfile
```

---

## Free-Tier Deployment

SheetProof runs cleanly as a split deployment: **Frontend on Vercel** + **Backend on Docker (CPU-only)**.

### 1. Backend — Hugging Face Spaces (Docker SDK, Free)
Hugging Face Spaces provides **2 vCPU and 16 GB RAM** on the free tier, comfortably handling DuckDB 2.0 and multi-sheet Excel uploads.

1. Create a new Space using the **Docker** SDK and point it to this repo (uses the root CPU-only `Dockerfile`).
2. Set Space environment variables / secrets:
   - `PORT=7860` (matching HF Spaces' default `app_port`)
   - `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `MODEL_NAME`
   - `SHEETPROOF_CORS_ORIGINS=https://<your-vercel-app>.vercel.app`
3. *(Note: Free-tier container storage is ephemeral — `/app/workspaces` resets when a Space restarts or rebuilds.)*

### 2. Frontend — Vercel (Hobby, Free)
1. Import the repository on Vercel and set **Root Directory** to `web` (Vite static build outputting `dist/` with SPA rewrite via `web/vercel.json`).
2. Configure environment variables:
   - `VITE_API_BASE_URL=https://<your-backend-url>` for direct cross-origin API & SSE requests (ensure the Vercel domain is listed in `SHEETPROOF_CORS_ORIGINS` on the backend; `CORSMiddleware` exposes `X-Conversation-Id` for streamed threads).

### 3. 100% Free Static Deployment (Browser Wasm Mode — $0 Server)
Run SheetProof entirely inside the browser with **DuckDB-Wasm + OPFS** (no backend server required):
- **Vercel / Static Host**: set **Root Directory** to `web`, **Build Command** `pnpm build`, **Output Directory** `dist`, and env `VITE_ENGINE_DEFAULT=browser`.
- **Cloudflare Pages**: `web/public/_redirects` ships SPA fallback (`/* /index.html 200`). *(Note: Cloudflare Pages free tier has a 25 MiB per-file limit, while the bundled single-threaded `duckdb-eh.wasm` asset is ~35 MiB.)*
- Includes a 1-click **Load Demo Retail Ledger** button powered by the 100% synthetic dataset generated by `scripts/build_demo_parquet.py` (`web/public/demo/demo_retail.parquet`, ~24 KB), plus optional **BYOK LLM** key configuration in **Settings** (`localStorage` only — Data Traps and SQL Playground work with zero API key).

---

## Operations & Security (Server Mode)

- **Optional Bearer Auth (`SHEETPROOF_API_TOKEN`)**: Leave empty in local development (auth disabled). When set, every `/api/*` endpoint except `/api/health` and `OPTIONS` CORS preflights requires `Authorization: Bearer <token>` (checked with constant-time `hmac.compare_digest`). `CORSMiddleware` runs outermost so `401` rejections still carry CORS headers. Intended for private internal Server-mode / reverse-proxy deployments — **never** embed this token in a public static frontend bundle.
- **Structured Request Logging**: `src/api.py` logs JSON `http_request` events (`method`, `path`, `status`, `elapsed_ms`) and masks configured API keys/tokens before logging LLM or SSE errors.
- **WAL-Safe Backups (`scripts/backup_workspaces.py`)**:
  ```bash
  uv run python scripts/backup_workspaces.py --source workspaces --keep 7
  ```
  Uses SQLite's online `.backup()` API for `app.db`, copies all workspace directories, and writes a SHA-256 `backup_manifest.json`.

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
