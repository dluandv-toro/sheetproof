"use client";

import {
  AlertTriangle,
  Database,
  FileText,
  Loader2,
  MessageSquareText,
  RefreshCw,
  ShieldAlert,
  TableProperties,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { RulebookViewer } from "@/components/sheetproof/rulebook-viewer";
import { SchemaTablesPanel } from "@/components/sheetproof/schema-tables-panel";
import { SemanticLayerBadge } from "@/components/sheetproof/status-badge";
import { TrapAuditPanel } from "@/components/sheetproof/trap-audit-panel";
import { useWorkspaceShell } from "@/components/sheetproof/workspace-shell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, getWorkspace } from "@/lib/api";
import { formatDurationMs, formatNumber } from "@/lib/format";
import type { WorkspaceDetail } from "@/lib/types";

export function WorkspaceAuditView({ workspaceId }: { workspaceId: string }) {
  const { requestDelete } = useWorkspaceShell();
  const [ws, setWs] = useState<WorkspaceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getWorkspace(workspaceId);
      setWs(data);
    } catch (err) {
      setWs(null);
      setError(
        err instanceof ApiError
          ? err.detail
          : `Không thể tải thông tin sổ ${workspaceId}.`,
      );
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const stats = useMemo(() => {
    if (!ws) return null;
    const totalRows = (ws.meta.tables ?? []).reduce(
      (sum, t) => sum + (t.rows ?? 0),
      0,
    );
    const highCount = ws.traps.filter((t) => t.severity === "high").length;
    const warningCount = ws.traps.filter(
      (t) => t.severity === "warning",
    ).length;
    const excludedCount = Object.values(ws.meta.excluded_tables ?? {}).reduce(
      (sum, item) => sum + (item.rows ?? 0),
      0,
    );
    return {
      tableCount: (ws.meta.tables ?? []).length,
      totalRows,
      highCount,
      warningCount,
      excludedCount,
    };
  }, [ws]);

  if (loading && !ws) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface px-5 py-10 text-sm text-ink-muted">
        <Loader2
          className="size-4 animate-spin"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        Đang mở sổ dữ liệu read-only ({workspaceId})…
      </div>
    );
  }

  if (error || !ws || !stats) {
    return (
      <Alert className="border-danger-border bg-danger-bg text-danger">
        <AlertTriangle
          className="size-4 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <AlertTitle>
          Không mở được sổ dữ liệu{" "}
          <code className="font-mono text-sm">{workspaceId}</code>
        </AlertTitle>
        <AlertDescription className="mt-2 space-y-3 text-danger/90">
          <p>{error ?? "Không có dữ liệu trả về."}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadWorkspace()}
            className="cursor-pointer border-danger-border bg-surface text-ink"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Thử lại
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      {/* Workspace header summary */}
      <section className="rounded-lg border border-hairline bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <Database
                className="size-5 shrink-0 text-verified"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <h1 className="truncate font-mono text-xl font-semibold tracking-tight text-ink">
                {ws.workspace_id}
              </h1>
              <SemanticLayerBadge semantic={ws.semantic_layer} />
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums">
              <span>{formatNumber(stats.tableCount)} bảng chính</span>
              <span>•</span>
              <span>{formatNumber(stats.totalRows)} dòng dữ liệu</span>
              {stats.excludedCount > 0 && (
                <>
                  <span>•</span>
                  <span>
                    {formatNumber(stats.excludedCount)} dòng đã tách (
                    <code className="rounded bg-recessed px-1 py-0.5 font-mono text-[11px] text-ink">
                      __excluded
                    </code>
                    )
                  </span>
                </>
              )}
              <span>•</span>
              <span>Mở read-only {formatDurationMs(ws.opened_ms)}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <span className="inline-flex items-center gap-1 font-medium text-danger">
                <ShieldAlert
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                {formatNumber(stats.highCount)} cần xử lý
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-warning">
                <AlertTriangle
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                {formatNumber(stats.warningCount)} cần lưu ý
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadWorkspace()}
              disabled={loading}
              className="cursor-pointer bg-surface whitespace-nowrap"
            >
              <RefreshCw
                className={`size-3.5 ${loading ? "animate-spin" : ""}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Làm mới
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => requestDelete(ws.workspace_id)}
              className="cursor-pointer bg-surface text-danger hover:bg-danger-bg hover:text-danger whitespace-nowrap"
            >
              <Trash2
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Xóa sổ
            </Button>

            <Link
              href={`/workspaces/${encodeURIComponent(ws.workspace_id)}/ask`}
              className={buttonVariants({
                size: "sm",
                className: "whitespace-nowrap",
              })}
            >
              <MessageSquareText
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Hỏi đáp &amp; Bằng chứng
            </Link>
          </div>
        </div>
      </section>

      {/* Main audit tabs */}
      <Tabs defaultValue="traps" className="space-y-4">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-lg border border-hairline bg-recessed/70 p-1 sm:w-fit">
          <TabsTrigger
            value="traps"
            className="cursor-pointer gap-1.5 px-3 py-1.5 text-xs sm:text-sm data-active:bg-surface data-active:text-ink"
          >
            <AlertTriangle
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Kiểm tra dữ liệu</span>
            <span className="font-mono text-xs text-ink-muted tabular-nums">
              ({formatNumber(ws.traps.length)})
            </span>
          </TabsTrigger>

          <TabsTrigger
            value="rulebook"
            className="cursor-pointer gap-1.5 px-3 py-1.5 text-xs sm:text-sm data-active:bg-surface data-active:text-ink"
          >
            <FileText
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Rulebook nguyên văn</span>
          </TabsTrigger>

          <TabsTrigger
            value="schema"
            className="cursor-pointer gap-1.5 px-3 py-1.5 text-xs sm:text-sm data-active:bg-surface data-active:text-ink"
          >
            <TableProperties
              className="size-3.5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Cấu trúc bảng</span>
            <span className="font-mono text-xs text-ink-muted tabular-nums">
              ({formatNumber(stats.tableCount)})
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="traps">
          <TrapAuditPanel traps={ws.traps} />
        </TabsContent>

        <TabsContent value="rulebook">
          <RulebookViewer
            rulebook={ws.rulebook}
            rulebookSha256={ws.meta.rulebook_sha256}
          />
        </TabsContent>

        <TabsContent value="schema">
          <SchemaTablesPanel meta={ws.meta} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
