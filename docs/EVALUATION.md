# SheetProof Evaluation Report

- **Model**: `models/gemini-3.5-flash-lite`
- **Mode**: `fast` (`wave1=2`, `wave2=+2`, `max_llm_calls=6`, `max_repairs=1`, `build_views=false`)
- **Scoring**: `src/scoring.py:answers_match` (`rtol=1e-9`)
- **Updated (UTC)**: `2026-12-31 08:38 UTC`

## 1. 80-Question Balanced Benchmark (`train_fast_80`)

Balanced round-robin stratified sample (`--stratify balanced --seed 42 --limit 80`): **10 questions per answer type** across **28 distinct shops**.

### Overall Summary

| Metric | Value |
| :--- | ---: |
| Total | 80 |
| Answered | 77 |
| Correct / Wrong / Abstained | 74 / 3 / 3 |
| Exact Match (overall) | 92.5% |
| Answered Precision | 96.1% |
| Penalized Accuracy ((C-W)/N) | +0.8875 |
| Abstain Rate | 3.8% |
| Errors (subset of Abstained) | 0 |
| Median / P95 Latency | 2.36 s / 7.63 s |
| Avg LLM Calls (Total) | 2.30 (184) |

### Breakdown by Answer Type

| Answer Type | Total | Answered | Correct | Wrong | Abstain | Exact Match | Answered Precision |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `number` | 10 | 10 | 10 | 0 | 0 | 100.0% | 100.0% |
| `percent` | 10 | 9 | 9 | 0 | 1 | 90.0% | 100.0% |
| `string` | 10 | 10 | 10 | 0 | 0 | 100.0% | 100.0% |
| `date` | 10 | 10 | 10 | 0 | 0 | 100.0% | 100.0% |
| `list` | 10 | 8 | 8 | 0 | 2 | 80.0% | 100.0% |
| `table` | 10 | 10 | 7 | 3 | 0 | 70.0% | 70.0% |
| `boolean` | 10 | 10 | 10 | 0 | 0 | 100.0% | 100.0% |
| `unanswerable` | 10 | 10 | 10 | 0 | 0 | 100.0% | 100.0% |

### Abstain Reasons

| Reason | Count |
| :--- | ---: |
| `conflicting` | 2 |
| `insufficient_samples` | 1 |

---

## 2. Error Analysis & Before → After (`train_fast_24` → `train_fast_24_after`)

Running the exact same **24-question balanced sample** (`3` per type across `15` shops, `--seed 42`) before and after four general, dataset-agnostic fixes in `src/hints.py`:

| Metric | Before (`train_fast_24`) | After (`train_fast_24_after`) | Delta |
| :--- | ---: | ---: | ---: |
| Correct / Wrong / Abstained | 18 / 5 / 1 | **21 / 2 / 1** | **+3 / -3 / 0** |
| Exact Match (overall) | 75.0% | **87.5%** | **+12.5 pp** |
| Answered Precision | 78.3% | **91.3%** | **+13.0 pp** |
| Penalized Accuracy ((C-W)/N) | +0.5417 | **+0.7917** | **+0.2500** |
| Abstain Rate | 4.2% | 4.2% | 0.0 pp |
| `0`-call false positives | 2 | **0** | **-2** |
| Median / P95 Latency | 4.49 s / 10.55 s | 4.12 s / 11.97 s | -0.37 s / +1.42 s |
| Avg LLM Calls (Total) | 2.17 (52) | 2.54 (61) | +0.37 (+9) |

### Per-Type Delta (24-question sample, 3 per type)

| Answer Type | Before | After |
| :--- | ---: | ---: |
| `number` | 3/3 (100.0%) | 3/3 (100.0%) |
| `percent` | 3/3 (100.0%) | 3/3 (100.0%) |
| `string` | 3/3 (100.0%) | 3/3 (100.0%) |
| `date` | 2/3 (66.7%) | **3/3 (100.0%)** |
| `list` | 0/3 (0.0%) | **1/3 (33.3%)** |
| `table` | 1/3 (33.3%) | **2/3 (66.7%)** |
| `boolean` | 3/3 (100.0%) | 3/3 (100.0%) |
| `unanswerable` | 3/3 (100.0%) | 3/3 (100.0%) |

### Systemic Root Causes Fixed (`src/hints.py`)

1. **Split-period `data_span` truncation**: `data_span()` previously used only the single largest table, dropping newer partition tables and causing false `0`-call `unanswerable` short-circuits on `date`/`list` questions. Fixed by unioning transaction date ranges across all non-excluded, non-calendar tables while ignoring entity metadata columns (`created`, `birth`, `joined`, `opened`, etc.).
2. **Cumulative cut-off dates (`tính đến ngày` / `tại ngày`)**: `period_hints()` previously emitted single-day `[D, D+1)` windows for cumulative as-of dates. Fixed to emit explicit `<= D` cumulative bounds (skipping the single-day interval for those dates).
3. **Raw-table customer debt / receivables grain**: When `build_debts=false` (no `v_debt_orders` layer), queries lacked accounting guidance against trusting static snapshot balance columns on order headers. Added a dynamic 0-LLM hint detecting payment/receipt and customer master tables and summarizing point-in-time debt, new debt, and debt repaid rules.
4. **Split-table partition discovery**: Added `split_table_hints()` to automatically detect non-excluded raw tables sharing identical non-system column schemas and instruct the LLM to `UNION ALL` all partitions.

---

## 3. Observations & Caveats

- **Zero false-positive short-circuits** across all 104 post-fix evaluations (`train_fast_24_after` + `train_fast_80`); the single `0`-call result in `train_fast_80` was a true positive `unanswerable`.
- **High precision on answered queries**: **96.1% Answered Precision** (`74/77`) on `train_fast_80`; **7 of 8 answer types** reached **100.0% Answered Precision**, with all 3 wrong answers occurring in `table` (raw-table multi-join receivables rankings without `build_debts`).
- **Balanced-sample caveat**: Equal weighting (`n=10` per type) stresses rare types (`table`, `boolean`, `unanswerable`) more heavily than a natural population mix; raw questions, gold answers, customer data, and API keys are never stored in JSONL outputs (`benchmarks/` is gitignored) or this document.

## Reproduce Locally

```bash
# Preview the stratified sample and estimated LLM calls (0 API calls)
uv run python scripts/eval_benchmark.py --dataset data/train --limit 80 --seed 42 --mode fast --dry-run

# Run a resumable benchmark batch against a local dataset (uses .env credentials)
uv run python scripts/eval_benchmark.py --dataset data/train --run-id train_fast_80 --limit 80 --seed 42 --mode fast --sleep 4.5 --resume

# Regenerate the sanitized Markdown summary offline
uv run python scripts/eval_benchmark.py --report benchmarks/train_fast_80.jsonl
```
