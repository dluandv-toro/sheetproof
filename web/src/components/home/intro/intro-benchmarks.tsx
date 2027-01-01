"use client";

import { motion, useInView, useReducedMotion } from "motion/react";
import { useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { SegmentedControl } from "@/components/shared/segmented-control";
import {
  BEFORE_AFTER_24_COMPANION_STATS,
  BEFORE_AFTER_24_PCT_SERIES,
  BENCHMARK_80_BY_TYPE,
  BENCHMARK_80_SUMMARY,
  computeBudgetShare,
} from "@/lib/eval-benchmarks";
import { EDITORIAL_EASE } from "@/lib/motion";

type BenchmarkView = "outcomes" | "precision" | "table";
type OutcomeFilter = "all" | "correct" | "abstained" | "wrong";

interface TooltipPayloadItem {
  payload?: {
    type: string;
    total: number;
    correct: number;
    abstained: number;
    wrong: number;
    exactMatchPct: number;
    answeredPrecisionPct: number;
  };
}

function BenchmarkTooltip({
  active,
  payload,
  view,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  view: BenchmarkView;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="min-w-44 rounded-lg border border-hairline bg-surface-elevated px-3 py-2.5 text-xs shadow-(--shadow-popover)">
      <div className="mb-1.5 flex items-center justify-between gap-4 border-b border-subtle-border pb-1.5">
        <span className="font-mono font-semibold text-ink">{row.type}</span>
        <span className="text-[10.5px] text-ink-muted tabular-nums">
          {row.total} questions
        </span>
      </div>
      {view === "outcomes" ? (
        <div className="space-y-1 font-mono text-[11px] tabular-nums">
          <p className="flex justify-between gap-4">
            <span className="text-verified">Correct</span>
            <span className="font-medium text-ink">{row.correct}</span>
          </p>
          <p className="flex justify-between gap-4">
            <span className="text-warning">Abstained</span>
            <span className="font-medium text-ink">{row.abstained}</span>
          </p>
          <p className="flex justify-between gap-4">
            <span className="text-danger">Wrong</span>
            <span className="font-medium text-ink">{row.wrong}</span>
          </p>
        </div>
      ) : (
        <div className="space-y-1 font-mono text-[11px] tabular-nums">
          <p className="flex justify-between gap-4">
            <span className="text-info">Exact Match</span>
            <span className="font-medium text-ink">
              {row.exactMatchPct.toFixed(1)}%
            </span>
          </p>
          <p className="flex justify-between gap-4">
            <span className="text-ink-muted">Precision</span>
            <span className="font-medium text-ink">
              {row.answeredPrecisionPct.toFixed(1)}%
            </span>
          </p>
        </div>
      )}
    </div>
  );
}

function BeforeAfterDumbbellCard({ active }: { active: boolean }) {
  const reduced = useReducedMotion();
  const width = 420;
  const plotLeft = 10;
  const plotRight = 410;
  const toX = (pct: number) => plotLeft + (pct / 100) * (plotRight - plotLeft);

  return (
    <div className="flex h-full flex-col justify-between gap-5 rounded-2xl border border-hairline bg-surface p-5 shadow-(--shadow-card) sm:p-6">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              24-question fix validation
            </h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              Same seed before vs. after systemic hint fixes
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="size-2 rounded-full border-[1.5px] border-info bg-surface"
                aria-hidden="true"
              />
              Before
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="size-2 rounded-full bg-verified"
                aria-hidden="true"
              />
              After
            </span>
          </div>
        </div>

        <div className="space-y-4 pt-1">
          {BEFORE_AFTER_24_PCT_SERIES.map((row) => {
            const x1 = toX(row.beforePct);
            const x2 = toX(row.afterPct);
            return (
              <div key={row.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ink">{row.label}</span>
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <span className="font-mono text-[11.5px] text-ink-muted tabular-nums">
                      {row.beforePct.toFixed(1)}% →{" "}
                      <strong className="font-semibold text-ink">
                        {row.afterPct.toFixed(1)}%
                      </strong>
                    </span>
                    <span className="rounded-full bg-verified-bg px-2 py-0.5 font-mono text-[10.5px] font-medium text-verified tabular-nums">
                      {row.deltaLabel}
                    </span>
                  </div>
                </div>
                <svg
                  viewBox={`0 0 ${width} 22`}
                  className="h-5.5 w-full overflow-visible"
                  role="img"
                  aria-label={`${row.label}: improved from ${row.beforePct}% to ${row.afterPct}% (${row.deltaLabel})`}
                >
                  <line
                    x1={plotLeft}
                    y1={11}
                    x2={plotRight}
                    y2={11}
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    className="text-recessed"
                  />
                  <motion.line
                    x1={x1}
                    y1={11}
                    x2={active ? x2 : x1}
                    y2={11}
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    className="text-verified"
                    initial={reduced ? false : { x2: x1 }}
                    animate={{ x2: active ? x2 : x1 }}
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { duration: 0.65, ease: EDITORIAL_EASE }
                    }
                  />
                  <circle
                    cx={x1}
                    cy={11}
                    r="4.5"
                    className="fill-surface stroke-info"
                    strokeWidth="2"
                  />
                  <motion.circle
                    cx={active ? x2 : x1}
                    cy={11}
                    r="5"
                    className="fill-verified"
                    initial={reduced ? false : { cx: x1 }}
                    animate={{ cx: active ? x2 : x1 }}
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { duration: 0.65, ease: EDITORIAL_EASE }
                    }
                  />
                </svg>
              </div>
            );
          })}

          <div className="flex justify-between px-0.5 font-mono text-[10px] text-ink-subtle tabular-nums">
            <span>0%</span>
            <span>50%</span>
            <span>100%</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 border-t border-subtle-border pt-4 sm:grid-cols-2">
        {BEFORE_AFTER_24_COMPANION_STATS.map((stat) => (
          <div key={stat.id} className="space-y-0.5">
            <p className="text-[11px] text-ink-muted">{stat.label}</p>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-ink tabular-nums">
                {stat.beforeValue} →{" "}
                <strong className="font-semibold">{stat.afterValue}</strong>
              </span>
              <span className="rounded-full bg-verified-bg px-1.5 py-0.5 font-mono text-[10px] font-medium text-verified tabular-nums">
                {stat.deltaLabel}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function GuardBudgetCard({ active }: { active: boolean }) {
  const reduced = useReducedMotion();
  const s = BENCHMARK_80_SUMMARY;

  const meters = [
    {
      id: "latency",
      label: "Wall-clock latency",
      summary: `p50 ${s.medianLatencySec.toFixed(2)} s · p95 ${s.p95LatencySec.toFixed(2)} s`,
      capLabel: `Cap ${s.guard1TimeoutSec} s`,
      primaryPct: computeBudgetShare(s.medianLatencySec, s.guard1TimeoutSec),
      secondaryPct: computeBudgetShare(s.p95LatencySec, s.guard1TimeoutSec),
      colorClass: "bg-info",
    },
    {
      id: "calls",
      label: "Average LLM calls",
      summary: `${s.avgLlmCalls.toFixed(2)} avg calls`,
      capLabel: `Cap ${s.guard1MaxCalls} calls`,
      primaryPct: computeBudgetShare(s.avgLlmCalls, s.guard1MaxCalls),
      secondaryPct: null,
      colorClass: "bg-verified",
    },
  ];

  return (
    <div className="flex h-full flex-col justify-between gap-5 rounded-2xl border border-hairline bg-surface p-5 shadow-(--shadow-card) sm:p-6">
      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-ink">
            Guard 1 budget headroom
          </h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            Observed Fast-mode usage vs. hard safety caps
          </p>
        </div>

        <div className="space-y-4 pt-1">
          {meters.map((meter) => (
            <div key={meter.id} className="space-y-2">
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="font-medium text-ink whitespace-nowrap">
                  {meter.label}
                </span>
                <span className="font-mono text-[11px] text-ink tabular-nums whitespace-nowrap">
                  {meter.summary}
                </span>
              </div>
              <div
                className="relative h-2 w-full overflow-hidden rounded-full bg-recessed"
                role="img"
                aria-label={`${meter.label}: ${meter.summary} versus ${meter.capLabel}`}
              >
                {meter.secondaryPct !== null && (
                  <motion.span
                    style={{ originX: 0 }}
                    className={`absolute inset-y-0 left-0 w-full rounded-full ${meter.colorClass}/30`}
                    initial={reduced ? false : { scaleX: 0 }}
                    animate={
                      active
                        ? { scaleX: meter.secondaryPct / 100 }
                        : { scaleX: 0 }
                    }
                    transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
                  />
                )}
                <motion.span
                  style={{ originX: 0 }}
                  className={`absolute inset-y-0 left-0 w-full rounded-full ${meter.colorClass}`}
                  initial={reduced ? false : { scaleX: 0 }}
                  animate={
                    active ? { scaleX: meter.primaryPct / 100 } : { scaleX: 0 }
                  }
                  transition={{ duration: 0.6, ease: EDITORIAL_EASE }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-ink-muted">
                <span>
                  {meter.secondaryPct !== null
                    ? "Solid p50 · translucent p95"
                    : `${s.totalLlmCalls} total calls across ${s.total} questions`}
                </span>
                <span className="font-mono tabular-nums">{meter.capLabel}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 border-t border-subtle-border pt-4">
        <div>
          <p className="text-[11px] text-ink-muted">Runtime errors</p>
          <p className="mt-0.5 font-sans text-sm font-semibold text-verified tabular-nums">
            0 / {s.total}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-ink-muted">Abstain rate</p>
          <p className="mt-0.5 font-sans text-sm font-semibold text-ink tabular-nums">
            {s.abstainRatePct.toFixed(1)}% ({s.abstained} held back)
          </p>
        </div>
      </div>
    </div>
  );
}

/** Full-bleed Benchmarks band powered by Recharts v3 with interactive hover tooltips. */
export function IntroBenchmarks({ introOpen }: { introOpen: boolean }) {
  const reduced = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const inView = useInView(sectionRef, { once: true, amount: 0.15 });
  const chartsActive = introOpen && inView;
  const [view, setView] = useState<BenchmarkView>("outcomes");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const s = BENCHMARK_80_SUMMARY;

  function toggleFilter(key: Exclude<OutcomeFilter, "all">) {
    setOutcomeFilter((prev) => (prev === key ? "all" : key));
  }

  return (
    <section
      ref={sectionRef}
      id="intro-benchmarks"
      className="scroll-mt-14 border-y border-subtle-border bg-surface-subtle"
    >
      <div className="mx-auto max-w-5xl space-y-8 px-6 py-16 sm:px-10 sm:py-20">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <span className="inline-block font-mono text-[11px] font-medium tracking-[0.06em] text-brand-accent uppercase">
              Verified benchmarks
            </span>
            <h2 className="text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-[38px] sm:leading-[1.12]">
              92.5% exact match.{" "}
              <span className="text-ink-muted">
                96.1% precision when answering.
              </span>
            </h2>
          </div>
          <div className="shrink-0 border-l-2 border-hairline pl-3 text-[11.5px] leading-relaxed text-ink-muted">
            <p className="font-mono text-ink">{s.model}</p>
            <p>
              {s.distinctShops} retail shops · Fast mode · build_views=false
            </p>
          </div>
        </div>

        {/* Crisp KPI Strip */}
        <dl className="grid grid-cols-2 gap-y-4 border-y border-hairline py-4 sm:grid-cols-4 sm:divide-x sm:divide-hairline">
          <div className="pr-4">
            <dd className="font-sans text-2xl font-semibold tracking-tight text-ink tabular-nums">
              {s.exactMatchPct.toFixed(1)}%
            </dd>
            <dt className="mt-0.5 text-[11px] text-ink-muted">
              Exact Match ({s.correct}/{s.total})
            </dt>
          </div>
          <div className="sm:px-5">
            <dd className="font-sans text-2xl font-semibold tracking-tight text-ink tabular-nums">
              {s.answeredPrecisionPct.toFixed(1)}%
            </dd>
            <dt className="mt-0.5 text-[11px] text-ink-muted">
              Answered Precision
            </dt>
          </div>
          <div className="pr-4 sm:px-5">
            <dd className="font-sans text-2xl font-semibold tracking-tight text-ink tabular-nums">
              {s.medianLatencySec.toFixed(2)} s
            </dd>
            <dt className="mt-0.5 text-[11px] text-ink-muted">
              Median Latency
            </dt>
          </div>
          <div className="sm:pl-5">
            <dd className="font-sans text-2xl font-semibold tracking-tight text-verified tabular-nums">
              0 / {s.total}
            </dd>
            <dt className="mt-0.5 text-[11px] text-ink-muted">
              Runtime Errors
            </dt>
          </div>
        </dl>

        {/* Interactive Recharts Benchmark Card */}
        <div className="space-y-4 rounded-2xl border border-hairline bg-surface p-5 shadow-(--shadow-card) sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Performance by answer type
              </h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                Hover bars for exact counts · click legend items to focus a
                series
              </p>
            </div>

            <SegmentedControl<BenchmarkView>
              legend="Benchmark view"
              variant="compact"
              layoutId="intro-benchmark-view-toggle"
              value={view}
              onChange={setView}
              options={[
                { value: "outcomes", label: "Outcomes" },
                { value: "precision", label: "Precision" },
                { value: "table", label: "Table" },
              ]}
            />
          </div>

          {view === "table" ? (
            <section
              // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for responsive table
              tabIndex={0}
              aria-label="Per-type evaluation breakdown"
              className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <table className="w-full min-w-135 border-collapse text-[12.5px]">
                <thead className="border-b border-hairline text-[11px] font-medium tracking-wide text-ink-muted uppercase">
                  <tr>
                    <th scope="col" className="py-2.5 pr-4 text-left">
                      Answer type
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      Total
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      Correct
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      Wrong
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      Abstained
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      Exact Match
                    </th>
                    <th scope="col" className="py-2.5 pl-3 text-right">
                      Precision
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle-border">
                  {BENCHMARK_80_BY_TYPE.map((row) => {
                    const isWeak = row.wrong > 0;
                    const hasAbstain = row.abstained > 0 && row.wrong === 0;
                    return (
                      <tr
                        key={row.type}
                        className={
                          isWeak
                            ? "bg-danger-bg/45"
                            : hasAbstain
                              ? "bg-warning-bg/50"
                              : ""
                        }
                      >
                        <th
                          scope="row"
                          className="py-2.5 pr-4 text-left font-mono text-xs font-medium text-ink"
                        >
                          {row.type}
                        </th>
                        <td className="px-3 py-2.5 text-right font-mono text-ink-muted tabular-nums">
                          {row.total}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-medium text-verified tabular-nums">
                          {row.correct}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                            row.wrong > 0
                              ? "font-semibold text-danger"
                              : "text-ink-subtle"
                          }`}
                        >
                          {row.wrong}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                            row.abstained > 0
                              ? "font-semibold text-warning"
                              : "text-ink-subtle"
                          }`}
                        >
                          {row.abstained}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-medium text-ink tabular-nums">
                          {row.exactMatchPct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono font-medium text-ink tabular-nums">
                          {row.answeredPrecisionPct.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ) : (
            <>
              <div className="h-72 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={BENCHMARK_80_BY_TYPE}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      horizontal={false}
                      stroke="var(--border-subtle)"
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      type="number"
                      domain={view === "outcomes" ? [0, 10] : [0, 100]}
                      ticks={
                        view === "outcomes"
                          ? [0, 2, 4, 6, 8, 10]
                          : [0, 25, 50, 75, 100]
                      }
                      tickFormatter={(v) =>
                        view === "outcomes" ? String(v) : `${v}%`
                      }
                      tick={{ fill: "var(--ink-muted)", fontSize: 11 }}
                      tickLine={false}
                      axisLine={{ stroke: "var(--border-hairline)" }}
                    />
                    <YAxis
                      type="category"
                      dataKey="type"
                      width={96}
                      tick={{
                        fill: "var(--ink-primary)",
                        fontSize: 11.5,
                        fontFamily: "var(--font-mono)",
                      }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--bg-recessed)", opacity: 0.4 }}
                      content={<BenchmarkTooltip view={view} />}
                    />
                    {view === "outcomes" ? (
                      <>
                        <Bar
                          dataKey="correct"
                          stackId="a"
                          fill="var(--status-verified)"
                          fillOpacity={
                            outcomeFilter === "all" ||
                            outcomeFilter === "correct"
                              ? 1
                              : 0.18
                          }
                          radius={[0, 0, 0, 0]}
                          barSize={16}
                          isAnimationActive={!reduced && chartsActive}
                        />
                        <Bar
                          dataKey="abstained"
                          stackId="a"
                          fill="var(--status-warning)"
                          fillOpacity={
                            outcomeFilter === "all" ||
                            outcomeFilter === "abstained"
                              ? 1
                              : 0.18
                          }
                          barSize={16}
                          isAnimationActive={!reduced && chartsActive}
                        />
                        <Bar
                          dataKey="wrong"
                          stackId="a"
                          fill="var(--status-danger)"
                          fillOpacity={
                            outcomeFilter === "all" || outcomeFilter === "wrong"
                              ? 1
                              : 0.18
                          }
                          radius={[0, 4, 4, 0]}
                          barSize={16}
                          isAnimationActive={!reduced && chartsActive}
                        />
                      </>
                    ) : (
                      <>
                        <Bar
                          dataKey="exactMatchPct"
                          name="Exact Match"
                          fill="var(--status-info)"
                          radius={[0, 4, 4, 0]}
                          barSize={10}
                          isAnimationActive={!reduced && chartsActive}
                        />
                        <Bar
                          dataKey="answeredPrecisionPct"
                          name="Precision"
                          fill="var(--status-verified)"
                          radius={[0, 4, 4, 0]}
                          barSize={10}
                          isAnimationActive={!reduced && chartsActive}
                        />
                      </>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {view === "outcomes" ? (
                <div className="flex flex-wrap items-center gap-2 border-t border-subtle-border pt-3 text-[11px]">
                  {(
                    [
                      {
                        key: "correct",
                        label: `Correct (${s.correct})`,
                        dot: "bg-verified",
                      },
                      {
                        key: "abstained",
                        label: `Abstained (${s.abstained})`,
                        dot: "bg-warning",
                      },
                      {
                        key: "wrong",
                        label: `Wrong (${s.wrong})`,
                        dot: "bg-danger",
                      },
                    ] as const
                  ).map((item) => {
                    const active =
                      outcomeFilter === "all" || outcomeFilter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-pressed={outcomeFilter === item.key}
                        onClick={() => toggleFilter(item.key)}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 transition-colors ${
                          outcomeFilter === item.key
                            ? "border-hairline bg-recessed font-medium text-ink"
                            : active
                              ? "border-transparent text-ink-muted hover:bg-recessed/60 hover:text-ink"
                              : "border-transparent text-ink-subtle opacity-55 hover:opacity-100"
                        }`}
                      >
                        <span
                          className={`size-2 rounded-full ${item.dot}`}
                          aria-hidden="true"
                        />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-4 border-t border-subtle-border pt-3 text-[11px] text-ink-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-full bg-info"
                      aria-hidden="true"
                    />
                    Exact Match
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-full bg-verified"
                      aria-hidden="true"
                    />
                    Answered Precision
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <BeforeAfterDumbbellCard active={chartsActive} />
          <GuardBudgetCard active={chartsActive} />
        </div>

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Scored with{" "}
          <code className="font-mono text-[10.5px]">src/scoring.py</code> on a
          balanced 10-per-type sample. Aggregate metrics only — zero raw
          questions, gold answers, or private shop names are published.
        </p>
      </div>
    </section>
  );
}
