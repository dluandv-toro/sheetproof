"use client";

import {
  ArchiveX,
  CalendarDays,
  Database,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Pause,
  Play,
} from "lucide-react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { SheetProofLogo } from "@/components/layout/sheetproof-logo";
import { DuckDbIcon } from "@/components/shared/brand-icons";

const INPUT_SOURCES = [
  {
    name: "SoBanHang.xlsx",
    meta: "Multi-sheet + footers",
    Icon: FileSpreadsheet,
    tone: "text-verified",
  },
  {
    name: "rulebook.md",
    meta: "Business definitions",
    Icon: FileText,
    tone: "text-info",
  },
  {
    name: "README.md",
    meta: "Store export notes",
    Icon: FileText,
    tone: "text-ink-muted",
  },
  {
    name: "calendar.csv",
    meta: "Holidays & cutoffs",
    Icon: CalendarDays,
    tone: "text-warning",
  },
];

const OUTPUT_BENTO = [
  {
    title: "Clean DuckDB tables",
    meta: "Normalized types & UTF-8",
    Icon: DuckDbIcon,
    tone: "bg-verified-bg text-verified",
  },
  {
    title: "Isolated __excluded",
    meta: "File, sheet & row provenance",
    Icon: ArchiveX,
    tone: "bg-warning-bg text-warning",
  },
  {
    title: "SQL proof & lineage",
    meta: "Auditable read-only query",
    Icon: FileCode2,
    tone: "bg-info-bg text-info",
  },
  {
    title: "BOM CSV & Markdown",
    meta: "Excel-safe thread export",
    Icon: Database,
    tone: "bg-recessed text-ink-muted",
  },
];

const BEAM_PATHS = [
  "M 0 38 C 70 38, 70 120, 140 120",
  "M 0 92 C 70 92, 70 120, 140 120",
  "M 0 148 C 70 148, 70 120, 140 120",
  "M 0 202 C 70 202, 70 120, 140 120",
];

const OUT_BEAM_PATHS = [
  "M 0 120 C 70 120, 70 64, 140 64",
  "M 0 120 C 70 120, 70 176, 140 176",
];

/** Notion-inspired Hub-and-Spoke diagram with explicit Pause control for motion accessibility. */
export function IntroFlowDiagram({
  introOpen = true,
}: {
  introOpen?: boolean;
}) {
  const reduced = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const inView = useInView(sectionRef, { amount: 0.15 });
  const [paused, setPaused] = useState(Boolean(reduced));

  useEffect(() => {
    if (reduced) setPaused(true);
  }, [reduced]);

  const animateBeams = introOpen && inView && !paused && !reduced;

  return (
    <section
      ref={sectionRef}
      id="intro-pipeline"
      className="mx-auto max-w-5xl scroll-mt-20 space-y-10 px-6 py-16 sm:px-10 sm:py-20"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl space-y-2">
          <span className="inline-block font-mono text-[11px] font-medium tracking-[0.06em] text-brand-accent uppercase">
            Verification pipeline
          </span>
          <h2 className="text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-[38px] sm:leading-[1.12]">
            Messy spreadsheets in.{" "}
            <span className="text-ink-muted">Auditable SQL proof out.</span>
          </h2>
        </div>

        <button
          type="button"
          aria-label={paused ? "Play animation" : "Pause animation"}
          onClick={() => setPaused((p) => !p)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1.5 text-[11.5px] font-medium text-ink-muted transition-colors hover:border-border-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {paused ? (
            <>
              <Play className="size-3" aria-hidden="true" />
              <span>Play flow</span>
            </>
          ) : (
            <>
              <Pause className="size-3" aria-hidden="true" />
              <span>Pause animation</span>
            </>
          )}
        </button>
      </div>

      {/* Desktop Hub-and-Spoke Layout */}
      <div className="relative rounded-2xl border border-hairline bg-surface p-6 shadow-(--shadow-card) sm:p-8">
        <div className="grid items-center gap-6 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-0">
          {/* Left: 4 Input Source Cards */}
          <div className="space-y-2.5">
            <p className="mb-2 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase md:hidden">
              1. Raw workspace inputs
            </p>
            {INPUT_SOURCES.map(({ name, meta, Icon, tone }) => (
              <div
                key={name}
                className="flex items-center gap-3 rounded-xl border border-hairline bg-surface-subtle px-3.5 py-2.5"
              >
                <Icon
                  className={`size-4 shrink-0 ${tone}`}
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-medium text-ink">
                    {name}
                  </p>
                  <p className="truncate text-[11px] text-ink-muted">{meta}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Center: SVG Beams + Verification Hub */}
          <div className="flex flex-col items-center justify-center md:flex-row">
            <svg
              viewBox="0 0 140 240"
              fill="none"
              aria-hidden="true"
              className="hidden h-60 w-24 text-hairline md:block lg:w-32"
            >
              {BEAM_PATHS.map((d, i) => (
                <g key={d}>
                  <path
                    d={d}
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeDasharray="4 4"
                  />
                  {animateBeams && (
                    <motion.path
                      d={d}
                      stroke="var(--status-verified)"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      initial={{ pathLength: 0.16, pathOffset: 0, opacity: 0 }}
                      animate={{
                        pathOffset: [0, 0.84],
                        opacity: [0, 1, 1, 0],
                      }}
                      transition={{
                        duration: 2.4,
                        repeat: Number.POSITIVE_INFINITY,
                        delay: i * 0.35,
                        ease: "easeInOut",
                      }}
                    />
                  )}
                </g>
              ))}
            </svg>

            <div className="relative flex size-24 flex-col items-center justify-center gap-1.5 rounded-2xl border border-brand-accent-border bg-warm-tint text-center shadow-(--shadow-card) sm:size-28">
              <SheetProofLogo className="size-7" />
              <div>
                <p className="font-serif text-xs font-medium text-ink">
                  SheetProof
                </p>
                <p className="font-mono text-[9.5px] text-brand-accent">
                  AST · Vote · Scan
                </p>
              </div>
            </div>

            <svg
              viewBox="0 0 140 240"
              fill="none"
              aria-hidden="true"
              className="hidden h-60 w-24 text-hairline md:block lg:w-32"
            >
              {OUT_BEAM_PATHS.map((d, i) => (
                <g key={d}>
                  <path
                    d={d}
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeDasharray="4 4"
                  />
                  {animateBeams && (
                    <motion.path
                      d={d}
                      stroke="var(--status-verified)"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      initial={{ pathLength: 0.22, pathOffset: 0, opacity: 0 }}
                      animate={{
                        pathOffset: [0, 0.78],
                        opacity: [0, 1, 1, 0],
                      }}
                      transition={{
                        duration: 2.2,
                        repeat: Number.POSITIVE_INFINITY,
                        delay: 0.6 + i * 0.4,
                        ease: "easeInOut",
                      }}
                    />
                  )}
                </g>
              ))}
            </svg>
          </div>

          {/* Right: 2x2 Output Proof Bento */}
          <div className="space-y-2.5">
            <p className="mb-2 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase md:hidden">
              2. Verified proof artifacts
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {OUTPUT_BENTO.map(({ title, meta, Icon, tone }) => (
                <div
                  key={title}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-hairline bg-surface-subtle p-3.5"
                >
                  <span
                    className={`inline-flex size-7 items-center justify-center rounded-lg ${tone}`}
                  >
                    <Icon
                      className="size-3.5"
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-ink">{title}</p>
                    <p className="text-[11px] leading-snug text-ink-muted">
                      {meta}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
