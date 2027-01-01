"use client";

import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  FileCode2,
  Loader2,
  Lock,
  ShieldAlert,
} from "lucide-react";
import {
  lazy,
  type PointerEvent as ReactPointerEvent,
  Suspense,
  useCallback,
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
import { ApiError } from "@/lib/api";
import { formatDurationMs } from "@/lib/format";
import type { SqlPlaygroundResult } from "@/lib/types";

const SqlEditor = lazy(() =>
  import("./sql-editor").then((m) => ({ default: m.SqlEditor })),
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
  editorMinHeight = "200px",
  fullWidthLayout = false,
}: {
  workspaceId: string;
  sqlValue: string;
  onSqlChange: (sql: string) => void;
  schema?: Record<string, string[]>;
  templates?: SqlTemplate[];
  insertRequest?: { id: number; text: string } | null;
  editorMinHeight?: string;
  fullWidthLayout?: boolean;
}) {
  const adapter = useExecutionAdapter();
  const isBrowserMode = adapter.mode === "browser";
  const containerRef = useRef<HTMLDivElement>(null);
  const [running, setRunning] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [result, setResult] = useState<SqlPlaygroundResult | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [editorHeightPct, setEditorHeightPct] = useState(DEFAULT_EDITOR_PCT);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);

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
    ? "min-h-0 flex-1 overflow-auto bg-surface"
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
        <hr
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
          className="relative m-0 h-1.5 w-full shrink-0 cursor-row-resize border-0 bg-border-subtle transition-colors after:absolute after:top-1/2 after:left-1/2 after:h-0.5 after:w-10 after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:bg-hairline after:transition-colors hover:bg-brand-accent/35 hover:after:bg-brand-accent focus-visible:bg-brand-accent/45 focus-visible:outline-none"
        />
      )}

      {/* Thin editorial toolbar */}
      <div className="flex h-11 shrink-0 flex-wrap items-center justify-between gap-2 border-y border-hairline bg-surface-subtle px-4">
        <div className="flex h-full items-center gap-3">
          <span className="flex h-full items-center border-b-2 border-brand-accent text-xs font-medium text-ink">
            Results
          </span>
          {result && !result.blocked && !result.proof.error && (
            <span className="font-mono text-[11px] text-verified tabular-nums">
              {formatDurationMs(result.proof.elapsed_ms)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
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

          <button
            type="button"
            disabled={running || !sqlValue.trim()}
            onClick={() => void handleRun()}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-cta px-3.5 text-xs font-medium text-cta-fg whitespace-nowrap transition-colors hover:bg-cta/90 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {running ? (
              <>
                <Loader2
                  className="size-3.5 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Running…
              </>
            ) : (
              <span>Run Ctrl/⌘↵</span>
            )}
          </button>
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
          <p className="px-4 py-8 text-xs text-ink-muted">
            Press{" "}
            <span className="rounded-full border border-hairline bg-recessed/70 px-2 py-0.5 font-mono text-[11px] text-ink">
              Run Ctrl/⌘↵
            </span>{" "}
            to execute read-only SQL against{" "}
            {isBrowserMode ? "DuckDB-Wasm" : "DuckDB 2.0"}.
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
                {result.detail}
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
          <EvidenceTable
            columns={result.proof.columns}
            rows={result.proof.rows}
            totalRowsReturned={result.proof.total_rows_returned}
            elapsedMs={result.proof.elapsed_ms}
            ariaLabel="SQL Playground query results"
            missingFilterValues={result.proof.missing_filter_values}
            flush
          />
        )}
      </div>
    </div>
  );
}
