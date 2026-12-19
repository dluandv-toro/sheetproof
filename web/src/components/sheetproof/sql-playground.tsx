"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  Play,
  ShieldAlert,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { EvidenceTable } from "@/components/sheetproof/evidence-table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, runWorkspaceSql } from "@/lib/api";
import { formatDurationMs } from "@/lib/format";
import type { SqlPlaygroundResult } from "@/lib/types";

const SqlEditor = dynamic(
  () => import("./sql-editor").then((m) => m.SqlEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[180px] items-center justify-center rounded-md border border-hairline bg-recessed/40 text-xs text-ink-muted">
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
}: {
  workspaceId: string;
  sqlValue: string;
  onSqlChange: (sql: string) => void;
  schema?: Record<string, string[]>;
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

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-recessed/40 px-3 py-2">
        <Badge
          variant="outline"
          className="gap-1 whitespace-nowrap border-verified-border bg-verified-bg text-verified"
        >
          <Lock
            className="size-3 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          Chế độ chỉ đọc (Read-only Sandbox)
        </Badge>

        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-[11px] text-ink-muted sm:inline">
            Ctrl/Cmd + Enter
          </span>
          <Button
            type="button"
            size="sm"
            disabled={running || !sqlValue.trim()}
            onClick={() => void handleRun()}
            className="cursor-pointer whitespace-nowrap"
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
              <>
                <Play
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Chạy SQL
              </>
            )}
          </Button>
        </div>
      </div>

      <SqlEditor
        value={sqlValue}
        onChange={onSqlChange}
        onRun={() => void handleRun()}
        schema={schema}
        minHeight="180px"
        ariaLabel="Trình soạn SQL kiểm chứng chỉ đọc"
      />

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

      {networkError && (
        <Alert className="border-danger-border bg-danger-bg text-danger">
          <AlertTriangle
            className="size-4 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <AlertTitle>Lỗi kết nối</AlertTitle>
          <AlertDescription className="text-danger/90">
            {networkError}
          </AlertDescription>
        </Alert>
      )}

      {result?.blocked && (
        <Alert className="border-danger-border bg-danger-bg text-danger">
          <ShieldAlert
            className="size-4 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <AlertTitle>Đã chặn theo chế độ chỉ đọc (Guard 2)</AlertTitle>
          <AlertDescription className="space-y-1 text-danger/95">
            <p className="font-mono text-xs">
              {result.detail ?? result.proof.error}
            </p>
            <p className="text-xs text-ink-muted">
              Sandbox chặn lệnh ghi, ATTACH, COPY, LOAD, PRAGMA, đa câu lệnh và
              hàm đọc file trực tiếp từ đĩa.
            </p>
          </AlertDescription>
        </Alert>
      )}

      {result && !result.blocked && result.proof.error && (
        <Alert className="border-warning-border bg-warning-bg text-warning">
          <AlertTriangle
            className="size-4 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <AlertTitle>Lỗi cú pháp / thực thi DuckDB</AlertTitle>
          <AlertDescription className="font-mono text-xs text-ink">
            {result.proof.error}
          </AlertDescription>
        </Alert>
      )}

      {result && !result.blocked && !result.proof.error && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-verified tabular-nums">
            <CheckCircle2
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>
              Thực thi thành công • {formatDurationMs(result.proof.elapsed_ms)}
            </span>
          </div>
          <EvidenceTable
            columns={result.proof.columns}
            rows={result.proof.rows}
            totalRowsReturned={result.proof.total_rows_returned}
            elapsedMs={result.proof.elapsed_ms}
            ariaLabel="Kết quả truy vấn SQL Playground"
            missingFilterValues={result.proof.missing_filter_values}
          />
        </div>
      )}
    </div>
  );
}
