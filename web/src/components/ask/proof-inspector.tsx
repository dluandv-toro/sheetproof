"use client";

import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Brain,
  Check,
  ChevronDown,
  Columns3,
  Copy,
  FileText,
  Scale,
  Table2,
  Terminal,
} from "lucide-react";
import { motion } from "motion/react";
import { lazy, Suspense, useId, useMemo, useState } from "react";
import { EvidenceTable } from "@/components/shared/evidence-table";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { SqlHighlight } from "@/components/shared/sql-highlight";
import {
  ResponseStatusBadge,
  SeverityBadge,
} from "@/components/shared/status-badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  describeConsensus,
  formatProofTableHero,
  formatVoteAnswerSummary,
  formatVoteGroupRole,
  inferAnswerTypeHint,
  parseAnswer,
} from "@/lib/answer";
import { detectResultChart } from "@/lib/chart-detect";
import { formatCellValue, formatDurationMs, formatNumber } from "@/lib/format";
import { EDITORIAL_EASE, EDITORIAL_SPRING } from "@/lib/motion";
import { formatTrapCopy } from "@/lib/traps";
import type {
  ProofResponse,
  SqlExecutionProof,
  WorkspaceDetail,
} from "@/lib/types";

const ResultChart = lazy(() =>
  import("@/components/shared/result-chart").then((m) => ({
    default: m.ResultChart,
  })),
);

/** Static adaptive hero display backed by `web/src/lib/answer.ts` (zero typewriter / zero [object Object]). */
function AnswerHero({ response }: { response: ProofResponse }) {
  const parsed = parseAnswer(
    response.answer,
    inferAnswerTypeHint(response),
    response.winning_proof,
  );

  if (parsed.kind === "null") {
    return <p className="font-sans text-lg font-semibold text-ink-muted">—</p>;
  }

  if (parsed.kind === "table") {
    return (
      <div className="space-y-0.5">
        <p className="font-sans text-base font-semibold tracking-tight text-ink tabular-nums">
          {formatProofTableHero(parsed)}
        </p>
        {parsed.columns.length > 0 && (
          <p className="truncate text-xs text-ink-muted">
            {parsed.columns.join(" · ")}
          </p>
        )}
      </div>
    );
  }

  if (parsed.kind === "list") {
    if (parsed.totalItems === 0) {
      return (
        <p className="text-xs font-medium text-ink-muted">
          Empty list (0 items)
        </p>
      );
    }
    const visible = parsed.items.slice(0, 6);
    const seen = new Map<string, number>();
    const keyedItems = visible.map((item, pos) => {
      const count = (seen.get(item) ?? 0) + 1;
      seen.set(item, count);
      return {
        key: count === 1 ? item : `${item}#${count}`,
        pos: pos + 1,
        item,
      };
    });
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink">
        {keyedItems.map((entry) => (
          <span
            key={entry.key}
            className="inline-flex items-baseline gap-1 rounded bg-recessed/65 px-2 py-0.5 font-medium"
          >
            <span className="font-mono text-[10px] text-ink-subtle tabular-nums">
              {entry.pos}.
            </span>
            <span className="wrap-break-word">{entry.item}</span>
          </span>
        ))}
        {parsed.items.length > visible.length && (
          <span className="text-[11px] text-ink-muted">
            +{formatNumber(parsed.items.length - visible.length)} more
          </span>
        )}
      </div>
    );
  }

  if (parsed.kind === "number" || parsed.kind === "percent") {
    return (
      <p className="font-sans text-xl font-semibold tracking-[-0.02em] text-ink tabular-nums wrap-break-word">
        {parsed.formatted}
      </p>
    );
  }

  if (parsed.kind === "date") {
    return (
      <p className="font-sans text-lg font-semibold tracking-[-0.015em] text-ink tabular-nums">
        {parsed.formatted}
      </p>
    );
  }

  if (parsed.kind === "boolean") {
    return <p className="text-lg font-semibold text-ink">{parsed.formatted}</p>;
  }

  return (
    <p className="text-sm font-medium leading-relaxed text-ink wrap-break-word">
      {parsed.formatted}
    </p>
  );
}

/** Inline line-numbered SQL with `--cm-*` syntax highlighting and clean wrapping. */
function InlineSqlLines({ sql }: { sql: string }) {
  return <SqlHighlight sql={sql} showLineNumbers />;
}

const MAX_LINEAGE_COLUMNS = 10;

function SqlLineageStrip({
  lineage,
}: {
  lineage: { tables: string[]; columns: string[] };
}) {
  const [expanded, setExpanded] = useState(false);
  const visibleCols = expanded
    ? lineage.columns
    : lineage.columns.slice(0, MAX_LINEAGE_COLUMNS);
  const hiddenCount = lineage.columns.length - visibleCols.length;

  return (
    <section
      aria-label="SQL lineage"
      className="flex flex-wrap items-center gap-1.5 border-t border-subtle-border bg-surface-subtle/60 px-3.5 py-2"
    >
      {lineage.tables.map((tbl) => (
        <span
          key={`tbl-${tbl}`}
          className="inline-flex items-center gap-1 rounded-md border border-verified-border bg-verified-bg/60 px-1.5 py-0.5 font-mono text-[11px] text-verified"
        >
          <Table2
            className="size-3 shrink-0"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <span className="max-w-45 truncate">{tbl}</span>
        </span>
      ))}

      {visibleCols.map((col) => (
        <span
          key={`col-${col}`}
          className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink-muted"
        >
          <Columns3
            className="size-3 shrink-0 opacity-70"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <span className="max-w-40 truncate">{col}</span>
        </span>
      ))}

      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="cursor-pointer rounded-md px-1.5 py-0.5 font-mono text-[11px] text-ink-muted hover:bg-recessed hover:text-ink"
        >
          +{formatNumber(hiddenCount)} more
        </button>
      )}
      {expanded && lineage.columns.length > MAX_LINEAGE_COLUMNS && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="cursor-pointer rounded-md px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-recessed hover:text-ink"
        >
          Show less
        </button>
      )}
    </section>
  );
}

/** Single white frame combining SQL statement + Evidence Table. */
function UnifiedProofCell({
  response,
  onOpenInPlayground,
}: {
  response: ProofResponse;
  onOpenInPlayground: (sql: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "chart">("table");
  const proof = response.winning_proof;
  const chartConfig = useMemo(
    () => (proof ? detectResultChart(proof.columns, proof.rows) : null),
    [proof],
  );

  async function handleCopy() {
    if (!proof?.sql) return;
    try {
      await navigator.clipboard.writeText(proof.sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  if (!proof) return null;

  return (
    <div className="space-y-3.5">
      {/* Block 1: SQL Statement + Lineage */}
      {proof.sql && (
        <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle-border bg-surface-subtle/60 px-3.5 py-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-medium text-ink">SQL</span>
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {formatDurationMs(proof.elapsed_ms)}
              </span>
            </div>

            <div className="flex items-center gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-ink-muted hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {copied ? (
                  <>
                    <Check
                      className="size-3 text-verified"
                      aria-hidden="true"
                    />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="size-3" aria-hidden="true" />
                    Copy
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onOpenInPlayground(proof.sql)}
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-medium text-verified hover:bg-verified-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Terminal className="size-3" aria-hidden="true" />
                Open in SQL
              </button>
            </div>
          </div>

          <div className="bg-code/55">
            <InlineSqlLines sql={proof.sql} />
          </div>

          {proof.lineage &&
            (proof.lineage.tables.length > 0 ||
              proof.lineage.columns.length > 0) && (
              <SqlLineageStrip lineage={proof.lineage} />
            )}
        </div>
      )}

      {/* Block 2: Evidence Output (Table | Chart) */}
      <div className="overflow-hidden rounded-xl border border-hairline bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle-border bg-surface-subtle/60 px-3.5 py-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-medium text-ink">Evidence</span>
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              {formatNumber(proof.total_rows_returned)}{" "}
              {proof.total_rows_returned === 1 ? "row" : "rows"}
            </span>
          </div>

          {chartConfig && (
            <SegmentedControl<"table" | "chart">
              legend="Proof view"
              variant="compact"
              size="xs"
              layoutId="proof-evidence-view-toggle"
              value={viewMode}
              onChange={setViewMode}
              options={[
                {
                  value: "table",
                  label: "Table",
                  icon: <Table2 className="size-3" aria-hidden="true" />,
                },
                {
                  value: "chart",
                  label: "Chart",
                  icon: <BarChart3 className="size-3" aria-hidden="true" />,
                },
              ]}
            />
          )}
        </div>

        {chartConfig && viewMode === "chart" ? (
          <Suspense
            fallback={
              <div className="flex h-52 items-center justify-center text-xs text-ink-muted">
                Loading chart…
              </div>
            }
          >
            <ResultChart config={chartConfig} height={210} compact />
          </Suspense>
        ) : (
          <EvidenceTable
            columns={proof.columns}
            rows={proof.rows}
            totalRowsReturned={proof.total_rows_returned}
            ariaLabel="SQL proof evidence table"
            missingFilterValues={proof.missing_filter_values}
            flush
          />
        )}
      </div>
    </div>
  );
}

function AlternativeProofCard({
  proof,
  index,
  onOpenInPlayground,
}: {
  proof: SqlExecutionProof;
  index: number;
  onOpenInPlayground: (sql: string) => void;
}) {
  const firstPreview =
    proof.rows.length > 0
      ? proof.rows[0].map((v) => formatCellValue(v)).join(" | ")
      : null;

  return (
    <article className="overflow-hidden rounded-xl border border-hairline bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle-border px-3.5 py-2 text-xs">
        <span className="font-medium text-ink">
          Run #{proof.sample_index ?? index}
        </span>
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            {formatDurationMs(proof.elapsed_ms)}
          </span>
          {proof.sql && (
            <button
              type="button"
              onClick={() => onOpenInPlayground(proof.sql)}
              className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-verified hover:underline"
            >
              <Terminal className="size-3" aria-hidden="true" />
              Open in SQL
            </button>
          )}
        </div>
      </div>

      {proof.sql && (
        <div className="max-h-36 overflow-y-auto bg-code/55">
          <SqlHighlight sql={proof.sql} />
        </div>
      )}

      <div className="border-t border-subtle-border bg-surface-subtle px-3.5 py-2 text-xs">
        {proof.error ? (
          <span className="font-mono text-[11px] text-danger">
            {proof.error}
          </span>
        ) : firstPreview ? (
          <span className="font-mono font-medium text-ink tabular-nums">
            {firstPreview}
            {proof.total_rows_returned > 1 && (
              <span className="ml-1.5 text-[11px] font-normal text-ink-muted">
                (+{formatNumber(proof.total_rows_returned - 1)} rows)
              </span>
            )}
          </span>
        ) : (
          <span className="text-[11px] text-ink-muted">0 rows returned</span>
        )}
      </div>
    </article>
  );
}

export function ProofInspector({
  workspace,
  selectedResponse,
  turnNumber,
  activeTab,
  onTabChange,
  onOpenInPlayground,
  instanceId,
}: {
  workspace: WorkspaceDetail;
  selectedResponse: ProofResponse | null;
  turnNumber: number | null;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onOpenInPlayground: (sql: string) => void;
  instanceId?: string;
}) {
  const fallbackId = useId();
  const resolvedId = instanceId ?? fallbackId;
  const [showAllRuns, setShowAllRuns] = useState(false);
  const hasStatusFpTrap = workspace.traps.some(
    (t) => t.code === "STATUS_FINGERPRINTS",
  );

  const consensus = selectedResponse
    ? describeConsensus(selectedResponse)
    : null;

  const queryWarnings = selectedResponse
    ? selectedResponse.trap_warnings.filter(
        (w) => w.scope === "query" || w.scope === "answer",
      )
    : [];
  const workspaceWarnings = selectedResponse
    ? selectedResponse.trap_warnings.filter(
        (w) => w.scope === "workspace" || w.scope === "view",
      )
    : [];

  const isUnanswerableWithoutSql =
    selectedResponse?.status === "unanswerable" &&
    !selectedResponse.winning_proof?.sql &&
    (!selectedResponse.winning_proof?.columns ||
      selectedResponse.winning_proof.columns.length === 0);

  const voteDenom = consensus
    ? Math.max(consensus.totalSamples, consensus.validVotes, 1)
    : 1;

  return (
    <Tabs
      value={activeTab}
      onValueChange={(next) => {
        if (typeof next === "string") onTabChange(next);
      }}
      className="flex h-full min-h-0 flex-col gap-0"
    >
      {/* Single-row h-11 header matching SQL Playground toolbar height */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-hairline bg-surface px-4">
        <TabsList
          variant="line"
          className="max-w-full self-stretch justify-start gap-5 rounded-none bg-transparent p-0 group-data-horizontal/tabs:h-full"
        >
          <TabsTrigger
            value="proof"
            className="relative flex h-full flex-none cursor-pointer items-center rounded-none border-0 px-0 py-0 text-xs font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:hidden"
          >
            <span>SQL Proof</span>
            {activeTab === "proof" && (
              <motion.span
                layoutId={`proof-tab-underline-${resolvedId}`}
                transition={EDITORIAL_SPRING}
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-accent"
              />
            )}
          </TabsTrigger>
          <TabsTrigger
            value="consensus"
            className="relative flex h-full flex-none cursor-pointer items-center gap-1.5 rounded-none border-0 px-0 py-0 text-xs font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:hidden"
          >
            <span>Consensus &amp; Rules</span>
            {consensus && consensus.totalSamples > 0 && (
              <span className="rounded bg-recessed px-1.5 py-0.5 font-mono text-[10px] leading-none text-ink-muted tabular-nums">
                {formatNumber(consensus.validVotes)}/
                {formatNumber(consensus.totalSamples)}
              </span>
            )}
            {activeTab === "consensus" && (
              <motion.span
                layoutId={`proof-tab-underline-${resolvedId}`}
                transition={EDITORIAL_SPRING}
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-accent"
              />
            )}
          </TabsTrigger>
        </TabsList>

        <div className="flex shrink-0 items-center gap-2">
          {selectedResponse && (
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${
                selectedResponse.status === "answered"
                  ? "bg-verified"
                  : selectedResponse.status === "abstain"
                    ? "bg-warning"
                    : "bg-ink-subtle"
              }`}
            />
          )}
          {turnNumber !== null && (
            <span className="font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap">
              Turn #{turnNumber}
            </span>
          )}
        </div>
      </div>

      {/* Independent scrollable tab body */}
      <div className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <TabsContent value="proof" className="mt-0 space-y-4">
          {!selectedResponse ? (
            <div className="space-y-2 rounded-2xl border border-dashed border-hairline bg-surface px-5 py-14 text-center">
              <p className="font-serif text-lg font-medium text-ink">
                No answer selected
              </p>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-ink-muted">
                Ask a question on the left to inspect its answer, SQL proof, and
                evidence table in one unified view. Or jump to{" "}
                <Link
                  to="/workspaces/$workspaceId/sql"
                  params={{ workspaceId: workspace.workspace_id }}
                  className="font-medium text-brand-accent underline underline-offset-2"
                >
                  SQL
                </Link>{" "}
                in the top bar to query directly.
              </p>
            </div>
          ) : (
            <>
              {/* Flat Proof Summary Header — keeps SQL & Evidence as the only 2 bordered cards */}
              <div className="space-y-1.5 border-b border-subtle-border pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <ResponseStatusBadge status={selectedResponse.status} />
                    {consensus?.heroVotesLabel && (
                      <span className="font-mono text-[11.5px] text-ink-muted tabular-nums">
                        {consensus.heroVotesLabel}
                      </span>
                    )}
                    <span className="text-ink-subtle">·</span>
                    <span className="text-ink-muted">
                      {selectedResponse.mode === "thorough"
                        ? "Deep (8+4)"
                        : "Fast (2+2)"}
                    </span>
                    {selectedResponse.as_of_date && (
                      <>
                        <span className="text-ink-subtle">·</span>
                        <span className="font-mono text-[11.5px] text-ink-muted tabular-nums">
                          as of {selectedResponse.as_of_date}
                        </span>
                      </>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-ink-subtle tabular-nums whitespace-nowrap">
                    {formatDurationMs(selectedResponse.elapsed_ms)} ·{" "}
                    {selectedResponse.llm_calls_used} calls
                  </span>
                </div>

                {!isUnanswerableWithoutSql && (
                  <AnswerHero response={selectedResponse} />
                )}

                {!isUnanswerableWithoutSql &&
                  selectedResponse.applied_rules.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-info">
                      {selectedResponse.applied_rules.map((rule) => (
                        <span
                          key={rule}
                          className="inline-flex items-center gap-1 rounded bg-info-bg/80 px-2 py-0.5"
                        >
                          <FileText
                            className="size-3 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          {rule}
                        </span>
                      ))}
                    </div>
                  )}
              </div>

              {selectedResponse.status === "abstain" && consensus && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg/75 px-4 py-3 text-xs">
                  <div className="flex items-start gap-2 text-ink">
                    <Scale
                      className="mt-0.5 size-4 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <span>
                      <strong className="text-warning">
                        {consensus.bannerTitle}:
                      </strong>{" "}
                      {consensus.bannerDetail}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onTabChange("consensus")}
                    className="inline-flex cursor-pointer items-center gap-1 font-medium text-warning hover:underline whitespace-nowrap"
                  >
                    {selectedResponse.alternative_proofs.length >= 2
                      ? "Compare runs"
                      : "View details"}
                    <ArrowRight className="size-3" aria-hidden="true" />
                  </button>
                </div>
              )}

              {isUnanswerableWithoutSql ? (
                <div className="space-y-3 rounded-2xl border border-hairline bg-surface px-4 py-4 shadow-(--shadow-card)">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-ink">
                      Insufficient data in this workspace to answer
                    </p>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      No SQL query was executed because this workspace does not
                      contain the required tables or fields.
                    </p>
                  </div>

                  {selectedResponse.applied_rules.length > 0 && (
                    <div className="space-y-1.5 border-t border-subtle-border pt-3">
                      <span className="block text-[11px] font-medium text-ink-muted">
                        Checked rules
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-info">
                        {selectedResponse.applied_rules.map((rule) => (
                          <span
                            key={rule}
                            className="inline-flex items-center gap-1 rounded bg-info-bg px-2 py-0.5"
                          >
                            <FileText
                              className="size-3 shrink-0"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            {rule}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="border-t border-subtle-border pt-2.5 font-mono text-[11px] text-ink-muted tabular-nums">
                    {formatDurationMs(selectedResponse.elapsed_ms)} ·{" "}
                    {selectedResponse.llm_calls_used} calls
                  </p>
                </div>
              ) : (
                <UnifiedProofCell
                  response={selectedResponse}
                  onOpenInPlayground={onOpenInPlayground}
                />
              )}

              {queryWarnings.length > 0 && (
                <div className="space-y-2">
                  {queryWarnings.map((w) => {
                    const copy = formatTrapCopy(w);
                    const wKey = `${w.code}:${w.table ?? ""}:${w.column ?? ""}:${w.affected_rows}:${copy.title}`;
                    return (
                      <div
                        key={wKey}
                        className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-bg/65 px-3.5 py-2.5 text-xs"
                      >
                        <AlertTriangle
                          className="mt-0.5 size-3.5 shrink-0 text-warning"
                          aria-hidden="true"
                        />
                        <div className="space-y-0.5">
                          <p className="font-medium text-ink">{copy.title}</p>
                          <p className="text-ink-muted">{copy.detail}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </TabsContent>

        {/* Tab 2: Consensus, GPU scaleX vote bars, Alternative Proofs, Rules & Thinking */}
        <TabsContent value="consensus" className="mt-0 space-y-4">
          {!selectedResponse ? (
            <p className="rounded-lg border border-dashed border-hairline bg-surface/70 px-4 py-10 text-center text-xs text-ink-muted">
              Select or ask a question to inspect vote consensus and applied
              rules.
            </p>
          ) : (
            <>
              {/* Consensus Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-surface px-4 py-3 text-xs">
                <div className="flex items-center gap-2">
                  <ResponseStatusBadge status={selectedResponse.status} />
                  {consensus && consensus.totalSamples > 0 && (
                    <span className="font-mono text-ink-muted tabular-nums">
                      {Math.round(selectedResponse.confidence * 100)}% agreement
                      · {formatNumber(consensus.validVotes)}/
                      {formatNumber(consensus.totalSamples)} valid
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                  {selectedResponse.mode === "thorough"
                    ? "Deep (8+4)"
                    : "Fast (2+2)"}{" "}
                  · {formatDurationMs(selectedResponse.elapsed_ms)}
                </span>
              </div>

              {/* Consensus Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-surface px-4 py-3 text-xs">
                <div className="flex items-center gap-2">
                  <ResponseStatusBadge status={selectedResponse.status} />
                  {consensus && consensus.totalSamples > 0 && (
                    <span className="font-mono text-ink-muted tabular-nums">
                      {Math.round(selectedResponse.confidence * 100)}% agreement
                      · {formatNumber(consensus.validVotes)}/
                      {formatNumber(consensus.totalSamples)} valid
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-ink-subtle tabular-nums">
                  {selectedResponse.mode === "thorough"
                    ? "Deep (8+4)"
                    : "Fast (2+2)"}{" "}
                  · {formatDurationMs(selectedResponse.elapsed_ms)}
                </span>
              </div>

              {selectedResponse.status === "abstain" && consensus && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-border bg-warning-bg/75 px-4 py-3 text-xs">
                  <div className="flex items-start gap-2 text-ink">
                    <Scale
                      className="mt-0.5 size-4 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <span>
                      <strong className="text-warning">
                        {consensus.bannerTitle}
                      </strong>{" "}
                      — {consensus.bannerDetail}
                    </span>
                  </div>
                  {hasStatusFpTrap &&
                    consensus.abstainReason === "conflicting" && (
                      <Link
                        to="/workspaces/$workspaceId"
                        params={{ workspaceId: workspace.workspace_id }}
                        className="inline-flex items-center gap-1 font-medium text-warning hover:underline whitespace-nowrap"
                      >
                        Review STATUS_FINGERPRINTS
                        <ArrowRight className="size-3" aria-hidden="true" />
                      </Link>
                    )}
                </div>
              )}

              {/* Vote groups with GPU scaleX proportion bar */}
              <section className="space-y-2">
                <h3 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                  Vote breakdown
                </h3>
                {selectedResponse.vote_groups.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    No valid votes recorded.
                  </p>
                ) : (
                  <div className="divide-y divide-subtle-border overflow-hidden rounded-xl border border-hairline bg-surface">
                    {selectedResponse.vote_groups.map((grp, idx) => {
                      const isPrimary =
                        selectedResponse.status === "answered" && idx === 0;
                      const roleLabel = formatVoteGroupRole(
                        selectedResponse,
                        idx,
                      );
                      const ratio = Math.max(
                        0,
                        Math.min(1, grp.count / voteDenom),
                      );
                      return (
                        <div key={grp.key} className="space-y-2 px-4 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                              <span className="truncate font-mono text-xs font-semibold text-ink tabular-nums">
                                {formatVoteAnswerSummary(grp.answer, grp.type)}
                              </span>
                              <span
                                className={
                                  isPrimary
                                    ? "font-medium text-verified"
                                    : "text-ink-muted"
                                }
                              >
                                {roleLabel}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono font-medium text-ink tabular-nums">
                              {formatNumber(grp.count)}{" "}
                              {grp.count === 1 ? "vote" : "votes"}
                            </span>
                          </div>

                          <div
                            aria-hidden="true"
                            className="h-1.5 w-full overflow-hidden rounded-full bg-recessed"
                          >
                            <motion.div
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: ratio }}
                              transition={{
                                duration: 0.45,
                                delay: idx * 0.05,
                                ease: EDITORIAL_EASE,
                              }}
                              style={{ originX: 0 }}
                              className={`h-full w-full rounded-full ${
                                isPrimary
                                  ? "bg-verified"
                                  : selectedResponse.status === "abstain"
                                    ? "bg-warning"
                                    : "bg-brand-accent/70"
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Alternative proofs (collapsed beyond 2 runs for Deep mode readability) */}
              {selectedResponse.alternative_proofs.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                    {consensus?.altProofsHeading ??
                      `Reference SQL runs (${formatNumber(selectedResponse.alternative_proofs.length)})`}
                  </h3>
                  <div
                    className={`grid gap-3 ${
                      selectedResponse.alternative_proofs.length >= 2
                        ? "md:grid-cols-2"
                        : ""
                    }`}
                  >
                    {(showAllRuns
                      ? selectedResponse.alternative_proofs
                      : selectedResponse.alternative_proofs.slice(0, 2)
                    ).map((alt, idx) => (
                      <AlternativeProofCard
                        key={`${alt.sample_index ?? idx}-${alt.sql.slice(0, 24)}`}
                        proof={alt}
                        index={idx}
                        onOpenInPlayground={onOpenInPlayground}
                      />
                    ))}
                  </div>
                  {selectedResponse.alternative_proofs.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setShowAllRuns((prev) => !prev)}
                      className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-brand-accent transition-colors hover:bg-warm-tint"
                    >
                      {showAllRuns
                        ? "Show first 2 runs"
                        : `Show ${formatNumber(selectedResponse.alternative_proofs.length - 2)} more runs`}
                    </button>
                  )}
                </section>
              )}

              {/* Applied rules (flat hairline list) */}
              <section className="space-y-1.5">
                <h3 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                  Applied rules
                </h3>
                {selectedResponse.applied_rules.length > 0 ? (
                  <ul className="divide-y divide-subtle-border overflow-hidden rounded-xl border border-hairline bg-surface">
                    {selectedResponse.applied_rules.map((rule) => (
                      <li
                        key={rule}
                        className="flex items-start gap-2.5 px-3.5 py-2.5 text-xs text-ink"
                      >
                        <FileText
                          className="mt-0.5 size-3.5 shrink-0 text-info"
                          aria-hidden="true"
                        />
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-ink-muted">
                    {workspace.rulebook
                      ? "No specific rulebook clauses matched this question."
                      : "No rulebook attached to this workspace."}
                  </p>
                )}
              </section>

              {/* Trap warnings rendered as flat hairline rows */}
              {(queryWarnings.length > 0 || workspaceWarnings.length > 0) && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                    Data warnings (
                    {formatNumber(
                      queryWarnings.length + workspaceWarnings.length,
                    )}
                    )
                  </h3>
                  {queryWarnings.length > 0 && (
                    <div className="divide-y divide-subtle-border overflow-hidden rounded-xl border border-hairline bg-surface">
                      {queryWarnings.map((w) => {
                        const copy = formatTrapCopy(w);
                        const wKey = `q:${w.code}:${w.table ?? ""}:${w.column ?? ""}:${w.affected_rows}:${copy.title}`;
                        return (
                          <div
                            key={wKey}
                            className="space-y-1 px-3.5 py-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <SeverityBadge severity={w.severity} />
                              <span className="font-mono text-[10.5px] text-ink-subtle">
                                {w.code}
                              </span>
                            </div>
                            <p className="font-medium text-ink">{copy.title}</p>
                            <p className="text-ink-muted">{copy.detail}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {workspaceWarnings.length > 0 && (
                    <Collapsible>
                      <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1.5 text-xs text-ink-muted hover:text-ink">
                        <ChevronDown
                          className="size-3.5 transition-transform group-data-panel-open:rotate-180"
                          aria-hidden="true"
                        />
                        Show {formatNumber(workspaceWarnings.length)}{" "}
                        workspace-level{" "}
                        {workspaceWarnings.length === 1
                          ? "warning"
                          : "warnings"}
                      </CollapsibleTrigger>
                      <CollapsibleContent className="mt-2 divide-y divide-subtle-border overflow-hidden rounded-lg border border-hairline bg-surface">
                        {(() => {
                          const seen = new Map<string, number>();
                          return workspaceWarnings.map((w) => {
                            const copy = formatTrapCopy(w);
                            const base = `ws:${w.code}:${w.table ?? ""}:${w.column ?? ""}:${w.affected_rows}`;
                            const count = (seen.get(base) ?? 0) + 1;
                            seen.set(base, count);
                            const wKey =
                              count === 1 ? base : `${base}#${count}`;
                            return (
                              <div
                                key={wKey}
                                className="flex flex-wrap items-center gap-2 px-3.5 py-2 text-xs"
                              >
                                <SeverityBadge severity={w.severity} />
                                <span className="font-mono text-[11px] text-ink-muted">
                                  {w.code}
                                </span>
                                <span className="text-ink">{copy.title}</span>
                              </div>
                            );
                          });
                        })()}
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </section>
              )}

              {/* Collapsed reasoning */}
              {selectedResponse.thinking && (
                <Collapsible defaultOpen={false}>
                  <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink">
                    <Brain
                      className="size-3.5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>Model reasoning (collapsed by default)</span>
                    <ChevronDown
                      className="size-3.5 transition-transform group-data-panel-open:rotate-180"
                      aria-hidden="true"
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-2">
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap wrap-break-word rounded-lg border border-hairline bg-surface p-3.5 font-mono text-xs leading-relaxed text-ink">
                      {selectedResponse.thinking}
                    </pre>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </>
          )}
        </TabsContent>
      </div>
    </Tabs>
  );
}
