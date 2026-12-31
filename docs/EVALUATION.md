# SheetProof Evaluation Report — `train_fast_24`

- **Model**: `models/gemini-3.5-flash-lite`
- **Mode**: `fast` (`build_views=false`)
- **Coverage**: `24` questions across `15` shops
- **Generated (UTC)**: `2026-12-31 07:51 UTC`

## Overall Summary

| Metric | Value |
| :--- | ---: |
| Total | 24 |
| Answered | 23 |
| Correct / Wrong / Abstained | 18 / 5 / 1 |
| Exact Match (overall) | 75.0% |
| Answered Precision | 78.3% |
| Penalized Accuracy ((C-W)/N) | +0.5417 |
| Abstain Rate | 4.2% |
| Errors (subset of Abstained) | 0 |
| Median / P95 Latency | 4.49 s / 10.55 s |
| Avg LLM Calls (Total) | 2.17 (52) |

## Breakdown by Answer Type

| Answer Type | Total | Answered | Correct | Wrong | Abstain | Exact Match | Answered Precision |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `number` | 3 | 3 | 3 | 0 | 0 | 100.0% | 100.0% |
| `percent` | 3 | 3 | 3 | 0 | 0 | 100.0% | 100.0% |
| `string` | 3 | 3 | 3 | 0 | 0 | 100.0% | 100.0% |
| `date` | 3 | 3 | 2 | 1 | 0 | 66.7% | 66.7% |
| `list` | 3 | 2 | 0 | 2 | 1 | 0.0% | 0.0% |
| `table` | 3 | 3 | 1 | 2 | 0 | 33.3% | 33.3% |
| `boolean` | 3 | 3 | 3 | 0 | 0 | 100.0% | 100.0% |
| `unanswerable` | 3 | 3 | 3 | 0 | 0 | 100.0% | 100.0% |

## Abstain Reasons

| Reason | Count |
| :--- | ---: |
| `conflicting` | 1 |

## Methodology & Scope

- **Sampling**: Balanced round-robin stratified sample (`--stratify balanced --seed 42 --limit 24`), taking **3 questions per answer type** across all 8 types (`number`, `percent`, `string`, `date`, `list`, `table`, `boolean`, `unanswerable`) distributed across **15 distinct shops**.
- **Engine configuration**: `ProofEngine.ask()` in `fast` mode (`wave1=2`, `wave2=+2`, `max_llm_calls=6`, `max_repairs=1`, `build_views=false`), scored strictly via `src/scoring.py:answers_match` (`rtol=1e-9`).
- **Privacy**: Raw questions, gold answers, shop data, and API keys are excluded from both JSONL logs (`benchmarks/` is gitignored) and this report.

## Key Observations

- **Strong scalar & classification baseline**: `number`, `percent`, `string`, `boolean`, and `unanswerable` all achieved **3/3 (100.0%)** in this small `fast` sample with `0` HTTP/runtime errors and `4.49 s` median latency (`2.17` avg LLM calls/question).
- **Pre-SQL `0-call` unanswerable short-circuit**: 3 of 24 questions returned `unanswerable` with `0` LLM calls — **1 true positive** (`unanswerable`) and **2 false positives** (`date`, `list`), making that heuristic the highest-leverage accuracy improvement target.
- **Structured outputs (`list` / `table`)**: Harder under `fast` `2+2` without canonical semantic views (`list`: 0/3 including 1 `conflicting` abstain and 1 `0-call` false positive; `table`: 1/3).
- **Small-sample caveat**: Balanced sampling gives equal weight to rare types (`table`, `boolean`, `unanswerable`), so overall Exact Match reflects a balanced stress-test across types (`n=3` per type) rather than a full population score.

## Reproduce Locally

```bash
# Preview the stratified sample and estimated LLM calls (0 API calls)
uv run python scripts/eval_benchmark.py --dataset data/train --limit 24 --mode fast --dry-run

# Run a resumable benchmark batch against a local dataset (uses .env credentials)
uv run python scripts/eval_benchmark.py --dataset data/train --run-id train_fast_24 --limit 24 --mode fast --sleep 4.5 --resume

# Regenerate the sanitized Markdown report offline
uv run python scripts/eval_benchmark.py --report benchmarks/train_fast_24.jsonl --report-out docs/EVALUATION.md
```

