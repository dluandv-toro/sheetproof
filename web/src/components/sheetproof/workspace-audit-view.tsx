"use client";

import {
  AlertTriangle,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { RulebookViewer } from "@/components/sheetproof/rulebook-viewer";
import { SchemaTablesPanel } from "@/components/sheetproof/schema-tables-panel";
import { TrapAuditPanel } from "@/components/sheetproof/trap-audit-panel";
import { useWorkspaceShell } from "@/components/sheetproof/workspace-shell";
import { WorkspaceTopbar } from "@/components/sheetproof/workspace-topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, buildWorkspaceSemantic, getWorkspace } from "@/lib/api";
import { formatDurationMs, formatNumber } from "@/lib/format";
import type { WorkspaceDetail } from "@/lib/types";

export function WorkspaceAuditView({ workspaceId }: { workspaceId: string }) {
  const { requestDelete, health, refreshAll } = useWorkspaceShell();
  const [ws, setWs] = useState<WorkspaceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [semanticOpen, setSemanticOpen] = useState(false);
  const [optViews, setOptViews] = useState(true);
  const [optDebts, setOptDebts] = useState(false);
  const [buildingSemantic, setBuildingSemantic] = useState(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);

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

  async function handleBuildSemantic() {
    if (!optViews && !optDebts) {
      setSemanticError("Chọn ít nhất một mục (Views hoặc Công nợ).");
      return;
    }
    setBuildingSemantic(true);
    setSemanticError(null);
    try {
      const updated = await buildWorkspaceSemantic(workspaceId, {
        build_views: optViews,
        build_debts: optDebts,
      });
      setWs(updated);
      setSemanticOpen(false);
      await refreshAll();
    } catch (err) {
      setSemanticError(
        err instanceof ApiError
          ? err.detail
          : "Không thể tối ưu tầng ngữ nghĩa cho sổ dữ liệu.",
      );
    } finally {
      setBuildingSemantic(false);
    }
  }

  const overflowMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Tác vụ khác cho sổ dữ liệu"
            className="cursor-pointer text-ink-muted hover:bg-recessed hover:text-ink"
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
          onClick={() => {
            setSemanticError(null);
            setSemanticOpen(true);
          }}
        >
          <Sparkles aria-hidden="true" />
          Tối ưu truy vấn
        </DropdownMenuItem>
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
          onClick={() => requestDelete(workspaceId)}
          className="text-danger data-highlighted:bg-danger-bg data-highlighted:text-danger"
        >
          <Trash2 aria-hidden="true" />
          Xóa sổ
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <WorkspaceTopbar
        workspaceId={workspaceId}
        activeView="data"
        subtitle={stats ? `${formatNumber(stats.totalRows)} dòng` : null}
        semantic={ws?.semantic_layer}
        rightSlot={overflowMenu}
      />

      <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        {loading && !ws ? (
          <div className="flex items-center gap-2 py-12 text-sm text-ink-muted">
            <Loader2
              className="size-4 animate-spin"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Đang mở sổ dữ liệu read-only ({workspaceId})…
          </div>
        ) : error || !ws || !stats ? (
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
        ) : (
          <>
            {/* Compact ledger summary strip */}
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
              <span className="font-mono">
                {formatDurationMs(ws.opened_ms)}
              </span>
            </p>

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
          </>
        )}
      </div>

      <Dialog
        open={semanticOpen}
        onOpenChange={(next) => {
          if (!buildingSemantic) setSemanticOpen(next);
        }}
      >
        <DialogContent className="gap-0 overflow-hidden border-hairline bg-surface p-0 sm:max-w-md">
          <DialogHeader className="border-b border-subtle-border px-5 py-4">
            <DialogTitle className="text-base font-semibold text-ink">
              Tối ưu truy vấn (Views / Công nợ)
            </DialogTitle>
            <DialogDescription className="text-xs text-ink-muted">
              Dùng LLM để phân tích schema và dựng view chuẩn hóa hoặc macro
              công nợ (~15–60 giây). Không sửa dữ liệu gốc hay rulebook.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 px-5 py-4 text-xs">
            {!health?.llm_configured && (
              <p className="rounded-md border border-warning-border bg-warning-bg px-3 py-2 text-warning">
                Chưa cấu hình LLM trong <code>.env</code> — cần cấu hình trước
                khi chạy tối ưu hóa.
              </p>
            )}

            {semanticError && (
              <p className="rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-danger">
                {semanticError}
              </p>
            )}

            <div className="flex items-center justify-between gap-4">
              <label
                htmlFor="opt-views"
                className="cursor-pointer space-y-0.5 text-ink"
              >
                <span className="block font-medium">
                  Dựng bảng chuẩn hóa (v_sales / v_orders)
                </span>
                <span className="block text-[11px] text-ink-muted">
                  Tăng độ chính xác cho câu doanh thu, đơn huỷ/trả và đơn vị.
                </span>
              </label>
              <Switch
                id="opt-views"
                checked={optViews}
                onCheckedChange={setOptViews}
                disabled={buildingSemantic}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <label
                htmlFor="opt-debts"
                className="cursor-pointer space-y-0.5 text-ink"
              >
                <span className="block font-medium">
                  Dựng macro công nợ (debt_at / debt_new)
                </span>
                <span className="block text-[11px] text-ink-muted">
                  Hỗ trợ các câu hỏi số khách nợ, nợ thêm và trả nợ theo kỳ.
                </span>
              </label>
              <Switch
                id="opt-debts"
                checked={optDebts}
                onCheckedChange={setOptDebts}
                disabled={buildingSemantic}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-subtle-border bg-surface-subtle px-5 py-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={buildingSemantic}
              onClick={() => setSemanticOpen(false)}
              className="h-8 cursor-pointer text-xs text-ink-muted hover:bg-recessed hover:text-ink"
            >
              Hủy
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={buildingSemantic || (!optViews && !optDebts)}
              onClick={() => void handleBuildSemantic()}
              className="h-8 cursor-pointer gap-1.5 bg-verified px-3.5 text-xs text-verified-fg hover:bg-verified/90"
            >
              {buildingSemantic ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  Đang dựng…
                </>
              ) : (
                <>
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  Chạy tối ưu
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
