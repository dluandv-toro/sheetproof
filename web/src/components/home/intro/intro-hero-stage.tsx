"use client";

import {
  AlertTriangle,
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Database,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type RefObject, useRef, useState } from "react";
import { useExecutionAdapter } from "@/adapters/context";
import { EDITORIAL_EASE, EDITORIAL_SPRING, fadeUpItem } from "@/lib/motion";

export type ShowcaseTab = "ask" | "traps" | "sql";
type SandboxQueryId = "valid" | "drop" | "file_scan";

const SANDBOX_QUERIES: Record<
  SandboxQueryId,
  {
    label: string;
    sql: string;
    blocked: boolean;
    badge: string;
    detail: string;
    rows?: Array<{ status: string; rows: string }>;
  }
> = {
  valid: {
    label: "Valid SELECT",
    sql: `SELECT replace(strip_accents(lower("Trạng thái")), 'đ', 'd') AS st,\n       COUNT(*) AS rows\nFROM "sales"\nGROUP BY 1\nORDER BY 2 DESC;`,
    blocked: false,
    badge: "Executed · 69.2 ms · 5 rows",
    detail: "Read-only DuckDB AST verified — zero source mutations.",
    rows: [
      { status: "hoan thanh", rows: "1,670" },
      { status: "da xong", rows: "1,360" },
      { status: "huy don", rows: "185" },
      { status: "tra hang", rows: "151" },
      { status: "dang giao hang", rows: "4" },
    ],
  },
  drop: {
    label: "DROP TABLE sales",
    sql: `DROP TABLE "sales";`,
    blocked: true,
    badge: "Guard 2 Blocked · HTTP 400",
    detail:
      "ReadOnlySqlError: Forbidden DDL statement 'Drop' rejected by sqlglot DuckDB AST guard.",
  },
  file_scan: {
    label: "File scan attempt",
    sql: `SELECT * FROM '/etc/hosts';`,
    blocked: true,
    badge: "Guard 2 Blocked · HTTP 400",
    detail:
      "ReadOnlySqlError: Direct filesystem or remote path scan is disabled inside the sandbox.",
  },
};

const ASK_SAMPLE_ROWS = [
  { month: "2026-01", orders: "312", revenue: "₫468,200,000" },
  { month: "2026-02", orders: "289", revenue: "₫421,150,000" },
  { month: "2026-03", orders: "394", revenue: "₫593,600,000" },
];

const TRAP_STATUS_ROWS = [
  { label: "Hoàn thành", rows: "1,670", span: "2025-09 → 2026-06", kind: "ok" },
  {
    label: "đã xong",
    rows: "1,360",
    span: "2025-01 → 2025-08",
    kind: "warn",
  },
  { label: "Hủy đơn", rows: "185", span: "2025-01 → 2026-06", kind: "muted" },
  {
    label: "Đang giao hàng",
    rows: "4",
    span: "2026-06 → 2026-06",
    kind: "warn",
  },
];

function CornerTick({ className }: { className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute size-2.5 text-ink-subtle/70 ${className}`}
    >
      <svg
        viewBox="0 0 10 10"
        className="size-full"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M5 0V10M0 5H10"
          stroke="currentColor"
          strokeWidth="1"
          strokeLinecap="square"
        />
      </svg>
    </span>
  );
}

/** Minimal zero-dependency SQL preview styled with v5.1 CodeMirror tokens. */
function HighlightedSqlSnippet({ sql }: { sql: string }) {
  const tokenRe =
    /(\b(?:SELECT|FROM|WHERE|GROUP BY|ORDER BY|AS|AND|OR|DROP|TABLE|COUNT|DESC|LIMIT)\b|'(?:[^']|'')*'|"(?:[^"]|"")*"|\b\d+\b)/g;
  const lineEntries: Array<{ key: string; text: string }> = [];
  let charOffset = 0;
  for (const line of sql.split("\n")) {
    lineEntries.push({ key: `ln-${charOffset}-${line}`, text: line });
    charOffset += line.length + 1;
  }
  return (
    <pre className="overflow-x-auto font-mono text-[11.5px] leading-relaxed text-ink">
      {lineEntries.map((lineEntry) => {
        const parts = lineEntry.text.split(tokenRe);
        let pos = 0;
        return (
          <div key={lineEntry.key}>
            {parts.map((part) => {
              const start = pos;
              pos += part.length;
              if (!part) return null;
              let color = "text-ink";
              if (
                /^(SELECT|FROM|WHERE|GROUP BY|ORDER BY|AS|AND|OR|DROP|TABLE|DESC|LIMIT)$/.test(
                  part,
                )
              ) {
                color = "font-medium text-[var(--cm-keyword)]";
              } else if (part === "COUNT") {
                color = "text-[var(--cm-fn)]";
              } else if (part.startsWith("'") || part.startsWith('"')) {
                color = "text-[var(--cm-string)]";
              } else if (/^\d+$/.test(part)) {
                color = "text-[var(--cm-number)]";
              }
              return (
                <span key={`${lineEntry.key}:${start}`} className={color}>
                  {part}
                </span>
              );
            })}
          </div>
        );
      })}
    </pre>
  );
}

/** Hex + Notion inspired Hero lockup with clickable inline pills & live 3-tab product window. */
export function IntroHeroStage({
  introHeadingRef,
  hasWorkspaces,
  onBackToChat,
  onTryDemo,
}: {
  introHeadingRef: RefObject<HTMLHeadingElement | null>;
  hasWorkspaces: boolean;
  onBackToChat: () => void;
  onTryDemo?: () => void;
}) {
  const adapter = useExecutionAdapter();
  const isBrowserDemoReady = adapter.mode === "browser" && !hasWorkspaces;
  const windowRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<ShowcaseTab>("ask");
  const [traceOpen, setTraceOpen] = useState(false);
  const [sandboxId, setSandboxId] = useState<SandboxQueryId>("valid");

  function focusShowcaseTab(tab: ShowcaseTab) {
    setActiveTab(tab);
    windowRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function handlePrimaryCta() {
    if (isBrowserDemoReady && onTryDemo) {
      onTryDemo();
      return;
    }
    onBackToChat();
  }

  const sandbox = SANDBOX_QUERIES[sandboxId];

  return (
    <motion.section
      id="intro-showcase"
      variants={fadeUpItem}
      className="relative scroll-mt-14 overflow-x-clip border-b border-subtle-border"
    >
      {/* Architectural ledger grid dissolving smoothly into canvas */}
      <div
        aria-hidden="true"
        className="sp-ledger-grid pointer-events-none absolute inset-0"
      />

      <div className="relative z-10 mx-auto max-w-5xl px-6 pt-12 pb-16 sm:px-10 sm:pt-16 sm:pb-20">
        {/* Centered Hex-inspired editorial hero lockup */}
        <div className="mx-auto max-w-3xl space-y-5 text-center">
          <span className="inline-block font-mono text-[11px] font-medium tracking-[0.08em] text-brand-accent uppercase">
            Open source · Verifiable spreadsheet engine
          </span>

          <h1
            ref={introHeadingRef}
            tabIndex={-1}
            className="text-4xl font-semibold tracking-[-0.035em] text-ink outline-none sm:text-[54px] sm:leading-[1.06]"
          >
            The spreadsheet workbench
            <br />
            <em className="font-serif font-normal italic tracking-[-0.015em] text-brand-accent">
              for auditable answers.
            </em>
          </h1>

          {/* Inline clickable capability pills controlling the showcase below */}
          <p className="mx-auto max-w-2xl text-[15px] leading-[1.85] text-ink-muted sm:text-base">
            Unifying{" "}
            <button
              type="button"
              onClick={() => focusShowcaseTab("traps")}
              className={`mx-0.5 inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 align-middle text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                activeTab === "traps"
                  ? "border-warning-border bg-warning-bg text-warning"
                  : "border-hairline bg-surface text-ink hover:border-warning-border hover:bg-warning-bg/50"
              }`}
            >
              <AlertTriangle className="size-3" aria-hidden="true" />
              0-LLM Trap Scan
            </button>{" "}
            <button
              type="button"
              onClick={() => focusShowcaseTab("ask")}
              className={`mx-0.5 inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 align-middle text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                activeTab === "ask"
                  ? "border-verified-border bg-verified-bg text-verified"
                  : "border-hairline bg-surface text-ink hover:border-verified-border hover:bg-verified-bg/50"
              }`}
            >
              <CheckCircle2 className="size-3" aria-hidden="true" />
              Wave SQL Consensus
            </button>{" "}
            and{" "}
            <button
              type="button"
              onClick={() => focusShowcaseTab("sql")}
              className={`mx-0.5 inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 align-middle text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                activeTab === "sql"
                  ? "border-info-border bg-info-bg text-info"
                  : "border-hairline bg-surface text-ink hover:border-info-border hover:bg-info-bg/50"
              }`}
            >
              <ShieldCheck className="size-3" aria-hidden="true" />
              Read-Only DuckDB
            </button>{" "}
            in one local-first workspace.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-cta px-5 py-2.5 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {isBrowserDemoReady ? (
                <>
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  Try Demo in Browser
                </>
              ) : (
                <>
                  <ArrowUp className="size-3.5" aria-hidden="true" />
                  Back to Q&amp;A
                </>
              )}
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

        {/* Framed Interactive 3-Tab Product Showcase Window */}
        <div
          ref={windowRef}
          className="relative mx-auto mt-10 max-w-4xl scroll-mt-20 rounded-2xl border border-hairline bg-surface shadow-(--shadow-composer) sm:mt-12"
        >
          <CornerTick className="-top-1.5 -left-1.5" />
          <CornerTick className="-top-1.5 -right-1.5" />
          <CornerTick className="-bottom-1.5 -left-1.5" />
          <CornerTick className="-bottom-1.5 -right-1.5" />

          {/* Window Chrome + Interactive Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle-border bg-surface-subtle/90 px-4 py-2.5 rounded-t-2xl">
            <div className="flex min-w-0 items-center gap-2">
              <Database
                className="size-3.5 shrink-0 text-verified"
                aria-hidden="true"
              />
              <span className="truncate font-mono text-[11.5px] font-medium text-ink">
                Tạp Hóa Minh An (Demo)
              </span>
              <span className="hidden rounded bg-recessed px-1.5 py-0.5 font-mono text-[10px] text-ink-muted sm:inline">
                3,370 rows
              </span>
            </div>

            <fieldset className="inline-flex items-center gap-0.5 rounded-lg border border-subtle-border bg-recessed/80 p-0.5 text-[11.5px]">
              <legend className="sr-only">Interactive showcase preview</legend>
              {(
                [
                  { id: "ask", label: "Ask & SQL Proof" },
                  { id: "traps", label: "Data Traps" },
                  { id: "sql", label: "SQL Sandbox" },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative cursor-pointer rounded-md px-2.5 py-1 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? "font-medium text-ink"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="intro-showcase-tab"
                        transition={EDITORIAL_SPRING}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-md bg-surface shadow-(--shadow-pill)"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </fieldset>
          </div>

          {/* Window Body */}
          <div className="min-h-82 overflow-x-hidden p-4 sm:p-6">
            <AnimatePresence mode="wait">
              {activeTab === "ask" && (
                <motion.div
                  key="tab-ask"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
                  className="grid min-w-0 gap-5 lg:grid-cols-12"
                >
                  {/* Left: Question + Collapsible Consensus Trace + Answer */}
                  <div className="min-w-0 space-y-3.5 lg:col-span-6">
                    <div className="flex justify-end">
                      <p className="max-w-full rounded-2xl bg-recessed px-3.5 py-2 text-xs leading-relaxed text-ink">
                        Tổng doanh thu các đơn hoàn thành trong Q1/2026?
                      </p>
                    </div>

                    <button
                      type="button"
                      aria-expanded={traceOpen}
                      onClick={() => setTraceOpen((p) => !p)}
                      className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-verified-border bg-verified-bg px-2.5 py-1 text-left text-[11px] font-medium text-verified transition-colors hover:bg-focal-strong/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <CheckCircle2 className="size-3" aria-hidden="true" />
                      <span>
                        Verified · Wave 1 (2/2 agree) · 2.1 s · Early stop
                      </span>
                      <ChevronDown
                        className={`size-3 transition-transform ${
                          traceOpen ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {traceOpen && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                          className="overflow-hidden"
                        >
                          <div className="space-y-1.5 rounded-lg border border-subtle-border bg-surface-subtle p-3 font-mono text-[11px] text-ink-muted">
                            <p className="flex justify-between">
                              <span className="text-ink">
                                Stream A · normalized status
                              </span>
                              <span className="text-verified">1.9s · OK</span>
                            </p>
                            <p className="flex justify-between">
                              <span className="text-ink">
                                Stream B · CTE revenue sum
                              </span>
                              <span className="text-verified">2.1s · OK</span>
                            </p>
                            <p className="border-t border-subtle-border pt-1.5 text-[10.5px]">
                              Consensus reached — Wave 2 skipped to preserve
                              budget.
                            </p>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="space-y-1 pt-1">
                      <p className="text-[11px] text-ink-muted">
                        Verified answer (illustrative demo preview)
                      </p>
                      <p className="font-sans text-3xl font-semibold tracking-[-0.025em] text-ink tabular-nums">
                        ₫1,482,950,000
                      </p>
                      <p className="text-xs leading-relaxed text-ink-muted">
                        Computed strictly across{" "}
                        <strong className="font-medium text-ink">995</strong>{" "}
                        completed orders after normalizing{" "}
                        <code className="font-mono text-[11px] text-ink">
                          "Hoàn thành"
                        </code>{" "}
                        and{" "}
                        <code className="font-mono text-[11px] text-ink">
                          "đã xong"
                        </code>
                        .
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10.5px] font-mono text-ink-muted">
                      <span className="text-ink-subtle">Lineage:</span>
                      <span className="rounded bg-recessed px-1.5 py-0.5 text-ink">
                        sales
                      </span>
                      <span className="rounded bg-recessed px-1.5 py-0.5">
                        Trạng thái
                      </span>
                      <span className="rounded bg-recessed px-1.5 py-0.5">
                        Thành tiền
                      </span>
                    </div>
                  </div>

                  {/* Right: SQL Proof + Mini Evidence Table */}
                  <div className="min-w-0 space-y-3 lg:col-span-6">
                    <div className="rounded-xl border border-hairline bg-code p-3.5">
                      <HighlightedSqlSnippet
                        sql={`SELECT strftime("Ngày", '%Y-%m') AS month,\n       COUNT(*) AS orders,\n       SUM("Thành tiền") AS revenue\nFROM "sales"\nWHERE replace(strip_accents(lower("Trạng thái")), 'đ', 'd')\n      IN ('hoan thanh', 'da xong')\nGROUP BY 1 ORDER BY 1 LIMIT 3;`}
                      />
                    </div>

                    <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
                      <table className="w-full border-collapse text-[11.5px]">
                        <thead className="bg-surface-subtle text-[10px] font-medium tracking-wider text-ink-muted uppercase">
                          <tr>
                            <th className="border-b border-subtle-border px-3 py-2 text-left">
                              month
                            </th>
                            <th className="border-b border-subtle-border px-3 py-2 text-right">
                              orders
                            </th>
                            <th className="border-b border-subtle-border px-3 py-2 text-right">
                              revenue
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-subtle-border font-mono tabular-nums">
                          {ASK_SAMPLE_ROWS.map((r) => (
                            <tr key={r.month}>
                              <td className="px-3 py-1.5 text-ink">
                                {r.month}
                              </td>
                              <td className="px-3 py-1.5 text-right text-ink-muted">
                                {r.orders}
                              </td>
                              <td className="px-3 py-1.5 text-right font-medium text-ink">
                                {r.revenue}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </motion.div>
              )}

              {activeTab === "traps" && (
                <motion.div
                  key="tab-traps"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
                  className="space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle-border pb-3">
                    <div>
                      <p className="text-xs font-semibold text-ink">
                        STATUS_FINGERPRINTS · Mid-year label shift detected
                      </p>
                      <p className="text-[11.5px] text-ink-muted">
                        Flagged deterministically with 0 LLM calls before your
                        first question.
                      </p>
                    </div>
                    <span className="rounded-full bg-warning-bg px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-warning">
                      22 rows in sales__excluded
                    </span>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-hairline">
                    <table className="w-full min-w-105 border-collapse text-xs">
                      <thead className="bg-surface-subtle text-[10px] font-medium tracking-wider text-ink-muted uppercase">
                        <tr>
                          <th className="border-b border-subtle-border px-3.5 py-2 text-left">
                            Status label
                          </th>
                          <th className="border-b border-subtle-border px-3 py-2 text-right">
                            Rows
                          </th>
                          <th className="border-b border-subtle-border px-3 py-2 text-left">
                            Date span
                          </th>
                          <th className="border-b border-subtle-border px-3.5 py-2 text-left">
                            Classification
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-subtle-border">
                        {TRAP_STATUS_ROWS.map((row) => (
                          <tr
                            key={row.label}
                            className={
                              row.kind === "warn" ? "bg-warning-bg/55" : ""
                            }
                          >
                            <td className="px-3.5 py-2 font-medium text-ink">
                              {row.label}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-ink tabular-nums">
                              {row.rows}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-ink-muted tabular-nums">
                              {row.span}
                            </td>
                            <td className="px-3.5 py-2 text-[11px]">
                              {row.kind === "warn" ? (
                                <span className="font-medium text-warning">
                                  ● Ambiguous — verify
                                </span>
                              ) : row.kind === "ok" ? (
                                <span className="font-medium text-verified">
                                  ● Completed
                                </span>
                              ) : (
                                <span className="text-ink-muted">
                                  ● Cancelled
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-danger-border/80 bg-danger-bg/45 px-3.5 py-2.5 text-xs">
                      <p className="font-medium text-danger">
                        MIXED_UNIT_PRICE_SPREAD · 23.9×
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-muted">
                        Flags items sold in both single bottle and carton units
                        before summing quantities.
                      </p>
                    </div>
                    <div className="rounded-xl border border-hairline bg-surface-subtle px-3.5 py-2.5 text-xs">
                      <p className="font-medium text-ink">
                        EXCLUDED_SUMMARY_ROWS · Provenance kept
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-muted">
                        Subtotal &amp; duplicate export lines move to{" "}
                        <code className="font-mono text-[10.5px]">
                          __excluded
                        </code>{" "}
                        with original file &amp; row index.
                      </p>
                    </div>
                  </div>
                </motion.div>
              )}

              {activeTab === "sql" && (
                <motion.div
                  key="tab-sql"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
                  className="space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                      <Terminal
                        className="size-3.5 text-brand-accent"
                        aria-hidden="true"
                      />
                      Try Guard 2 AST validation live
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(["valid", "drop", "file_scan"] as const).map((id) => {
                        const active = sandboxId === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setSandboxId(id)}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              active
                                ? id === "valid"
                                  ? "border-verified-border bg-verified-bg font-medium text-verified"
                                  : "border-danger-border bg-danger-bg font-medium text-danger"
                                : "border-hairline bg-surface-subtle text-ink-muted hover:text-ink"
                            }`}
                          >
                            <Play className="size-2.5" aria-hidden="true" />
                            {SANDBOX_QUERIES[id].label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-xl border border-hairline bg-code p-4">
                    <HighlightedSqlSnippet sql={sandbox.sql} />
                  </div>

                  {sandbox.blocked ? (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-xl border border-danger-border bg-danger-bg px-4 py-3 text-xs text-danger"
                    >
                      <ShieldAlert
                        className="mt-0.5 size-4 shrink-0"
                        aria-hidden="true"
                      />
                      <div className="space-y-0.5">
                        <p className="font-semibold">{sandbox.badge}</p>
                        <p className="font-mono text-[11px] text-danger/90">
                          {sandbox.detail}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-medium text-verified">
                          <CheckCircle2
                            className="size-3.5"
                            aria-hidden="true"
                          />
                          {sandbox.badge}
                        </span>
                        <span className="text-ink-muted">{sandbox.detail}</span>
                      </div>
                      <div className="overflow-hidden rounded-xl border border-hairline">
                        <table className="w-full border-collapse text-xs">
                          <thead className="bg-surface-subtle text-[10px] font-medium tracking-wider text-ink-muted uppercase">
                            <tr>
                              <th className="border-b border-subtle-border px-3.5 py-1.5 text-left">
                                st
                              </th>
                              <th className="border-b border-subtle-border px-3.5 py-1.5 text-right">
                                rows
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-subtle-border font-mono text-[11.5px] tabular-nums">
                            {sandbox.rows?.map((r) => (
                              <tr key={r.status}>
                                <td className="px-3.5 py-1.5 text-ink">
                                  {r.status}
                                </td>
                                <td className="px-3.5 py-1.5 text-right text-ink-muted">
                                  {r.rows}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </motion.section>
  );
}
