"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  Lock,
  Menu,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { DeleteWorkspaceDialog } from "@/components/sheetproof/delete-workspace-dialog";
import { UploadWorkspaceDialog } from "@/components/sheetproof/upload-workspace-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, getHealth, listWorkspaces } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import type {
  HealthResponse,
  WorkspaceDetail,
  WorkspaceSummary,
} from "@/lib/types";

interface WorkspaceShellContextValue {
  workspaces: WorkspaceSummary[];
  loadingWorkspaces: boolean;
  workspacesError: string | null;
  health: HealthResponse | null;
  healthError: string | null;
  openUpload: () => void;
  requestDelete: (workspaceId: string) => void;
  refreshAll: () => Promise<void>;
}

const WorkspaceShellContext = createContext<WorkspaceShellContextValue | null>(
  null,
);

export function useWorkspaceShell(): WorkspaceShellContextValue {
  const ctx = useContext(WorkspaceShellContext);
  if (!ctx) {
    throw new Error("useWorkspaceShell must be used inside WorkspaceShell");
  }
  return ctx;
}

function SidebarList({
  workspaces,
  loading,
  error,
  activeWorkspaceId,
  health,
  healthError,
  onSelectNavigate,
  onOpenUpload,
  onRequestDelete,
  onRefresh,
}: {
  workspaces: WorkspaceSummary[];
  loading: boolean;
  error: string | null;
  activeWorkspaceId?: string;
  health: HealthResponse | null;
  healthError: string | null;
  onSelectNavigate?: () => void;
  onOpenUpload: () => void;
  onRequestDelete: (workspaceId: string) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-hairline p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
            Sổ dữ liệu
          </span>
          <button
            type="button"
            aria-label="Làm mới danh sách sổ dữ liệu"
            onClick={onRefresh}
            className="cursor-pointer rounded p-1 text-ink-muted hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RefreshCw
              className={`size-3.5 ${loading ? "animate-spin" : ""}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={onOpenUpload}
          className="w-full cursor-pointer justify-center gap-1.5"
        >
          <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Tải sổ mới
        </Button>
      </div>

      <nav
        aria-label="Danh sách sổ dữ liệu"
        className="flex-1 overflow-y-auto p-2"
      >
        {error && (
          <div className="m-1 rounded-md border border-danger-border bg-danger-bg px-2.5 py-2 text-xs text-danger">
            {error}
          </div>
        )}

        {!loading && !error && workspaces.length === 0 && (
          <p className="px-2.5 py-6 text-center text-xs leading-relaxed text-ink-muted">
            Chưa có sổ dữ liệu nào. Nhấn &ldquo;Tải sổ mới&rdquo; để bắt đầu
            quét bẫy.
          </p>
        )}

        <ul className="space-y-1">
          {workspaces.map((ws) => {
            const isActive = ws.workspace_id === activeWorkspaceId;
            return (
              <li
                key={ws.workspace_id}
                className={`group flex items-start justify-between gap-1 rounded-md border transition-colors ${
                  isActive
                    ? "border-verified-border bg-verified-bg/70"
                    : "border-transparent hover:bg-recessed/60"
                }`}
              >
                <Link
                  href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
                  onClick={onSelectNavigate}
                  className="min-w-0 flex-1 px-2.5 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Database
                      className={`size-3.5 shrink-0 ${
                        isActive ? "text-verified" : "text-ink-muted"
                      }`}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="truncate font-mono text-xs font-semibold text-ink">
                      {ws.workspace_id}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted tabular-nums">
                    <span>{formatNumber(ws.table_count)} bảng</span>
                    {ws.high_trap_count > 0 && (
                      <span className="inline-flex items-center gap-0.5 font-medium text-danger whitespace-nowrap">
                        <ShieldAlert
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        {formatNumber(ws.high_trap_count)} cao
                      </span>
                    )}
                    {ws.trap_count > 0 && (
                      <span className="inline-flex items-center gap-0.5 font-medium text-warning whitespace-nowrap">
                        <AlertTriangle
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        {formatNumber(ws.trap_count)} cảnh báo
                      </span>
                    )}
                  </div>
                </Link>

                <button
                  type="button"
                  aria-label={`Xóa sổ ${ws.workspace_id}`}
                  onClick={() => onRequestDelete(ws.workspace_id)}
                  className="mt-1.5 mr-1.5 shrink-0 cursor-pointer rounded p-1 text-ink-muted/70 opacity-80 transition-opacity hover:bg-danger-bg hover:text-danger focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:opacity-0 lg:group-hover:opacity-100"
                >
                  <Trash2
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="space-y-1.5 border-t border-hairline bg-recessed/35 px-3.5 py-3 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-ink-muted">API /api/health</span>
          {healthError ? (
            <span className="inline-flex items-center gap-1 font-medium text-danger whitespace-nowrap">
              <AlertTriangle
                className="size-3"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Mất kết nối
            </span>
          ) : health ? (
            <span className="inline-flex items-center gap-1 font-medium text-verified whitespace-nowrap">
              <CheckCircle2
                className="size-3"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Hoạt động
            </span>
          ) : (
            <span className="text-ink-muted">Đang kiểm tra…</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-ink-muted">
          <Lock
            className="size-3 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>Read-only DuckDB 2.0</span>
        </div>
      </div>
    </div>
  );
}

export function WorkspaceShell({
  activeWorkspaceId,
  children,
}: {
  activeWorkspaceId?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(true);
  const [workspacesError, setWorkspacesError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");

  const refreshAll = useCallback(async () => {
    setLoadingWorkspaces(true);
    setWorkspacesError(null);
    setHealthError(null);

    const [wsRes, healthRes] = await Promise.allSettled([
      listWorkspaces(),
      getHealth(),
    ]);

    if (wsRes.status === "fulfilled") {
      setWorkspaces(wsRes.value);
    } else {
      const err = wsRes.reason;
      setWorkspacesError(
        err instanceof ApiError
          ? err.detail
          : "Không thể tải danh sách sổ dữ liệu.",
      );
    }

    if (healthRes.status === "fulfilled") {
      setHealth(healthRes.value);
    } else {
      const err = healthRes.reason;
      setHealth(null);
      setHealthError(
        err instanceof ApiError ? err.detail : "Mất kết nối API /api/health.",
      );
    }

    setLoadingWorkspaces(false);
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleCreated = useCallback(
    async (ws: WorkspaceDetail) => {
      setLiveMessage(`Đã tạo sổ dữ liệu ${ws.workspace_id}.`);
      await refreshAll();
      router.push(`/workspaces/${encodeURIComponent(ws.workspace_id)}`);
    },
    [refreshAll, router],
  );

  const handleDeleted = useCallback(
    async (workspaceId: string) => {
      setLiveMessage(`Đã xóa sổ dữ liệu ${workspaceId}.`);
      await refreshAll();
      if (activeWorkspaceId === workspaceId) {
        router.push("/");
      }
    },
    [activeWorkspaceId, refreshAll, router],
  );

  const contextValue: WorkspaceShellContextValue = {
    workspaces,
    loadingWorkspaces,
    workspacesError,
    health,
    healthError,
    openUpload: () => setUploadOpen(true),
    requestDelete: (id) => setDeleteTarget(id),
    refreshAll,
  };

  return (
    <WorkspaceShellContext.Provider value={contextValue}>
      <div className="flex min-h-screen flex-col bg-canvas text-ink">
        <output aria-live="polite" className="sr-only">
          {liveMessage}
        </output>

        {/* Top header */}
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-hairline bg-surface px-4 lg:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Mở danh sách sổ dữ liệu"
              onClick={() => setMobileMenuOpen(true)}
              className="cursor-pointer lg:hidden"
            >
              <Menu className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </Button>

            <Link
              href="/"
              className="flex min-w-0 items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <FileSpreadsheet
                className="size-5 shrink-0 text-verified"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="text-base font-semibold tracking-tight text-ink whitespace-nowrap">
                SheetProof
              </span>
              <span className="hidden text-xs text-ink-muted md:inline whitespace-nowrap">
                Sổ kiểm toán &amp; bằng chứng SQL
              </span>
            </Link>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {health && (
              <Badge
                variant="outline"
                className={
                  health.llm_configured
                    ? "hidden gap-1.5 border-verified-border bg-verified-bg text-verified sm:inline-flex whitespace-nowrap"
                    : "hidden gap-1.5 border-warning-border bg-warning-bg text-warning sm:inline-flex whitespace-nowrap"
                }
              >
                {health.llm_configured ? (
                  <CheckCircle2
                    className="size-3 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className="size-3 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
                <span className="max-w-[190px] truncate font-mono text-[11px]">
                  {health.llm_configured
                    ? (health.model_name ?? "LLM sẵn sàng")
                    : "Chưa cấu hình LLM"}
                </span>
              </Badge>
            )}

            <Button
              type="button"
              size="sm"
              onClick={() => setUploadOpen(true)}
              className="cursor-pointer whitespace-nowrap"
            >
              <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Tải sổ mới</span>
              <span className="sm:hidden">Tải sổ</span>
            </Button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          {/* Desktop sidebar */}
          <aside className="hidden w-64 shrink-0 border-r border-hairline bg-surface lg:block">
            <div className="sticky top-14 h-[calc(100vh-3.5rem)]">
              <SidebarList
                workspaces={workspaces}
                loading={loadingWorkspaces}
                error={workspacesError}
                activeWorkspaceId={activeWorkspaceId}
                health={health}
                healthError={healthError}
                onOpenUpload={() => setUploadOpen(true)}
                onRequestDelete={(id) => setDeleteTarget(id)}
                onRefresh={() => void refreshAll()}
              />
            </div>
          </aside>

          {/* Main column */}
          <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-6xl">{children}</div>
          </main>
        </div>

        {/* Mobile sidebar drawer */}
        <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <DialogContent
            showCloseButton={true}
            className="top-0 left-0 h-full w-72 max-w-[85vw] translate-x-0 translate-y-0 gap-0 rounded-none border-r border-hairline bg-surface p-0 sm:max-w-xs"
          >
            <DialogHeader className="border-b border-hairline px-4 py-3.5">
              <DialogTitle className="flex items-center gap-2 text-sm font-semibold text-ink">
                <FileSpreadsheet
                  className="size-4 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                SheetProof
              </DialogTitle>
            </DialogHeader>
            <div className="h-[calc(100%-3.25rem)]">
              <SidebarList
                workspaces={workspaces}
                loading={loadingWorkspaces}
                error={workspacesError}
                activeWorkspaceId={activeWorkspaceId}
                health={health}
                healthError={healthError}
                onSelectNavigate={() => setMobileMenuOpen(false)}
                onOpenUpload={() => {
                  setMobileMenuOpen(false);
                  setUploadOpen(true);
                }}
                onRequestDelete={(id) => {
                  setMobileMenuOpen(false);
                  setDeleteTarget(id);
                }}
                onRefresh={() => void refreshAll()}
              />
            </div>
          </DialogContent>
        </Dialog>

        <UploadWorkspaceDialog
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          llmConfigured={Boolean(health?.llm_configured)}
          onCreated={(ws) => void handleCreated(ws)}
        />

        <DeleteWorkspaceDialog
          workspaceId={deleteTarget}
          open={deleteTarget !== null}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          onDeleted={(id) => void handleDeleted(id)}
        />
      </div>
    </WorkspaceShellContext.Provider>
  );
}
