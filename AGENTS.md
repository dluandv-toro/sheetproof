# SheetProof — Agent Laws & Workspace Conventions

**Project**: SheetProof — solo Vietnamese retail tabular QA app with SQL Proof, Result/Evidence Tables, and Data-Trap Warnings (detached from competition rules/remote).

## Mandatory Context
Before editing code, read the context docs in `docs/sheetproof/`:
- `docs/sheetproof/01_CONTEXT_AND_DECISIONS.md` (locked choices, 2 guardrails, reference matrix)
- `docs/sheetproof/02_ROADMAP_CORE_REFACTOR.md` (4-stage core refactor scope)
- `docs/sheetproof/03_HANDOFF_START_PHASE1.md` (initial handoff & `src/` map)
- `docs/sheetproof/04_DESIGN_SYSTEM.md` (locked frontend stack, Paper-Ledger tokens & UX rules)

## Locked Architecture & Invariants
1. **LLM Provider**: Default to OpenAI-compatible HTTP (`OPENAI_BASE_URL`, `OPENAI_API_KEY`, `MODEL_NAME`); keep `VLLMEngine` lazy-imported as optional offline backend and preserve `Engine` alias.
2. **Inference Modes**: Default `fast` Anytime Wave Voting (`wave1=2` early-stop on `2/2`, escalate `wave2=+2` on disagreement); keep `thorough` (`k=8, think_k=4`) for benchmarks.
3. **Package & Regression Assets**: Keep `src/`, `tests/` (95 baseline tests), `src/scoring.py`, and `assets/fewshot_bank.jsonl`.
4. **Guard 1 (Fast Cost/Latency Cap)**: Always enforce hard `max_llm_calls`, `max_repairs`, `call_timeout_s`, and `total_timeout_s` caps in `fast` mode.
5. **Guard 2 (Read-Only Sandbox & Rulebook Integrity)**: Run all SQL in read-only DuckDB (`SET enable_external_access = false`, `SET max_temp_directory_size = '4GB'`, repeating `0.1s` watchdog `db.interrupt()`) blocking `ATTACH`, `DETACH`, `COPY`, `LOAD`, `INSTALL`, `EXPORT`, `IMPORT`, `PRAGMA`, write DDL/DML, and file-scan functions (`read_csv`, `read_parquet`, `read_json`, `read_blob`, `parquet_scan`, `scan_csv`, `glob`). Ingest must be non-destructive (`<table>__excluded`, `__source_*`); NEVER silently overwrite user rulebooks.
6. **DuckDB 2.0 Safety**: NEVER use in-place `UPDATE ... FROM` on string columns (causes `UpdateSegment<string_t>` segfault); always rebuild via `CREATE OR REPLACE TABLE`.
7. **Frontend Stack (`web/`)**: Use `fnm` + `pnpm`, **Next.js App Router** (`src/app/`), **TypeScript strict**, **Tailwind CSS + `shadcn/ui` + `lucide-react`**, **Biome**, **`@tanstack/react-table` v9**, and **CodeMirror 6 modular** (`@codemirror/lang-sql`). Proxy `/api/*` → FastAPI (`127.0.0.1:8000`) via `next.config.ts` rewrites. NEVER use `npm`, `yarn`, `ESLint`, `Prettier`, or Pages Router (`pages/`).

## Verification Commands
```bash
# Backend
uv run pytest -v tests/

# Frontend (inside web/)
cd web && fnm exec --using=default pnpm biome check . && fnm exec --using=default pnpm typecheck && fnm exec --using=default pnpm build
```
All backend tests (`>= 129` tests, 95 baseline) and frontend lint/typecheck/build checks must pass before concluding any code task.

## Strict Taboos
- NEVER edit files outside the active stage scope in `docs/sheetproof/02_ROADMAP_CORE_REFACTOR.md` without explicit user approval.
- NEVER modify external reference repos (`/home/diluan/Zalo AIC/zaic2026-datamate`, `/home/diluan/Zalo AIC/zalo-ai-challenge-datamate-26`).
- NEVER run `git commit` or `git push` unless explicitly requested by the user.
- NEVER hardcode API keys, tokens, or credentials in code, tests, or docs.
