export interface BenchmarkSummary {
  model: string;
  mode: string;
  buildViews: boolean;
  total: number;
  answered: number;
  correct: number;
  wrong: number;
  abstained: number;
  errors: number;
  exactMatchPct: number;
  answeredPrecisionPct: number;
  penalizedAccuracy: number;
  abstainRatePct: number;
  medianLatencySec: number;
  p95LatencySec: number;
  avgLlmCalls: number;
  totalLlmCalls: number;
  distinctShops: number;
  guard1MaxCalls: number;
  guard1TimeoutSec: number;
}

export interface AnswerTypeMetric {
  type:
    | "number"
    | "percent"
    | "string"
    | "date"
    | "list"
    | "table"
    | "boolean"
    | "unanswerable";
  total: number;
  answered: number;
  correct: number;
  wrong: number;
  abstained: number;
  exactMatchPct: number;
  answeredPrecisionPct: number;
}

export interface BeforeAfterPctRow {
  id: string;
  label: string;
  beforePct: number;
  afterPct: number;
  deltaLabel: string;
}

export interface BeforeAfterCompanionStat {
  id: string;
  label: string;
  beforeValue: string;
  afterValue: string;
  deltaLabel: string;
}

export interface DualEngineRow {
  dimension: string;
  server: string;
  browserWasm: string;
}

/** Sanitized aggregate metrics from `docs/EVALUATION.md` (`train_fast_80`). */
export const BENCHMARK_80_SUMMARY: BenchmarkSummary = {
  model: "models/gemini-3.5-flash-lite",
  mode: "fast",
  buildViews: false,
  total: 80,
  answered: 77,
  correct: 74,
  wrong: 3,
  abstained: 3,
  errors: 0,
  exactMatchPct: 92.5,
  answeredPrecisionPct: 96.1,
  penalizedAccuracy: 0.8875,
  abstainRatePct: 3.8,
  medianLatencySec: 2.36,
  p95LatencySec: 7.63,
  avgLlmCalls: 2.3,
  totalLlmCalls: 184,
  distinctShops: 28,
  guard1MaxCalls: 6,
  guard1TimeoutSec: 90,
};

/** Balanced 10-per-type breakdown from `docs/EVALUATION.md` (`train_fast_80`). */
export const BENCHMARK_80_BY_TYPE: readonly AnswerTypeMetric[] = [
  {
    type: "number",
    total: 10,
    answered: 10,
    correct: 10,
    wrong: 0,
    abstained: 0,
    exactMatchPct: 100.0,
    answeredPrecisionPct: 100.0,
  },
  {
    type: "percent",
    total: 10,
    answered: 9,
    correct: 9,
    wrong: 0,
    abstained: 1,
    exactMatchPct: 90.0,
    answeredPrecisionPct: 100.0,
  },
  {
    type: "string",
    total: 10,
    answered: 10,
    correct: 10,
    wrong: 0,
    abstained: 0,
    exactMatchPct: 100.0,
    answeredPrecisionPct: 100.0,
  },
  {
    type: "date",
    total: 10,
    answered: 10,
    correct: 10,
    wrong: 0,
    abstained: 0,
    exactMatchPct: 100.0,
    answeredPrecisionPct: 100.0,
  },
  {
    type: "boolean",
    total: 10,
    answered: 10,
    correct: 10,
    wrong: 0,
    abstained: 0,
    exactMatchPct: 100.0,
    answeredPrecisionPct: 100.0,
  },
  {
    type: "unanswerable",
    total: 10,
    answered: 10,
    correct: 10,
    wrong: 0,
    abstained: 0,
    exactMatchPct: 100.0,
    answeredPrecisionPct: 100.0,
  },
  {
    type: "list",
    total: 10,
    answered: 8,
    correct: 8,
    wrong: 0,
    abstained: 2,
    exactMatchPct: 80.0,
    answeredPrecisionPct: 100.0,
  },
  {
    type: "table",
    total: 10,
    answered: 10,
    correct: 7,
    wrong: 3,
    abstained: 0,
    exactMatchPct: 70.0,
    answeredPrecisionPct: 70.0,
  },
];

/** Strictly percentage-axis (0-100%) Before -> After comparison (`train_fast_24`). */
export const BEFORE_AFTER_24_PCT_SERIES: readonly BeforeAfterPctRow[] = [
  {
    id: "exact-match",
    label: "Exact Match (overall)",
    beforePct: 75.0,
    afterPct: 87.5,
    deltaLabel: "+12.5 pp",
  },
  {
    id: "answered-precision",
    label: "Answered Precision",
    beforePct: 78.3,
    afterPct: 91.3,
    deltaLabel: "+13.0 pp",
  },
];

/** Non-percentage companion stats kept cleanly off the 0-100% dumbbell axis. */
export const BEFORE_AFTER_24_COMPANION_STATS: readonly BeforeAfterCompanionStat[] =
  [
    {
      id: "penalized-acc",
      label: "Penalized Accuracy",
      beforeValue: "+0.54",
      afterValue: "+0.79",
      deltaLabel: "+0.25",
    },
    {
      id: "zero-call-fp",
      label: "0-call False Positives",
      beforeValue: "2",
      afterValue: "0",
      deltaLabel: "-2",
    },
  ];

/** Accurate Dual-Engine capability matrix synced with `main`. */
export const DUAL_ENGINE_COMPARISON: readonly DualEngineRow[] = [
  {
    dimension: "Hosting cost",
    server: "Small CPU container (e.g. HF Spaces)",
    browserWasm: "$0 static hosting (Vercel / CDN)",
  },
  {
    dimension: "Supported inputs",
    server: ".xlsx, .csv, .sqlite / .db, Documents (Rulebook + Notes)",
    browserWasm:
      "Multi-sheet .xlsx (<=15 MB, 12 sheets, 100K rows), .csv, .parquet, Documents (Rulebook + Notes), offline demo",
  },
  {
    dimension: "Persistence",
    server: "Per-workspace shop.duckdb + SQLite WAL app.db",
    browserWasm: "Per-workspace OPFS .duckdb + IndexedDB v2 fallback",
  },
  {
    dimension: "0-LLM trap scan",
    server: "Deterministic Python scanner (src/traps.py)",
    browserWasm: "Deterministic DuckDB-Wasm scanner (browser-traps.ts)",
  },
  {
    dimension: "SQL guardrails",
    server: "sqlglot DuckDB AST guard + read_only=True watchdog",
    browserWasm: "Client-side fail-closed read-only SQL guard",
  },
  {
    dimension: "LLM credentials",
    server: "Server .env (OpenAI-compat / optional vLLM)",
    browserWasm: "Optional BYOK key in sessionStorage (prefs in localStorage)",
  },
  {
    dimension: "Voice dictation",
    server: "/transcribe endpoint via server Gemini key",
    browserWasm: "Direct BYOK Gemini (x-goog-api-key header)",
  },
];

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function computeOutcomeSegments(row: AnswerTypeMetric): {
  correctPct: number;
  abstainPct: number;
  wrongPct: number;
} {
  if (row.total <= 0) {
    return { correctPct: 0, abstainPct: 0, wrongPct: 0 };
  }
  const correctPct = clampPercent((row.correct / row.total) * 100);
  const abstainPct = clampPercent((row.abstained / row.total) * 100);
  const wrongPct = clampPercent((row.wrong / row.total) * 100);
  return { correctPct, abstainPct, wrongPct };
}

export function computeBudgetShare(value: number, cap: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(cap) || cap <= 0) return 0;
  return clampPercent((value / cap) * 100);
}
