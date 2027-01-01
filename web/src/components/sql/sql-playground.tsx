"use client";

import {
  AlertTriangle,
  BarChart3,
  Check,
  ChevronDown,
  Columns3,
  Copy,
  FileCode2,
  Loader2,
  Lock,
  Play,
  ShieldAlert,
  Table2,
  X,
} from "lucide-react";
import {
  lazy,
  type PointerEvent as ReactPointerEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useExecutionAdapter } from "@/adapters/context";
import { EvidenceTable } from "@/components/shared/evidence-table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api";
import { computeColumnQuickStats, detectResultChart } from "@/lib/chart-detect";
import {
  formatDurationMs,
  formatGuard2Detail,
  formatNumber,
} from "@/lib/format";
import { formatModShortcut, useIsApplePlatform } from "@/lib/shortcuts";
import type { SqlPlaygroundResult } from "@/lib/types";

const SqlEditor = lazy(() =>
  import("./sql-editor").then((m) => ({ default: m.SqlEditor })),
);

const ResultChart = lazy(() =>
  import("@/components/shared/result-chart").then((m) => ({
    default: m.ResultChart,
  })),
);

export interface SqlTemplate {
  label: string;
  description: string;
  sql: string;
}

const DEFAULT_EDITOR_PCT = 40;
const MIN_EDITOR_PCT = 22;
const MAX_EDITOR_PCT = 72;

export function SqlPlayground({
  workspaceId,
  sqlValue,
  onSqlChange,
  schema,
  templates = [],
  insertRequest,
  onInsertColumn,
  editorMinHeight = "200px",
  fullWidthLayout = false,
}: {
  workspaceId: string;
  sqlValue: string;
  onSqlChange: (sql: string) => void;
  schema?: Record<string, string[]>;
  templates?: SqlTemplate[];
  insertRequest?: { id: number; text: string } | null;
  onInsertColumn?: (colName: string) => void;
  editorMinHeight?: string;
  fullWidthLayout?: boolean;
}) {
  const adapter = useExecutionAdapter();
  const isApple = useIsApplePlatform();
  const runShortcut = formatModShortcut("Enter", isApple);
  const isBrowserMode = adapter.mode === "browser";
  const containerRef = useRef<HTMLDivElement>(null);
  const [running, setRunning] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [result, setResult] = useState<SqlPlaygroundResult | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [resultTab, setResultTab] = useState<"results" | "chart">("results");
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [editorHeightPct, setEditorHeightPct] = useState(DEFAULT_EDITOR_PCT);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

  const hasValidResult = Boolean(
    result && !result.blocked && !result.proof.error,
  );
  const chartConfig = useMemo(() => {
    if (!result || result.blocked || result.proof.error) return null;
    return detectResultChart(result.proof.columns, result.proof.rows);
  }, [result]);
  const colStats = useMemo(() => {
    if (!result || result.blocked || result.proof.error) return [];
    return computeColumnQuickStats(result.proof.columns, result.proof.rows);
  }, [result]);

  useEffect(() => {
    if (!chartConfig && resultTab === "chart") {
      setResultTab("results");
    }
  }, [chartConfig, resultTab]);

  const handleRun = useCallback(async () => {
    const trimmed = sqlValue.trim();
    if (!trimmed || running) return;
    setRunning(true);
    setNetworkError(null);
    try {
      const res = await adapter.runSql(workspaceId, { sql: trimmed });
      setResult(res);
    } catch (err) {
      setResult(null);
      setNetworkError(
        err instanceof ApiError
          ? err.detail
          : "Failed to execute SQL query. Please try again.",
      );
    } finally {
      setRunning(false);
    }
  }, [adapter, running, sqlValue, workspaceId]);

  const handleCopySql = useCallback(async () => {
    if (!sqlValue.trim()) return;
    try {
      await navigator.clipboard.writeText(sqlValue);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 1600);
    } catch {
      setCopiedSql(false);
    }
  }, [sqlValue]);

  function handleSplitPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    const container = containerRef.current;
    if (!container || e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    setIsDraggingSplit(true);

    const rect = container.getBoundingClientRect();
    const handleMove = (ev: PointerEvent) => {
      if (rect.height <= 0) return;
      const pct = ((ev.clientY - rect.top) / rect.height) * 100;
      setEditorHeightPct(
        Math.min(MAX_EDITOR_PCT, Math.max(MIN_EDITOR_PCT, pct)),
      );
    };
    const handleUp = () => {
      setIsDraggingSplit(false);
      target.removeEventListener("pointermove", handleMove);
      target.removeEventListener("pointerup", handleUp);
      target.removeEventListener("pointercancel", handleUp);
    };
    target.addEventListener("pointermove", handleMove);
    target.addEventListener("pointerup", handleUp);
    target.addEventListener("pointercancel", handleUp);
  }

  const wrapperClass = fullWidthLayout
    ? `flex h-full min-h-0 flex-col bg-surface ${isDraggingSplit ? "select-none cursor-row-resize" : ""}`
    : "overflow-hidden rounded-lg border border-hairline bg-surface";

  const editorWrapClass = fullWidthLayout
    ? "min-h-32 shrink-0 overflow-auto bg-surface"
    : "";

  const resultsWrapClass = fullWidthLayout
    ? "min-h-0 flex-1 overflow-hidden bg-surface"
    : "";

  return (
    <div ref={containerRef} className={wrapperClass}>
      {/* Borderless CodeMirror 6 editor */}
      <div
        className={editorWrapClass}
        style={fullWidthLayout ? { height: `${editorHeightPct}%` } : undefined}
      >
        <Suspense
          fallback={
            <div className="flex h-55 items-center justify-center bg-surface text-xs text-ink-muted">
              Loading SQL editor…
            </div>
          }
        >
          <SqlEditor
            value={sqlValue}
            onChange={onSqlChange}
            onRun={() => void handleRun()}
            schema={schema}
            insertRequest={insertRequest}
            borderless
            minHeight={editorMinHeight}
            ariaLabel="Read-only SQL verification editor"
          />
        </Suspense>
      </div>

      {/* Draggable horizontal resize divider in full-viewport SQL view */}
      {fullWidthLayout && (
        // biome-ignore lint/a11y/useSemanticElements: interactive focusable ARIA window splitter (cannot use void <hr>)
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize SQL editor and results panes"
          aria-valuemin={MIN_EDITOR_PCT}
          aria-valuemax={MAX_EDITOR_PCT}
          aria-valuenow={Math.round(editorHeightPct)}
          tabIndex={0}
          onPointerDown={handleSplitPointerDown}
          onDoubleClick={() => setEditorHeightPct(DEFAULT_EDITOR_PCT)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setEditorHeightPct((p) => Math.max(MIN_EDITOR_PCT, p - 4));
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setEditorHeightPct((p) => Math.min(MAX_EDITOR_PCT, p + 4));
            } else if (e.key === "Home") {
              e.preventDefault();
              setEditorHeightPct(DEFAULT_EDITOR_PCT);
            }
          }}
          className="relative m-0 h-1.5 w-full shrink-0 cursor-row-resize bg-border-subtle transition-colors after:absolute after:top-1/2 after:left-1/2 after:h-0.5 after:w-10 after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:bg-hairline after:transition-colors hover:bg-brand-accent/35 hover:after:bg-brand-accent focus-visible:bg-brand-accent/45 focus-visible:outline-none"
        />
      )}

      {/* Thin editorial toolbar with Supabase-style Results | Chart & MotherDuck Columns toggle */}
      <div className="flex h-11 shrink-0 flex-wrap items-center justify-between gap-2 border-y border-hairline bg-surface-subtle px-4">
        <div className="flex h-full items-center gap-4">
          <button
            type="button"
            aria-pressed={resultTab === "results"}
            onClick={() => setResultTab("results")}
            className={`inline-flex h-full cursor-pointer items-center gap-1.5 border-b-2 text-xs transition-colors ${
              resultTab === "results"
                ? "border-brand-accent font-medium text-ink"
                : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            <Table2 className="size-3.5" aria-hidden="true" />
            <span>Results</span>
          </button>

          <button
            type="button"
            disabled={!chartConfig}
            aria-pressed={resultTab === "chart"}
            title={
              chartConfig
                ? "Visualize query result"
                : "Run a query returning 2–60 rows with a label + numeric column to chart"
            }
            onClick={() => setResultTab("chart")}
            className={`inline-flex h-full cursor-pointer items-center gap-1.5 border-b-2 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              resultTab === "chart"
                ? "border-brand-accent font-medium text-ink"
                : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            <BarChart3 className="size-3.5" aria-hidden="true" />
            <span>Chart</span>
          </button>

          {hasValidResult && result && (
            <span className="hidden font-mono text-[11px] text-verified tabular-nums sm:inline">
              {formatDurationMs(result.proof.elapsed_ms)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {hasValidResult && colStats.length > 0 && (
            <button
              type="button"
              aria-pressed={columnsOpen}
              onClick={() => setColumnsOpen((prev) => !prev)}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                columnsOpen
                  ? "bg-recessed font-medium text-ink"
                  : "text-ink-muted hover:bg-recessed hover:text-ink"
              }`}
            >
              <Columns3
                className="size-3.5 shrink-0"
                strokeWidth={1.65}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Columns</span>
            </button>
          )}

          {templates.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    type="button"
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                }
              >
                <FileCode2
                  className="size-3.5 shrink-0"
                  strokeWidth={1.65}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Templates</span>
                <ChevronDown
                  className="size-3 shrink-0 opacity-70"
                  aria-hidden="true"
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {templates.map((tpl) => (
                  <DropdownMenuItem
                    key={tpl.label}
                    onClick={() => onSqlChange(tpl.sql)}
                    className="cursor-pointer flex-col items-start gap-0.5 py-2"
                  >
                    <span className="text-xs font-medium text-ink">
                      {tpl.label}
                    </span>
                    <span className="text-[11px] text-ink-muted">
                      {tpl.description}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          <button
            type="button"
            disabled={!sqlValue.trim()}
            aria-label={copiedSql ? "Copied SQL" : "Copy SQL"}
            title={copiedSql ? "Copied SQL" : "Copy SQL"}
            onClick={() => void handleCopySql()}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {copiedSql ? (
              <Check className="size-3.5 text-verified" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
            )}
          </button>

          <span className="hidden items-center gap-1 px-1 text-xs text-ink-muted whitespace-nowrap md:inline-flex">
            <Lock
              className="size-3 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Read-only
          </span>

          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  disabled={running || !sqlValue.trim()}
                  onClick={() => void handleRun()}
                  className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-cta px-3.5 text-xs font-medium text-cta-fg whitespace-nowrap transition-colors hover:bg-cta/90 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              {running ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>Running…</span>
                </>
              ) : (
                <>
                  <Play className="size-3 fill-current" aria-hidden="true" />
                  <span>Run</span>
                </>
              )}
            </TooltipTrigger>
            <TooltipContent side="bottom">
              Run query · {runShortcut}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      <output aria-live="polite" className="sr-only">
        {running
          ? "Executing read-only SQL query."
          : result?.blocked
            ? "Query blocked by read-only sandbox."
            : result?.proof.error
              ? `DuckDB error: ${result.proof.error}`
              : result
                ? `Query completed, returned ${result.proof.total_rows_returned} rows.`
                : ""}
      </output>

      {/* Flush results or error strips */}
      <div className={resultsWrapClass}>
        {!networkError && !result && (
          <p
            className={`px-4 py-8 text-xs text-ink-muted ${
              fullWidthLayout ? "h-full overflow-y-auto" : ""
            }`}
          >
            Click <span className="font-medium text-ink">Run</span> to execute
            read-only SQL against {isBrowserMode ? "DuckDB-Wasm" : "DuckDB 2.0"}
            .
          </p>
        )}

        {networkError && (
          <div className="flex items-start gap-2.5 border-b border-danger-border bg-danger-bg px-4 py-3 text-xs text-danger">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">Failed to execute query</p>
              <p className="mt-0.5 text-danger/90">{networkError}</p>
            </div>
          </div>
        )}

        {result?.blocked && (
          <div className="flex items-start gap-2.5 border-b border-danger-border bg-danger-bg px-4 py-3 text-xs text-danger">
            <ShieldAlert
              className="mt-0.5 size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-semibold">
                Blocked by read-only sandbox (Guard 2 · HTTP 400)
              </p>
              <p className="font-mono text-[11px] text-danger/90">
                {formatGuard2Detail(result.detail)}
              </p>
            </div>
          </div>
        )}

        {result && !result.blocked && result.proof.error && (
          <div className="flex items-start gap-2.5 border-b border-warning-border bg-warning-bg px-4 py-3 text-xs text-warning">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-semibold">
                DuckDB execution error (read-only allowed)
              </p>
              <p className="font-mono text-[11px] wrap-break-word text-ink">
                {result.proof.error}
              </p>
            </div>
          </div>
        )}

        {result && !result.blocked && !result.proof.error && (
          <div
            className={
              fullWidthLayout ? "flex h-full min-h-0 overflow-hidden" : "flex"
            }
          >
            <div
              className={
                fullWidthLayout
                  ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                  : "min-w-0 flex-1"
              }
            >
              {resultTab === "chart" && chartConfig ? (
                <div
                  className={
                    fullWidthLayout ? "min-h-0 flex-1 overflow-y-auto p-2" : ""
                  }
                >
                  <Suspense
                    fallback={
                      <div className="flex h-60 items-center justify-center text-xs text-ink-muted">
                        Loading chart…
                      </div>
                    }
                  >
                    <ResultChart config={chartConfig} height={260} />
                  </Suspense>
                </div>
              ) : (
                <EvidenceTable
                  columns={result.proof.columns}
                  rows={result.proof.rows}
                  totalRowsReturned={result.proof.total_rows_returned}
                  elapsedMs={result.proof.elapsed_ms}
                  ariaLabel="SQL Playground query results"
                  missingFilterValues={result.proof.missing_filter_values}
                  flush
                  fillHeight={fullWidthLayout}
                />
              )}
            </div>

            {columnsOpen && colStats.length > 0 && (
              <aside
                aria-label="Column quick statistics"
                className={
                  fullWidthLayout
                    ? "hidden h-full min-h-0 w-72 shrink-0 flex-col border-l border-hairline bg-surface-subtle md:flex"
                    : "hidden w-68 shrink-0 flex-col border-l border-hairline bg-surface-subtle md:flex"
                }
              >
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-subtle-border px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-ink">
                      Column stats
                    </p>
                    <p className="font-mono text-[10px] text-ink-muted tabular-nums">
                      {formatNumber(result.proof.rows.length)} rows ·{" "}
                      {colStats.length} cols
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close column stats"
                    onClick={() => setColumnsOpen(false)}
                    className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                <ul className="chat-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
                  {colStats.map((stat) => (
                    <li key={stat.name}>
                      {onInsertColumn ? (
                        <button
                          type="button"
                          title={`Insert "${stat.name}" into editor`}
                          onClick={() => onInsertColumn(stat.name)}
                          className="w-full cursor-pointer space-y-1 rounded-lg border border-subtle-border bg-surface p-2.5 text-left text-[11px] transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono font-medium text-ink">
                              {stat.name}
                            </span>
                            <span className="shrink-0 rounded bg-recessed px-1.5 py-0.5 font-mono text-[9.5px] text-ink-muted uppercase">
                              {stat.kind}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10.5px] text-ink-muted tabular-nums">
                            <span>
                              {formatNumber(stat.distinctCount)} distinct
                            </span>
                            <span>
                              {stat.nullPct > 0
                                ? `${stat.nullPct.toFixed(0)}% null`
                                : "0% null"}
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-recessed">
                            <div
                              className={`h-full rounded-full ${
                                stat.nullPct > 20
                                  ? "bg-warning"
                                  : "bg-verified/70"
                              }`}
                              style={{
                                width: `${Math.max(4, Math.min(100, 100 - stat.nullPct))}%`,
                              }}
                            />
                          </div>
                          {stat.min !== null && stat.max !== null && (
                            <p className="truncate font-mono text-[10px] text-ink-subtle tabular-nums">
                              {stat.min} → {stat.max}
                            </p>
                          )}
                        </button>
                      ) : (
                        <div className="space-y-1 rounded-lg border border-subtle-border bg-surface p-2.5 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono font-medium text-ink">
                              {stat.name}
                            </span>
                            <span className="shrink-0 rounded bg-recessed px-1.5 py-0.5 font-mono text-[9.5px] text-ink-muted uppercase">
                              {stat.kind}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10.5px] text-ink-muted tabular-nums">
                            <span>
                              {formatNumber(stat.distinctCount)} distinct
                            </span>
                            <span>
                              {stat.nullPct > 0
                                ? `${stat.nullPct.toFixed(0)}% null`
                                : "0% null"}
                            </span>
                          </div>
                          <div className="h-1 w-full overflow-hidden rounded-full bg-recessed">
                            <div
                              className={`h-full rounded-full ${
                                stat.nullPct > 20
                                  ? "bg-warning"
                                  : "bg-verified/70"
                              }`}
                              style={{
                                width: `${Math.max(4, Math.min(100, 100 - stat.nullPct))}%`,
                              }}
                            />
                          </div>
                          {stat.min !== null && stat.max !== null && (
                            <p className="truncate font-mono text-[10px] text-ink-subtle tabular-nums">
                              {stat.min} → {stat.max}
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
