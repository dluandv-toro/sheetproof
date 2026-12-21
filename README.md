<p align="center">
  <img src="web/public/logo.svg" width="52" height="52" alt="SheetProof logo" />
</p>

<h1 align="center">SheetProof</h1>

<p align="center">
  <strong>Verifiable spreadsheet Q&amp;A with read-only DuckDB SQL proof, evidence tables, and deterministic data-trap auditing.</strong>
</p>

<!-- Uncomment after pushing to GitHub and replace <owner>/<repo>:
<p align="center">
  <a href="https://github.com/<owner>/<repo>/actions/workflows/ci.yml">
    <img src="https://github.com/<owner>/<repo>/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
</p>
-->

SheetProof lets analysts, shop owners, and operations teams interrogate messy Excel, CSV, and SQLite retail workbooks without guessing numbers. Every answer ships with the exact read-only SQL query, an exportable evidence table, multi-run consensus details, and automated warnings for hidden spreadsheet traps — with full support for both **English** and **Vietnamese** questions and data (including Telex/VNI IME input and voice dictation).

---

## Highlights

- **0-LLM Data-Trap Auditing (`src/traps.py`)** — Non-destructively isolates titles, subtotals, footers, and duplicate export rows into `<table>__excluded` companion tables while preserving `__source_file`, `__source_sheet`, and `__source_row` provenance. Flags mixed unit prices (`MIXED_UNIT_PRICE_SPREAD`), repeated order-level columns (`ORDER_LEVEL_REPEAT`), and ambiguous status label shifts (`STATUS_FINGERPRINTS`).
- **Multi-Run SQL Consensus (`src/engine.py`)** — Generates independent DuckDB queries with Anytime Wave Voting (**Fast** `2+2` early-stop / **Deep** `8+4`). When streams disagree or return empty results, SheetProof abstains and presents side-by-side SQL comparisons instead of fabricating a figure.
- **Persistent Workspaces & Chat History (`src/workspace.py`)** — Stores each workspace locally under `workspaces/<id>/` (`shop.duckdb`, `meta.json`, `traps.json`, verbatim `rulebook.md`, and `history.jsonl`). Supports non-destructive display-name renaming (`PATCH /api/workspaces/{id}`) and optional semantic view/debt builders (`POST /api/workspaces/{id}/build-semantic`).
- **Read-Only SQL Playground (CodeMirror 6)** — Collapsible schema explorer, `Ctrl/⌘+Enter` execution, accent-insensitive Vietnamese helpers (`replace(strip_accents(...), 'đ', 'd')`), and UTF-8 BOM CSV export with formula-injection protection.
- **Bilingual Q&A & Voice Dictation** — Multi-turn follow-up rewriting (`src/context.py`), IME-safe Enter handling for Vietnamese Telex/VNI, and optional microphone dictation (populates the input for review; never auto-submits).
- **Warm Parchment & Warm Espresso UI** — Light and Dark modes with `Newsreader`, `Inter`, and `JetBrains Mono`, 2-column / 1-column schema explorer, and resizable chat/proof split pane.

---

## Architecture

No external database or cache server is required. Each uploaded workspace persists directly on disk and reopens in strictly read-only DuckDB 2.0 mode for Q&A and SQL queries.

```text
Browser (Next.js 16 App Router · TypeScript · Tailwind v4 · CodeMirror 6)
   │  /api/* rewrite proxy (or direct NEXT_PUBLIC_API_BASE_URL)
   ▼
FastAPI Backend (src/api.py — stateless)
   ├── WorkspaceManager (src/workspace.py)
   │     ├── shop.duckdb      # DuckDB 2.0 (opened read_only=True on query)
   │     ├── meta.json        # Schema profile, provenance, display_name, semantic status
   │     ├── traps.json       # Deterministic data-trap warnings
   │     ├── rulebook.md      # Verbatim business rules (read-only)
   │     └── history.jsonl    # Per-workspace conversation history
   └── ProofEngine (src/engine.py)
         └── OpenAICompatEngine (Gemini / OpenRouter / Ollama / vLLM)
```

---

## Quick Start

### Prerequisites
- Python `3.12+` and [`uv`](https://docs.astral.sh/uv/)
- Node.js `24+` and [`pnpm`](https://pnpm.io/) (`>= 12`)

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
   - Web UI: `http://localhost:3000`
   - FastAPI & Swagger UI: `http://127.0.0.1:8000/docs`
   - Press `Ctrl+C` to stop both processes cleanly.

---

## Safety Guardrails

- **Guard 1 — Hard Call & Timeout Caps**: Fast mode enforces bounded LLM calls (`max_llm_calls=6`, `wave1=2`, `wave2=+2`), `max_repairs=1`, `call_timeout_s=30s`, and `total_timeout_s=90s`.
- **Guard 2 — Read-Only DuckDB Sandbox**: Every Q&A and SQL Playground query opens `shop.duckdb` with `read_only=True`, `enable_external_access = false`, a repeating `0.1s` watchdog (`db.interrupt()`), and strict SQL validation blocking DDL/DML writes (`INSERT`, `UPDATE`, `DELETE`, `CREATE`, `DROP`, `ATTACH`, `COPY`, `LOAD`, `PRAGMA`) and filesystem scans (`read_csv`, `read_parquet`, `read_json`, `glob`). Uploaded rulebooks are stored verbatim and never silently overwritten.

---

## Project Structure

```text
.
├── .github/workflows/ci.yml   # GitHub Actions CI (backend, frontend, Docker build)
├── assets/
│   └── fewshot_bank.jsonl     # Canonical SQL few-shot retrieval bank
├── docs/
│   └── DESIGN_SYSTEM.md       # Color tokens, typography, and motion guidelines
├── src/
│   ├── api.py                 # FastAPI endpoints (workspaces, ask, sql, history, transcribe)
│   ├── engine.py              # ProofEngine: Anytime Wave Voting + Guard 1
│   ├── workspace.py           # DuckDB workspace lifecycle, rename, history.jsonl
│   ├── ingest.py              # Non-destructive Excel/CSV/SQLite ingestion
│   ├── traps.py               # 0-LLM data-trap detectors
│   ├── sqlexec.py             # Read-only DuckDB execution & Guard 2 validator
│   ├── context.py             # Multi-turn follow-up question rewriter
│   ├── contracts.py           # Shared response & proof data structures
│   ├── llm.py                 # OpenAI-compatible HTTP client (+ optional vLLM)
│   ├── views.py / debts.py    # Optional semantic sales views & debt macros
│   └── ...                    # hints, prompts, values, voting, fewshot, schema, scoring, utils
├── tests/                     # Pytest unit & API integration tests
├── web/
│   ├── public/logo.svg        # Standalone SheetProof brand mark
│   └── src/
│       ├── app/               # Next.js App Router pages, globals.css, icon.svg
│       ├── components/
│       │   ├── layout/        # Shell, topbar, logo, motion provider
│       │   ├── home/          # Landing composer & ambient contours
│       │   ├── audit/         # Data Traps, Rulebook viewer, Schema grid
│       │   ├── ask/           # Q&A workbench, proof inspector, mini table, dictate
│       │   ├── sql/           # SQL Playground, CodeMirror 6 editor, schema tree
│       │   ├── shared/        # Evidence table, status badges, workspace dialogs
│       │   └── ui/            # shadcn/ui primitives (@base-ui/react)
│       └── lib/               # API client, answer/trap formatters, CSV, tests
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
1. Import the repository on Vercel and set **Root Directory** to `web`.
2. Configure environment variables:
   - `BACKEND_URL=https://<your-backend-url>` (used by `/api/*` rewrite proxy).
   - For Excel uploads larger than Vercel Hobby's **4.5 MB** proxy body limit, also set `NEXT_PUBLIC_API_BASE_URL=https://<your-backend-url>` and ensure the Vercel domain is listed in `SHEETPROOF_CORS_ORIGINS` on the backend.

---

## Development & Testing

```bash
# Backend unit & integration tests
uv run pytest -v tests/

# Frontend unit tests, lint/format, typecheck, and production build
pnpm --dir web test
pnpm --dir web lint
pnpm --dir web typecheck
pnpm --dir web build

# Backend container smoke build
docker build -t sheetproof-api .
```

---

## License

MIT © 2026 Vo Di Luan Dang — see [LICENSE](LICENSE).
