"use client";

import {
  ArrowUp,
  ArrowUpRight,
  Database,
  Lock,
  Moon,
  Scale,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { animate, motion, useReducedMotion } from "motion/react";
import { type RefObject, type UIEvent, useEffect, useState } from "react";
import { SheetProofLogo } from "@/components/layout/sheetproof-logo";
import {
  BEFORE_AFTER_24_COMPANION_STATS,
  BEFORE_AFTER_24_PCT_SERIES,
  BENCHMARK_80_BY_TYPE,
  BENCHMARK_80_SUMMARY,
  computeBudgetShare,
  computeOutcomeSegments,
  DUAL_ENGINE_COMPARISON,
} from "@/lib/eval-benchmarks";
import { EDITORIAL_EASE, fadeUpItem, staggerContainer } from "@/lib/motion";
import { useThemePreference } from "@/lib/theme";

const FRAME_CONTOURS = [
  "M -20 260 C 80 180, 150 280, 260 150 S 410 70, 500 110",
  "M -20 230 C 70 150, 140 245, 250 120 S 400 40, 500 82",
  "M -20 200 C 60 120, 130 210, 240 90 S 390 14, 500 54",
  "M -20 170 C 50 92, 120 176, 230 62 S 380 -10, 500 28",
];

const QUICK_NAV = [
  { id: "intro-pipeline", label: "Pipeline" },
  { id: "intro-benchmarks", label: "Benchmarks" },
  { id: "intro-architecture", label: "Architecture" },
  { id: "intro-guardrails", label: "Guardrails" },
] as const;

type BenchmarkView = "outcomes" | "precision" | "table";

function IntroEyebrow({ label }: { label: string }) {
  return (
    <span className="inline-block text-[11px] font-medium tracking-[0.06em] text-brand-accent uppercase">
      {label}
    </span>
  );
}

/** Animated count-up strictly for static benchmark KPIs (never live answers). */
function CountUpMetric({
  target,
  active,
  decimals = 0,
  suffix = "",
}: {
  target: number;
  active: boolean;
  decimals?: number;
  suffix?: string;
}) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    if (!active) return;
    if (reduced || target === 0) {
      setDisplay(target);
      return;
    }
    const controls = animate(0, target, {
      duration: 0.72,
      ease: EDITORIAL_EASE,
      onUpdate: (latest) => setDisplay(latest),
    });
    return () => controls.stop();
  }, [active, reduced, target]);

  const text =
    decimals > 0
      ? display.toFixed(decimals)
      : new Intl.NumberFormat("en-US").format(Math.round(display));
  return (
    <>
      {text}
      {suffix}
    </>
  );
}

/** Segmented semi-circular verification arc for the Hero Proof Summary Card. */
function HeroVerificationGauge({ active }: { active: boolean }) {
  const reduced = useReducedMotion();
  const pct = BENCHMARK_80_SUMMARY.exactMatchPct;
  const totalTicks = 40;
  const filledTicks = Math.round((pct / 100) * totalTicks);
  const cx = 110;
  const cy = 104;
  const innerR = 66;
  const outerR = 82;

  const ticks = Array.from({ length: totalTicks }, (_, i) => {
    const t = i / (totalTicks - 1);
    const angle = Math.PI - t * Math.PI;
    const x1 = cx + innerR * Math.cos(angle);
    const y1 = cy - innerR * Math.sin(angle);
    const x2 = cx + outerR * Math.cos(angle);
    const y2 = cy - outerR * Math.sin(angle);
    return { i, x1, y1, x2, y2, filled: i < filledTicks };
  });

  return (
    <div className="relative mx-auto w-full max-w-60">
      <svg
        viewBox="0 0 220 118"
        className="w-full overflow-visible"
        role="img"
        aria-label={`${pct.toFixed(1)}% exact match across ${BENCHMARK_80_SUMMARY.total} benchmark questions`}
      >
        {ticks.map((tick) => (
          <motion.line
            key={tick.i}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            strokeWidth={tick.filled ? 3.2 : 2.6}
            strokeLinecap="round"
            className={
              tick.filled ? "stroke-verified" : "stroke-border-hairline"
            }
            initial={reduced ? false : { opacity: 0.25 }}
            animate={
              active
                ? { opacity: tick.filled ? 1 : 0.7 }
                : { opacity: reduced ? 1 : 0.25 }
            }
            transition={
              reduced
                ? { duration: 0 }
                : {
                    duration: 0.28,
                    delay: tick.i * 0.012,
                    ease: EDITORIAL_EASE,
                  }
            }
          />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-1 flex flex-col items-center text-center">
        <span className="font-sans text-[34px] font-semibold leading-none tracking-[-0.03em] text-ink tabular-nums">
          <CountUpMetric target={pct} active={active} decimals={1} suffix="%" />
        </span>
        <span className="mt-1.5 text-[11px] text-ink-muted">
          Exact Match · {BENCHMARK_80_SUMMARY.correct} /{" "}
          {BENCHMARK_80_SUMMARY.total}
        </span>
      </div>
    </div>
  );
}

/** SVG dumbbell chart strictly on a 0–100% axis for Before -> After percentages. */
function BeforeAfterDumbbellChart({ active }: { active: boolean }) {
  const reduced = useReducedMotion();
  const width = 420;
  const plotLeft = 10;
  const plotRight = 410;
  const plotWidth = plotRight - plotLeft;
  const toX = (pct: number) => plotLeft + (pct / 100) * plotWidth;
  const ticks = [0, 50, 100];

  return (
    <div className="flex h-full flex-col justify-between gap-5">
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
            {ticks.map((tick) => (
              <span key={tick}>{tick}%</span>
            ))}
          </div>
        </div>
      </div>

      {/* Non-percentage companion stats cleanly separated off the % axis */}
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

/** Guard 1 budget headroom meters comparing observed Fast-mode usage vs hard caps. */
function GuardBudgetGauges({ active }: { active: boolean }) {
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
    <div className="flex h-full flex-col justify-between gap-5">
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
                    className={`absolute inset-y-0 left-0 rounded-full ${meter.colorClass}/30`}
                    initial={reduced ? false : { width: 0 }}
                    animate={
                      active
                        ? { width: `${meter.secondaryPct}%` }
                        : { width: 0 }
                    }
                    transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
                  />
                )}
                <motion.span
                  className={`absolute inset-y-0 left-0 rounded-full ${meter.colorClass}`}
                  initial={reduced ? false : { width: 0 }}
                  animate={
                    active ? { width: `${meter.primaryPct}%` } : { width: 0 }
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

/** Compact inline outcome pill for non-100% benchmark rows. */
function RowOutcomeNote({
  abstained,
  wrong,
}: {
  abstained: number;
  wrong: number;
}) {
  if (wrong > 0) {
    return (
      <span className="inline-flex min-w-22 justify-center rounded-full bg-danger-bg px-2 py-0.5 font-mono text-[10.5px] font-medium text-danger tabular-nums whitespace-nowrap">
        {wrong} wrong
      </span>
    );
  }
  if (abstained > 0) {
    return (
      <span className="inline-flex min-w-22 justify-center rounded-full bg-warning-bg px-2 py-0.5 font-mono text-[10.5px] font-medium text-warning tabular-nums whitespace-nowrap">
        {abstained} abstained
      </span>
    );
  }
  return (
    <span className="inline-flex min-w-22 justify-center font-mono text-[10.5px] text-ink-subtle whitespace-nowrap">
      100%
    </span>
  );
}

export function HomeIntroScene({
  introOpen,
  introSceneRef,
  introHeadingRef,
  onScroll,
  onBackToChat,
}: {
  introOpen: boolean;
  introSceneRef: RefObject<HTMLDivElement | null>;
  introHeadingRef: RefObject<HTMLHeadingElement | null>;
  onScroll: (e: UIEvent<HTMLDivElement>) => void;
  onBackToChat: () => void;
}) {
  const reduced = useReducedMotion();
  const { resolvedTheme, setPreference } = useThemePreference();
  const [benchmarkView, setBenchmarkView] = useState<BenchmarkView>("outcomes");
  const [activeSection, setActiveSection] = useState<
    (typeof QUICK_NAV)[number]["id"]
  >(QUICK_NAV[0].id);

  const isDark = resolvedTheme === "dark";

  function handleToggleTheme() {
    setPreference(isDark ? "light" : "dark");
  }

  function jumpToSection(id: (typeof QUICK_NAV)[number]["id"]) {
    const el = document.getElementById(id);
    if (!el) return;
    setActiveSection(id);
    el.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "start",
    });
  }

  function handleContainerScroll(e: UIEvent<HTMLDivElement>) {
    onScroll(e);
    const scroller = e.currentTarget;
    const scrollerTop = scroller.getBoundingClientRect().top;
    const threshold = 140;
    let current: (typeof QUICK_NAV)[number]["id"] = QUICK_NAV[0].id;
    for (const item of QUICK_NAV) {
      const el = document.getElementById(item.id);
      if (!el) continue;
      if (el.getBoundingClientRect().top - scrollerTop <= threshold) {
        current = item.id;
      }
    }
    setActiveSection(current);
  }

  const s = BENCHMARK_80_SUMMARY;
  const correctShare = (s.correct / s.total) * 100;
  const abstainShare = (s.abstained / s.total) * 100;
  const wrongShare = (s.wrong / s.total) * 100;

  return (
    <section
      aria-label="How SheetProof verifies answers"
      aria-hidden={!introOpen || undefined}
      inert={!introOpen || undefined}
      className="relative flex h-full w-full flex-col overflow-hidden bg-canvas"
    >
      {/* Crisp sticky editorial header aligned with page container */}
      <header className="relative z-20 shrink-0 border-b border-subtle-border bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-13 w-full max-w-5xl items-center justify-between gap-4 px-6 sm:px-10">
          <div className="flex min-w-0 items-center gap-2">
            <SheetProofLogo className="size-4.5 shrink-0" />
            <span className="truncate font-serif text-[17px] font-medium tracking-[-0.015em] text-ink">
              SheetProof
            </span>
          </div>

          <nav
            aria-label="Overview sections"
            className="hidden h-full items-center gap-6 md:flex"
          >
            {QUICK_NAV.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "location" : undefined}
                  onClick={() => jumpToSection(item.id)}
                  className={`relative flex h-full cursor-pointer items-center text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? "font-medium text-ink"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[1.5px] bg-brand-accent"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={
                isDark ? "Switch to light mode" : "Switch to dark mode"
              }
              title={isDark ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {isDark ? (
                <Sun className="size-4" strokeWidth={1.7} aria-hidden="true" />
              ) : (
                <Moon className="size-4" strokeWidth={1.7} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onBackToChat}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3.5 py-1.5 text-xs font-medium text-ink whitespace-nowrap transition-colors hover:border-border-strong hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowUp className="size-3.5" aria-hidden="true" />
              <span>Back to Q&amp;A</span>
            </button>
          </div>
        </div>
      </header>

      {/* Full-viewport scroll container */}
      <div
        ref={introSceneRef}
        onScroll={handleContainerScroll}
        className="chat-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-canvas"
      >
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate={introOpen ? "visible" : "hidden"}
          className="relative z-10"
        >
          {/* Band 1 — Hero + Mist Sage Proof Card + Pipeline (bg-canvas) */}
          <div className="mx-auto max-w-5xl space-y-14 px-6 pt-12 pb-16 sm:px-10 sm:pt-16 sm:pb-20 lg:space-y-16 lg:pt-20 lg:pb-24">
            <motion.div
              variants={fadeUpItem}
              className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12"
            >
              <div className="space-y-5 lg:col-span-7">
                <IntroEyebrow label="Verification pipeline" />
                <h1
                  ref={introHeadingRef}
                  tabIndex={-1}
                  className="font-serif text-4xl font-normal tracking-[-0.025em] text-ink outline-none sm:text-5xl sm:leading-[1.08]"
                >
                  From messy spreadsheets
                  <br />
                  to <em className="italic text-brand-accent">auditable</em>{" "}
                  numbers.
                </h1>
                <p className="max-w-lg text-[15px] leading-relaxed text-ink-muted">
                  Every question passes through deterministic trap detection,
                  multi-run SQL consensus, and a read-only DuckDB proof sandbox
                  before showing a single number.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onBackToChat}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-cta px-5 py-2.5 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ArrowUp className="size-3.5" aria-hidden="true" />
                    Start verifying
                  </button>
                  <a
                    href="https://github.com/dluandv-toro/sheetproof"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-5 py-2.5 text-xs font-medium text-ink transition-colors hover:border-border-strong hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    View on GitHub
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>

              {/* Single-frame Proof Summary Card with subtle contour wash */}
              <div className="relative overflow-hidden rounded-2xl border border-hairline bg-surface p-5 shadow-(--shadow-composer) sm:p-6 lg:col-span-5">
                <svg
                  viewBox="0 0 480 280"
                  fill="none"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-44 w-full text-brand-accent/14"
                >
                  {FRAME_CONTOURS.map((d) => (
                    <path key={d} d={d} stroke="currentColor" strokeWidth="1" />
                  ))}
                </svg>

                <div className="relative">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <span className="font-medium text-ink">
                      {s.total}-question suite
                    </span>
                    <span className="font-mono">Fast mode</span>
                  </div>

                  <div className="py-5">
                    <HeroVerificationGauge active={introOpen} />
                  </div>

                  <div className="grid grid-cols-3 gap-3 border-t border-subtle-border pt-4">
                    <div>
                      <p className="text-[11px] text-ink-muted">Precision</p>
                      <p className="mt-0.5 font-sans text-sm font-semibold text-ink tabular-nums">
                        {s.answeredPrecisionPct.toFixed(1)}%
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-ink-muted">Median</p>
                      <p className="mt-0.5 font-sans text-sm font-semibold text-ink tabular-nums">
                        {s.medianLatencySec.toFixed(2)} s
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-ink-muted">Errors</p>
                      <p className="mt-0.5 font-sans text-sm font-semibold text-verified tabular-nums">
                        {s.errors}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* Flat 3-column Pipeline steps directly on bg-canvas */}
            <motion.div
              id="intro-pipeline"
              variants={fadeUpItem}
              className="grid scroll-mt-20 gap-8 md:grid-cols-3 lg:gap-10"
            >
              {/* Step 01 */}
              <div className="flex flex-col justify-between gap-5 border-t border-hairline pt-5">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-medium text-ink-muted">
                      01
                    </span>
                    <ShieldCheck
                      className="size-4 text-verified"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                  </div>
                  <h2 className="text-[15px] font-semibold text-ink">
                    Ingest &amp; 0-LLM trap scan
                  </h2>
                  <p className="text-[13px] leading-relaxed text-ink-muted">
                    Separates totals, footers, and duplicates into{" "}
                    <code className="font-mono text-[11.5px] text-ink">
                      __excluded
                    </code>{" "}
                    while flagging mid-year status shifts and unit-price
                    spreads.
                  </p>
                </div>
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-ink">3,370 clean</span>
                    <span className="text-warning">22 excluded</span>
                  </div>
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-recessed">
                    <span className="h-full w-[94%] bg-verified" />
                    <span className="h-full w-[6%] bg-warning" />
                  </div>
                  <p className="font-mono text-[10.5px] text-ink-muted">
                    Shift: “đã xong” → “Hoàn thành”
                  </p>
                </div>
              </div>

              {/* Step 02 */}
              <div className="flex flex-col justify-between gap-5 border-t border-hairline pt-5">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-medium text-ink-muted">
                      02
                    </span>
                    <Scale
                      className="size-4 text-info"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                  </div>
                  <h2 className="text-[15px] font-semibold text-ink">
                    Anytime wave voting
                  </h2>
                  <p className="text-[13px] leading-relaxed text-ink-muted">
                    Runs independent DuckDB SQL streams with auto-repair and
                    early-stop consensus. Abstains honestly when streams
                    disagree.
                  </p>
                </div>
                <div className="space-y-1.5 pt-2 font-mono text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-ink">Wave 1 · 2/2 agree</span>
                    <span className="font-medium text-verified">
                      Early stop
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-ink-muted">Disagreement</span>
                    <span className="font-medium text-warning">Abstain</span>
                  </div>
                </div>
              </div>

              {/* Step 03 */}
              <div className="flex flex-col justify-between gap-5 border-t border-hairline pt-5">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-medium text-ink-muted">
                      03
                    </span>
                    <Database
                      className="size-4 text-brand-accent"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                  </div>
                  <h2 className="text-[15px] font-semibold text-ink">
                    SQL proof &amp; evidence table
                  </h2>
                  <p className="text-[13px] leading-relaxed text-ink-muted">
                    Attaches exact read-only SQL, lineage chips, UTF-8 BOM CSV
                    export, and one-click handoff to the SQL Playground.
                  </p>
                </div>
                <div className="space-y-1 pt-2 font-mono text-[10.5px] text-ink-muted">
                  <p className="truncate text-ink">
                    SELECT COUNT(*) FROM &quot;sales&quot; WHERE …
                  </p>
                  <p>Lineage: sales · Trạng thái</p>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Band 2 — Full-bleed alternating Verified Benchmarks section */}
          <motion.section
            id="intro-benchmarks"
            variants={fadeUpItem}
            className="scroll-mt-14 border-y border-subtle-border bg-surface-subtle"
          >
            <div className="mx-auto max-w-5xl space-y-8 px-6 py-16 sm:px-10 sm:py-20">
              <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
                <div className="max-w-2xl space-y-2">
                  <IntroEyebrow label="Verified benchmarks" />
                  <h2 className="font-serif text-2xl font-normal tracking-[-0.015em] text-ink sm:text-[34px] sm:leading-[1.15]">
                    92.5% exact match across 80 questions — 96.1% precision when
                    answering.
                  </h2>
                </div>
                <div className="shrink-0 border-l-2 border-hairline pl-3 text-[11.5px] leading-relaxed text-ink-muted">
                  <p className="font-mono text-ink">{s.model}</p>
                  <p>
                    {s.distinctShops} retail shops · Fast mode ·
                    build_views=false
                  </p>
                </div>
              </div>

              {/* Full-width proportion summary bar */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-ink tabular-nums">
                    Correct — {s.correct} ({s.exactMatchPct.toFixed(1)}%)
                  </span>
                  <span className="flex items-center gap-4 text-ink-muted tabular-nums">
                    <span>
                      Abstained — {s.abstained} ({s.abstainRatePct.toFixed(1)}%)
                    </span>
                    <span>
                      Wrong — {s.wrong} ({wrongShare.toFixed(1)}%)
                    </span>
                  </span>
                </div>
                <div
                  className="flex h-2.5 w-full overflow-hidden rounded-full bg-recessed"
                  role="img"
                  aria-label={`${s.correct} correct, ${s.abstained} abstained, ${s.wrong} wrong out of ${s.total}`}
                >
                  <motion.span
                    className="h-full bg-verified"
                    initial={reduced ? false : { width: 0 }}
                    animate={
                      introOpen ? { width: `${correctShare}%` } : { width: 0 }
                    }
                    transition={{ duration: 0.65, ease: EDITORIAL_EASE }}
                  />
                  <motion.span
                    className="h-full bg-warning"
                    initial={reduced ? false : { width: 0 }}
                    animate={
                      introOpen ? { width: `${abstainShare}%` } : { width: 0 }
                    }
                    transition={{
                      duration: 0.65,
                      delay: 0.1,
                      ease: EDITORIAL_EASE,
                    }}
                  />
                  <motion.span
                    className="h-full bg-danger"
                    initial={reduced ? false : { width: 0 }}
                    animate={
                      introOpen ? { width: `${wrongShare}%` } : { width: 0 }
                    }
                    transition={{
                      duration: 0.65,
                      delay: 0.18,
                      ease: EDITORIAL_EASE,
                    }}
                  />
                </div>
              </div>

              {/* Single focal Benchmark card with Outcomes | Precision | Table */}
              <div className="space-y-5 rounded-2xl border border-hairline bg-surface p-5 shadow-(--shadow-card) sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      Performance by answer type
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      10 balanced questions per type · non-100% rows highlighted
                      for quick triage
                    </p>
                  </div>

                  <fieldset className="inline-flex items-center rounded-lg bg-recessed p-0.5 text-[11.5px]">
                    <legend className="sr-only">Benchmark view</legend>
                    {(
                      [
                        { key: "outcomes", label: "Outcomes" },
                        { key: "precision", label: "Precision" },
                        { key: "table", label: "Table" },
                      ] as const
                    ).map((opt) => {
                      const active = benchmarkView === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setBenchmarkView(opt.key)}
                          className={`cursor-pointer rounded-md px-3 py-1 font-medium transition-colors ${
                            active
                              ? "bg-surface text-ink shadow-(--shadow-pill)"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </fieldset>
                </div>

                {benchmarkView === "table" ? (
                  <section
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region per responsive-table guidance
                    tabIndex={0}
                    aria-labelledby="intro-type-table-caption"
                    className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <table className="w-full min-w-135 border-collapse text-[12.5px]">
                      <caption
                        id="intro-type-table-caption"
                        className="sr-only"
                      >
                        Per-type accuracy breakdown for the 80-question balanced
                        evaluation run
                      </caption>
                      <thead className="border-b border-hairline text-[11px] font-medium tracking-wide text-ink-muted uppercase">
                        <tr>
                          <th scope="col" className="py-2.5 pr-4 text-left">
                            Answer type
                          </th>
                          <th scope="col" className="px-3 py-2.5 text-right">
                            Total
                          </th>
                          <th scope="col" className="px-3 py-2.5 text-right">
                            Answered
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
                          const hasAbstain =
                            row.abstained > 0 && row.wrong === 0;
                          return (
                            <tr
                              key={row.type}
                              className={`transition-colors ${
                                isWeak
                                  ? "bg-danger-bg/50 hover:bg-danger-bg/75"
                                  : hasAbstain
                                    ? "bg-warning-bg/55 hover:bg-warning-bg/80"
                                    : "hover:bg-recessed/35"
                              }`}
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
                              <td className="px-3 py-2.5 text-right font-mono text-ink-muted tabular-nums">
                                {row.answered}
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
                      <tfoot className="border-t border-hairline font-semibold text-ink">
                        <tr>
                          <th
                            scope="row"
                            className="py-3 pr-4 text-left text-xs"
                          >
                            Total
                          </th>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            {s.total}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            {s.answered}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-verified tabular-nums">
                            {s.correct}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-danger tabular-nums">
                            {s.wrong}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-warning tabular-nums">
                            {s.abstained}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums">
                            {s.exactMatchPct.toFixed(1)}%
                          </td>
                          <td className="py-3 pl-3 text-right font-mono tabular-nums">
                            {s.answeredPrecisionPct.toFixed(1)}%
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </section>
                ) : (
                  <>
                    {/* Tight scannable analytic rows */}
                    <div className="space-y-1">
                      {BENCHMARK_80_BY_TYPE.map((row) => {
                        const seg = computeOutcomeSegments(row);
                        const isWeak = row.wrong > 0;
                        const hasAbstain = row.abstained > 0 && row.wrong === 0;
                        return (
                          <div
                            key={row.type}
                            className={`grid grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-3 sm:grid-cols-[116px_minmax(0,1fr)_148px] sm:gap-4 ${
                              isWeak
                                ? "bg-danger-bg/55 py-2"
                                : hasAbstain
                                  ? "bg-warning-bg/60 py-2"
                                  : "py-1.5"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate font-mono text-xs font-medium text-ink">
                                {row.type}
                              </p>
                              <p className="hidden text-[10.5px] text-ink-muted sm:block">
                                {row.total} questions
                              </p>
                            </div>

                            <div className="flex w-full items-center">
                              {benchmarkView === "outcomes" ? (
                                <div
                                  className="flex h-2 w-full overflow-hidden rounded-full bg-recessed"
                                  role="img"
                                  aria-label={`${row.type}: ${row.correct} correct, ${row.abstained} abstained, ${row.wrong} wrong out of ${row.total}`}
                                >
                                  {seg.correctPct > 0 && (
                                    <motion.span
                                      className="h-full bg-verified"
                                      initial={reduced ? false : { width: 0 }}
                                      animate={
                                        introOpen
                                          ? { width: `${seg.correctPct}%` }
                                          : { width: 0 }
                                      }
                                      transition={{
                                        duration: 0.55,
                                        ease: EDITORIAL_EASE,
                                      }}
                                    />
                                  )}
                                  {seg.abstainPct > 0 && (
                                    <motion.span
                                      className="h-full bg-warning"
                                      initial={reduced ? false : { width: 0 }}
                                      animate={
                                        introOpen
                                          ? { width: `${seg.abstainPct}%` }
                                          : { width: 0 }
                                      }
                                      transition={{
                                        duration: 0.55,
                                        delay: 0.08,
                                        ease: EDITORIAL_EASE,
                                      }}
                                    />
                                  )}
                                  {seg.wrongPct > 0 && (
                                    <motion.span
                                      className="h-full bg-danger"
                                      initial={reduced ? false : { width: 0 }}
                                      animate={
                                        introOpen
                                          ? { width: `${seg.wrongPct}%` }
                                          : { width: 0 }
                                      }
                                      transition={{
                                        duration: 0.55,
                                        delay: 0.14,
                                        ease: EDITORIAL_EASE,
                                      }}
                                    />
                                  )}
                                </div>
                              ) : (
                                <div
                                  className="relative h-2 w-full overflow-hidden rounded-full bg-recessed"
                                  role="img"
                                  aria-label={`${row.type}: ${row.exactMatchPct}% exact match, ${row.answeredPrecisionPct}% answered precision`}
                                >
                                  <motion.span
                                    className="absolute inset-y-0 left-0 rounded-full bg-info/35"
                                    initial={reduced ? false : { width: 0 }}
                                    animate={
                                      introOpen
                                        ? {
                                            width: `${row.answeredPrecisionPct}%`,
                                          }
                                        : { width: 0 }
                                    }
                                    transition={{
                                      duration: 0.55,
                                      ease: EDITORIAL_EASE,
                                    }}
                                  />
                                  <motion.span
                                    className="absolute inset-y-0 left-0 rounded-full bg-info"
                                    initial={reduced ? false : { width: 0 }}
                                    animate={
                                      introOpen
                                        ? { width: `${row.exactMatchPct}%` }
                                        : { width: 0 }
                                    }
                                    transition={{
                                      duration: 0.5,
                                      ease: EDITORIAL_EASE,
                                    }}
                                  />
                                </div>
                              )}
                            </div>

                            <div className="flex items-center justify-end gap-2.5">
                              <span className="font-sans text-xs font-semibold text-ink tabular-nums">
                                {benchmarkView === "outcomes"
                                  ? `${row.correct}/${row.total}`
                                  : `${row.answeredPrecisionPct.toFixed(0)}%`}
                              </span>
                              <span className="hidden sm:inline-flex">
                                <RowOutcomeNote
                                  abstained={row.abstained}
                                  wrong={row.wrong}
                                />
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Legend */}
                    <div className="flex flex-wrap items-center gap-4 border-t border-subtle-border pt-3.5 text-[11px] text-ink-muted">
                      {benchmarkView === "outcomes" ? (
                        <>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="size-2 rounded-full bg-verified"
                              aria-hidden="true"
                            />
                            Correct ({s.correct})
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="size-2 rounded-full bg-warning"
                              aria-hidden="true"
                            />
                            Abstained ({s.abstained})
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="size-2 rounded-full bg-danger"
                              aria-hidden="true"
                            />
                            Wrong ({s.wrong})
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="size-2 rounded-full bg-info"
                              aria-hidden="true"
                            />
                            Exact Match
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="size-2 rounded-full bg-info/35"
                              aria-hidden="true"
                            />
                            Answered Precision
                          </span>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* 2-Column Insight Cards below */}
              <div className="grid gap-6 md:grid-cols-2">
                <div className="rounded-2xl border border-hairline bg-surface p-5 shadow-(--shadow-card) sm:p-6">
                  <BeforeAfterDumbbellChart active={introOpen} />
                </div>
                <div className="rounded-2xl border border-hairline bg-surface p-5 shadow-(--shadow-card) sm:p-6">
                  <GuardBudgetGauges active={introOpen} />
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-ink-muted">
                Scored with{" "}
                <code className="font-mono text-[10.5px]">src/scoring.py</code>{" "}
                on a balanced 10-per-type sample. Aggregate metrics only — zero
                raw questions, gold answers, or private shop names are
                published.
              </p>
            </div>
          </motion.section>

          {/* Band 3 — Architecture, Guardrails, Closing Banner & Footer (bg-canvas) */}
          <div className="mx-auto max-w-5xl space-y-16 px-6 py-16 sm:px-10 sm:py-20 lg:space-y-20 lg:py-20">
            {/* Chapter 3 — Compact 2-Column Dual-Engine Comparison */}
            <motion.section
              id="intro-architecture"
              variants={fadeUpItem}
              className="scroll-mt-20 space-y-6"
            >
              <div className="space-y-2">
                <IntroEyebrow label="Dual-engine architecture" />
                <h2 className="font-serif text-2xl font-normal tracking-[-0.015em] text-ink sm:text-[34px] sm:leading-tight">
                  One interface, two execution engines
                </h2>
              </div>

              <div className="grid gap-8 md:grid-cols-2 lg:gap-12">
                <div className="border-t border-verified/45 pt-5">
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-ink">
                        Browser Wasm Mode
                      </h3>
                      <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                        DuckDB-Wasm + OPFS
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-verified-bg px-2.5 py-0.5 text-[10.5px] font-medium text-verified">
                      $0 static
                    </span>
                  </div>
                  <dl className="divide-y divide-subtle-border text-xs">
                    {DUAL_ENGINE_COMPARISON.map((row) => (
                      <div
                        key={`wasm-${row.dimension}`}
                        className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 py-2.5"
                      >
                        <dt className="font-medium text-ink-muted">
                          {row.dimension}
                        </dt>
                        <dd className="leading-relaxed text-ink">
                          {row.browserWasm}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>

                <div className="border-t border-hairline pt-5">
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-ink">
                        Server Mode
                      </h3>
                      <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                        FastAPI + DuckDB 2.0
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-recessed px-2.5 py-0.5 text-[10.5px] font-medium text-ink-muted">
                      Self-hosted
                    </span>
                  </div>
                  <dl className="divide-y divide-subtle-border text-xs">
                    {DUAL_ENGINE_COMPARISON.map((row) => (
                      <div
                        key={`srv-${row.dimension}`}
                        className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 py-2.5"
                      >
                        <dt className="font-medium text-ink-muted">
                          {row.dimension}
                        </dt>
                        <dd className="leading-relaxed text-ink">
                          {row.server}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
            </motion.section>

            {/* Chapter 4 — Safety guardrails */}
            <motion.section
              id="intro-guardrails"
              variants={fadeUpItem}
              className="scroll-mt-20 space-y-8"
            >
              <div className="space-y-2">
                <IntroEyebrow label="Safety guardrails" />
                <h2 className="font-serif text-2xl font-normal tracking-[-0.015em] text-ink sm:text-[34px] sm:leading-tight">
                  Hard budgets and read-only execution
                </h2>
              </div>

              <div className="grid gap-8 sm:grid-cols-2 lg:gap-14">
                <div className="space-y-3 border-t border-hairline pt-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <Lock className="size-4 text-verified" aria-hidden="true" />
                    <span>Guard 1 — Hard call &amp; timeout caps</span>
                  </div>
                  <p className="text-[13px] leading-relaxed text-ink-muted">
                    Fast mode enforces bounded LLM calls, repair retries, and
                    wall-clock deadlines so interactive sessions stay
                    predictable.
                  </p>
                  <p className="pt-1 font-mono text-[11px] text-ink-muted tabular-nums">
                    wave1=2 · wave2=+2 · max_calls=6 · max_repairs=1 · cap=90s
                  </p>
                </div>

                <div className="space-y-3 border-t border-hairline pt-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <ShieldCheck
                      className="size-4 text-verified"
                      aria-hidden="true"
                    />
                    <span>Guard 2 — DuckDB 2.0 read-only sandbox</span>
                  </div>
                  <p className="text-[13px] leading-relaxed text-ink-muted">
                    Blocks writes,{" "}
                    <code className="font-mono text-[11.5px] text-ink/90">
                      ATTACH
                    </code>
                    ,{" "}
                    <code className="font-mono text-[11.5px] text-ink/90">
                      COPY
                    </code>
                    ,{" "}
                    <code className="font-mono text-[11.5px] text-ink/90">
                      LOAD
                    </code>
                    , and direct filesystem scans via fail-closed SQL
                    validation.
                  </p>
                  <p className="pt-1 font-mono text-[11px] text-ink-muted">
                    read_only=True · sqlglot AST · 0 silent source edits
                  </p>
                </div>
              </div>
            </motion.section>

            {/* Calm editorial closing card */}
            <motion.div
              variants={fadeUpItem}
              className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-hairline bg-surface-subtle p-7 sm:flex-row sm:items-center sm:p-9"
            >
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium tracking-[0.06em] text-brand-accent uppercase">
                  Open source · MIT License
                </p>
                <h2 className="font-serif text-2xl font-normal tracking-[-0.02em] text-ink sm:text-3xl">
                  Ready to audit your own{" "}
                  <em className="italic text-brand-accent">spreadsheets</em>?
                </h2>
                <p className="text-[13px] text-ink-muted">
                  Launch instantly in Browser Wasm mode or run the FastAPI +
                  DuckDB 2.0 stack locally.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={onBackToChat}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-cta px-5 py-2.5 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowUp className="size-3.5" aria-hidden="true" />
                  Open SheetProof
                </button>
                <a
                  href="https://github.com/dluandv-toro/sheetproof"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-2.5 text-xs font-medium text-ink transition-colors hover:border-ink/25 hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  GitHub
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </a>
              </div>
            </motion.div>

            <footer className="border-t border-subtle-border pt-6 text-xs text-ink-muted">
              Reproduce these benchmarks locally with{" "}
              <code className="font-mono text-[11px] text-ink">
                scripts/eval_benchmark.py
              </code>
              .
            </footer>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
