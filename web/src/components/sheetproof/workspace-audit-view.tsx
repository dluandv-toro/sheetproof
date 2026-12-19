"use client";

import {
  AlertTriangle,
  Database,
  Loader2,
  MessageSquareText,
  MoreHorizontal,
  RefreshCw,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
      <div className="flex items-center gap-2 py-12 text-sm text-ink-muted">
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
    <div className="space-y-5">
      {/* Flat ledger header with single primary action + overflow menu */}
      <header className="flex flex-wrap items-end justify-between gap-4 pb-1">
        <div className="min-w-0 space-y-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <Database
              className="size-4 shrink-0 text-verified"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h1 className="truncate font-mono text-xl font-semibold tracking-tight text-ink">
              {ws.workspace_id}
            </h1>
            <SemanticLayerBadge semantic={ws.semantic_layer} />
          </div>

          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted tabular-nums">
            <span>{formatNumber(stats.tableCount)} bảng chính</span>
            <span className="text-ink-muted/45">·</span>
            <span>{formatNumber(stats.totalRows)} dòng</span>
            {stats.excludedCount > 0 && (
              <>
                <span className="text-ink-muted/45">·</span>
                <span>
                  {formatNumber(stats.excludedCount)} dòng đã tách (
                  <code className="font-mono text-[11px] text-ink">
                    __excluded
                  </code>
                  )
                </span>
              </>
            )}
            <span className="text-ink-muted/45">·</span>
            <span>
              {formatNumber(ws.traps.length)} cảnh báo
              {stats.highCount > 0
                ? ` (${formatNumber(stats.highCount)} cao)`
                : ""}
            </span>
            <span className="text-ink-muted/45">·</span>
            <span className="font-mono">{formatDurationMs(ws.opened_ms)}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href={`/workspaces/${encodeURIComponent(ws.workspace_id)}/ask`}
            className={buttonVariants({
              size: "sm",
              className:
                "whitespace-nowrap bg-verified text-white hover:bg-[#0d665f]",
            })}
          >
            <MessageSquareText
              className="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Hỏi đáp &amp; Bằng chứng
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="Tác vụ khác cho sổ dữ liệu"
                  className="cursor-pointer border-hairline bg-surface text-ink-muted hover:bg-recessed hover:text-ink"
                />
              }
            >
              <MoreHorizontal
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => void loadWorkspace()}
                disabled={loading}
              >
                <RefreshCw
                  className={loading ? "animate-spin" : ""}
                  aria-hidden="true"
                />
                Làm mới
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => requestDelete(ws.workspace_id)}
                className="text-danger data-highlighted:bg-danger-bg data-highlighted:text-danger"
              >
                <Trash2 aria-hidden="true" />
                Xóa sổ
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Clean underline tabs (no vertical scrollbar) */}
      <Tabs defaultValue="traps" className="space-y-4">
        <TabsList
          variant="line"
          className="h-auto w-full max-w-full justify-start gap-5 rounded-none border-b border-hairline bg-transparent p-0"
        >
          <TabsTrigger
            value="traps"
            className="flex-none cursor-pointer rounded-none px-0 pt-1 pb-2.5 text-sm font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:bottom-0"
          >
            <span>Kiểm tra dữ liệu</span>
            <span className="ml-1 font-mono text-xs text-ink-muted tabular-nums">
              {formatNumber(ws.traps.length)}
            </span>
          </TabsTrigger>

          <TabsTrigger
            value="rulebook"
            className="flex-none cursor-pointer rounded-none px-0 pt-1 pb-2.5 text-sm font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:bottom-0"
          >
            Rulebook nguyên văn
          </TabsTrigger>

          <TabsTrigger
            value="schema"
            className="flex-none cursor-pointer rounded-none px-0 pt-1 pb-2.5 text-sm font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:bottom-0"
          >
            <span>Cấu trúc bảng</span>
            <span className="ml-1 font-mono text-xs text-ink-muted tabular-nums">
              {formatNumber(stats.tableCount)}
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
