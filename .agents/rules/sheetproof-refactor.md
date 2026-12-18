---
description: Mandatory SheetProof refactoring workflow — read docs/sheetproof/ first, enforce stage scope, and always report diff and risks.
---

# SheetProof Refactoring Rule

Apply this rule whenever planning, modifying, or reviewing work in this workspace.

## 1. Read Context Before Acting
Before proposing or applying any change to `src/`, `tests/`, or configuration files, you MUST read:
1. `docs/sheetproof/01_CONTEXT_AND_DECISIONS.md`
2. `docs/sheetproof/02_ROADMAP_CORE_REFACTOR.md`
3. `docs/sheetproof/03_HANDOFF_START_PHASE1.md`

Confirm which stage (Stage 1, 2, 3, or 4 — or Docs/Setup) is active before touching files.

## 2. Stage Scope Lock
Only create or modify files listed under the active stage in `docs/sheetproof/02_ROADMAP_CORE_REFACTOR.md` (plus their corresponding unit test files in `tests/`):
- **Stage 1**: `src/llm.py`, `src/contracts.py`, + new/updated tests
- **Stage 2**: `src/ingest.py`, `src/traps.py`, `src/views.py`, + `tests/test_traps.py`
- **Stage 3**: `src/workspace.py`, + `tests/test_workspace.py`
- **Stage 4**: `src/values.py`, `src/sqlexec.py`, `src/hints.py`, `src/engine.py`, + `tests/test_proof_engine.py`

If an edit outside the active stage appears necessary, stop and explain why to the user before touching those files.

## 3. Mandatory Diff & Risk Report
After completing any implementation or refactor step, always include a concise report covering:
1. **Changed Files & Diff Summary**: Exact list of added, modified, or deleted files (verified via `git status -s` / `git diff --stat`) and confirmation of zero out-of-scope edits.
2. **Risk & Guardrail Check**:
   - Guard 1 (`fast` mode call/repair/timeout caps respected?)
   - Guard 2 (read-only DuckDB sandbox denylist intact? user rulebook untouched? ingest non-destructive?)
   - DuckDB 2.0 stability (no in-place `UPDATE ... FROM`? repeating watchdog preserved?)
   - Backward compatibility (`src/` CLI, existing `Engine` alias, and 95 baseline tests unbroken?)
3. **Verification Result**: Output summary of `uv run pytest -v tests/` (or `/verify-core`).
