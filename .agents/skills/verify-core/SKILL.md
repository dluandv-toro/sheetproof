---
name: verify-core
description: >-
  Run SheetProof core verification: execute pytest, verify modified files stay
  strictly within the active refactor stage scope, and check mandatory safety
  guardrails. Invoke via /verify-core or at the end of any refactor step.
---

# Verify SheetProof Core (`/verify-core`)

Run this checklist to validate repository integrity after any setup, cleanup, or Core Refactor stage.

## Steps

### 1. Audit Changed Files Against Active Stage Scope
Run:
```bash
git status -s && git diff --stat
```
Identify the active stage from the user's request or `docs/sheetproof/02_ROADMAP_CORE_REFACTOR.md`:
- **Docs / Setup / Cleanup**: `src/` and `tests/` MUST have zero changes (`git diff -- src/ tests/` is empty).
- **Stage 1**: Only `src/llm.py`, `src/contracts.py`, and Stage 1 test file(s).
- **Stage 2**: Only `src/ingest.py`, `src/traps.py`, `src/views.py`, and Stage 2 test file(s).
- **Stage 3**: Only `src/workspace.py` and `tests/test_workspace.py`.
- **Stage 4**: Only `src/values.py`, `src/sqlexec.py`, `src/hints.py`, `src/engine.py`, and `tests/test_proof_engine.py`.

Flag any modified or untracked file outside the allowed stage list as **SCOPE DRIFT**.

### 2. Check Safety & Guardrail Invariants
Verify across any touched `src/` files:
- **DuckDB 2.0 safety**: No `UPDATE ... FROM` in `src/ingest.py` (must use `CREATE OR REPLACE TABLE` rebuild).
- **Guard 2 (Read-Only Sandbox)**: Denylist still blocks `ATTACH`, `DETACH`, `COPY`, `LOAD`, `INSTALL`, `EXPORT`, `IMPORT`, `PRAGMA`, write DDL/DML, and file-scan functions; `enable_external_access = false` and repeating watchdog remain intact; no code mutates user rulebooks.
- **Guard 1 (Fast Caps)**: When `src/engine.py` or `src/llm.py` is touched, confirm hard caps on LLM calls, repairs, and timeouts exist.
- **No secrets**: No hardcoded API keys or credentials in diff.

### 3. Run Full Test Suite
Run:
```bash
uv run pytest -v tests/
```
Confirm:
- Exit code is `0` (`100%` passing).
- Total passing tests is at least `95` (no silently skipped or deleted baseline tests).

### 4. Output Concise Verification Report
Present a compact 4-line summary:
- **Scope Check**: `PASS` or `FAIL` (list any out-of-scope files).
- **Guardrail & Safety Check**: `PASS` or `FAIL` (note any violations).
- **Pytest**: `<N> passed` in `<T>s`.
- **Risks / Next Step**: Brief note on remaining risks or readiness for the next stage.
