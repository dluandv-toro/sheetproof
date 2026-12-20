"use client";

import { AlertTriangle, Loader2, Lock, ShieldAlert } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { EvidenceTable } from "@/components/sheetproof/evidence-table";
import { ApiError, runWorkspaceSql } from "@/lib/api";
import { formatDurationMs } from "@/lib/format";
import type { SqlPlaygroundResult } from "@/lib/types";

const SqlEditor = dynamic(
  () => import("./sql-editor").then((m) => m.SqlEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[220px] items-center justify-center bg-surface text-xs text-ink-muted">
        Đang tải trình soạn SQL…
      </div>
    ),
  },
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
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SqlPlaygroundResult | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);

  const handleRun = useCallback(async () => {
    const trimmed = sqlValue.trim();
    if (!trimmed || running) return;
    setRunning(true);
    setNetworkError(null);
    try {
      const res = await runWorkspaceSql(workspaceId, { sql: trimmed });
      setResult(res);
    } catch (err) {
      setResult(null);
      setNetworkError(
        err instanceof ApiError
          ? err.detail
          : "Không thể thực thi SQL. Vui lòng thử lại.",
      );
    } finally {
      setRunning(false);
    }
  }, [running, sqlValue, workspaceId]);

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
        <SqlEditor
          value={sqlValue}
          onChange={onSqlChange}
          onRun={() => void handleRun()}
          schema={schema}
          insertRequest={insertRequest}
          borderless
          minHeight={editorMinHeight}
          ariaLabel="Trình soạn SQL kiểm chứng chỉ đọc"
        />
      </div>

      {/* Supabase-style thin single toolbar */}
      <div className="flex h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-y border-hairline bg-surface-subtle px-4">
        <div className="flex h-full items-center gap-4">
          <span className="flex h-full items-center border-b-2 border-ink text-xs font-medium text-ink">
            Kết quả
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
            Chế độ chỉ đọc
          </span>

          <button
            type="button"
            disabled={running || !sqlValue.trim()}
            onClick={() => void handleRun()}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-verified px-3 text-xs font-medium text-verified-fg whitespace-nowrap transition-colors hover:bg-verified/90 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {running ? (
              <>
                <Loader2
                  className="size-3.5 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Đang chạy…
              </>
            ) : (
              <span>Chạy Ctrl/⌘↵</span>
            )}
          </button>
        </div>
      </div>

      <output aria-live="polite" className="sr-only">
        {running
          ? "Đang thực thi truy vấn SQL chỉ đọc."
          : result?.blocked
            ? "Đã chặn truy vấn theo chế độ chỉ đọc."
            : result?.proof.error
              ? `Lỗi DuckDB: ${result.proof.error}`
              : result
                ? `Truy vấn hoàn tất, trả về ${result.proof.total_rows_returned} dòng.`
                : ""}
      </output>

      {/* Flush results or error strips inside the exact same single frame */}
      <div className={resultsWrapClass}>
        {!networkError && !result && (
          <p className="px-4 py-8 text-xs text-ink-muted">
            Nhấn{" "}
            <span className="rounded border border-hairline bg-recessed/70 px-1.5 py-0.5 font-mono text-[11px] text-ink">
              Chạy Ctrl/⌘↵
            </span>{" "}
            để thực thi câu lệnh SQL chỉ đọc trên DuckDB 2.0.
          </p>
        )}

        {networkError && (
          <div className="flex items-start gap-2.5 bg-danger-bg px-4 py-3 text-xs text-danger">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">Lỗi kết nối</p>
              <p className="mt-0.5 text-danger/90">{networkError}</p>
            </div>
          </div>
        )}

        {result?.blocked && (
          <div className="flex items-start gap-2.5 bg-danger-bg px-4 py-3.5 text-xs text-danger">
            <ShieldAlert
              className="mt-0.5 size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-semibold">
                Đã chặn theo chế độ chỉ đọc (Guard 2)
              </p>
              <p className="font-mono text-[11px] text-danger/95">
                {result.detail ?? result.proof.error}
              </p>
              <p className="text-[11px] text-ink-muted">
                Sandbox chặn lệnh ghi, ATTACH, COPY, LOAD, PRAGMA, đa câu lệnh
                và hàm đọc file trực tiếp từ đĩa.
              </p>
            </div>
          </div>
        )}

        {result && !result.blocked && result.proof.error && (
          <div className="flex items-start gap-2.5 bg-warning-bg px-4 py-3 text-xs text-warning">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <p className="font-semibold">Lỗi cú pháp / thực thi DuckDB</p>
              <p className="font-mono text-[11px] text-ink">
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
            ariaLabel="Kết quả truy vấn SQL Playground"
            missingFilterValues={result.proof.missing_filter_values}
            flush
          />
        )}
      </div>
    </div>
  );
}
