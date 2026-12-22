"use client";

import { AlertTriangle, Loader2, Lock, ShieldAlert } from "lucide-react";
import { lazy, Suspense, useCallback, useState } from "react";
import { useExecutionAdapter } from "@/adapters/context";
import { EvidenceTable } from "@/components/shared/evidence-table";
import { ApiError } from "@/lib/api";
import { formatDurationMs } from "@/lib/format";
import type { SqlPlaygroundResult } from "@/lib/types";

const SqlEditor = lazy(() =>
  import("./sql-editor").then((m) => ({ default: m.SqlEditor })),
);

export function SqlPlayground({
  workspaceId,
  sqlValue,
  onSqlChange,
  schema,
  insertRequest,
  editorMinHeight = "200px",
  fullWidthLayout = false,
}: {
  workspaceId: string;
  sqlValue: string;
  onSqlChange: (sql: string) => void;
  schema?: Record<string, string[]>;
  insertRequest?: { id: number; text: string } | null;
  editorMinHeight?: string;
  fullWidthLayout?: boolean;
}) {
  const adapter = useExecutionAdapter();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SqlPlaygroundResult | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);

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

  const wrapperClass = fullWidthLayout
    ? "flex h-full min-h-0 flex-col bg-surface"
    : "overflow-hidden rounded-lg border border-hairline bg-surface";

  const editorWrapClass = fullWidthLayout
    ? "max-h-[45%] min-h-[160px] shrink-0 overflow-auto bg-surface"
    : "";

  const resultsWrapClass = fullWidthLayout
    ? "min-h-0 flex-1 overflow-auto bg-surface"
    : "";

  return (
    <div className={wrapperClass}>
      {/* Borderless CodeMirror 6 editor */}
      <div className={editorWrapClass}>
        <Suspense
          fallback={
            <div className="flex h-[220px] items-center justify-center bg-surface text-xs text-ink-muted">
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

      {/* Thin editorial toolbar */}
      <div className="flex h-11 shrink-0 flex-wrap items-center justify-between gap-2 border-y border-hairline bg-surface-subtle px-4">
        <div className="flex h-full items-center gap-4">
          <span className="flex h-full items-center border-b-2 border-brand-accent text-xs font-medium text-ink">
            Results
          </span>
          {result && !result.blocked && !result.proof.error && (
            <span className="font-mono text-[11px] text-verified tabular-nums">
              {formatDurationMs(result.proof.elapsed_ms)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 text-xs text-ink-muted whitespace-nowrap">
            <Lock
              className="size-3 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Read-only mode
          </span>

          <button
            type="button"
            disabled={running || !sqlValue.trim()}
            onClick={() => void handleRun()}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full bg-verified px-3.5 text-xs font-medium text-verified-fg whitespace-nowrap transition-colors hover:bg-verified/90 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            to execute read-only SQL against DuckDB 2.0.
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
