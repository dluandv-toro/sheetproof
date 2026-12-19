"use client";

import {
  Database,
  FileSpreadsheet,
  Home,
  Lock,
  Menu,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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
  isHome,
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
  isHome: boolean;
  health: HealthResponse | null;
  healthError: string | null;
  onSelectNavigate?: () => void;
  onOpenUpload: () => void;
  onRequestDelete: (workspaceId: string) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="flex h-full flex-col bg-surface">
      {/* Brand header on desktop */}
      <div className="hidden h-12 shrink-0 items-center justify-between px-4 lg:flex">
        <Link
          href="/"
          className="flex items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <FileSpreadsheet
            className="size-4 shrink-0 text-verified"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="text-sm font-semibold tracking-tight text-ink">
            SheetProof
          </span>
        </Link>
      </div>

      {/* Primary sidebar actions */}
      <div className="space-y-2.5 px-3 pt-3 pb-3 lg:pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenUpload}
          className="h-8 w-full cursor-pointer justify-center gap-1.5 rounded-md border-hairline bg-surface font-medium text-ink shadow-none hover:bg-recessed/60"
        >
          <Plus className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          Tải sổ mới
        </Button>

        <Link
          href="/"
          onClick={onSelectNavigate}
          className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            isHome
              ? "bg-recessed font-medium text-ink"
              : "text-ink-muted hover:bg-recessed/60 hover:text-ink"
          }`}
        >
          <Home
            className="size-4 shrink-0"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          Trang chủ
        </Link>
      </div>

      {/* Flat workspace list */}
      <nav
        aria-label="Danh sách sổ dữ liệu"
        className="flex-1 overflow-y-auto px-3 pt-3"
      >
        <div className="mb-1.5 flex items-center justify-between px-2">
          <span className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
            Sổ dữ liệu
          </span>
          <button
            type="button"
            aria-label="Làm mới danh sách sổ dữ liệu"
            onClick={onRefresh}
            className="cursor-pointer rounded p-0.5 text-ink-muted hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <RefreshCw
              className={`size-3 ${loading ? "animate-spin" : ""}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
        </div>

        {error && (
          <p className="mx-1 rounded-md border border-danger-border bg-danger-bg px-2.5 py-2 text-xs text-danger">
            {error}
          </p>
        )}

        {!loading && !error && workspaces.length === 0 && (
          <p className="px-2 py-4 text-xs leading-relaxed text-ink-muted">
            Chưa có sổ nào.
          </p>
        )}

        <ul className="space-y-0.5">
          {workspaces.map((ws) => {
            const isActive = ws.workspace_id === activeWorkspaceId;
            const hasHigh = ws.high_trap_count > 0;
            const hasWarn = ws.trap_count > 0;
            return (
              <li
                key={ws.workspace_id}
                className={`group flex items-center justify-between gap-1 rounded-md transition-colors ${
                  isActive ? "bg-recessed text-ink" : "hover:bg-recessed/55"
                }`}
              >
                <Link
                  href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
                  onClick={onSelectNavigate}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Database
                      className={`size-3.5 shrink-0 ${
                        isActive ? "text-verified" : "text-ink-muted"
                      }`}
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span
                      className={`truncate font-mono text-xs ${
                        isActive
                          ? "font-semibold text-ink"
                          : "font-medium text-ink"
                      }`}
                    >
                      {ws.workspace_id}
                    </span>
                  </span>

                  {(hasHigh || hasWarn) && (
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums ${
                        hasHigh ? "text-danger" : "text-ink-muted"
                      }`}
                      title={`${ws.trap_count} cảnh báo`}
                    >
                      <span
                        className={`size-1.5 rounded-full ${
                          hasHigh ? "bg-danger" : "bg-warning"
                        }`}
                        aria-hidden="true"
                      />
                      {formatNumber(ws.trap_count)}
                    </span>
                  )}
                </Link>

                <button
                  type="button"
                  aria-label={`Xóa sổ ${ws.workspace_id}`}
                  onClick={() => onRequestDelete(ws.workspace_id)}
                  className="mr-1 shrink-0 cursor-pointer rounded p-1 text-ink-muted/70 opacity-75 transition-opacity hover:bg-danger-bg hover:text-danger focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:opacity-0 lg:group-hover:opacity-100"
                >
                  <Trash2
                    className="size-3.5"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Ultra-light footer */}
      <div className="space-y-1 border-t border-subtle-border px-4 py-3 text-[11px] text-ink-muted">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`size-1.5 shrink-0 rounded-full ${
              healthError
                ? "bg-danger"
                : health?.llm_configured
                  ? "bg-verified"
                  : health
                    ? "bg-warning"
                    : "bg-ink-muted/40"
            }`}
            aria-hidden="true"
          />
          <span className="truncate">
            {healthError
              ? "Mất kết nối API"
              : health?.llm_configured
                ? (health.model_name?.replace(/^models\//, "") ??
                  "LLM sẵn sàng")
                : health
                  ? "Chưa cấu hình LLM"
                  : "Đang kiểm tra…"}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-ink-muted/85">
          <Lock
            className="size-3 shrink-0"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <span>DuckDB 2.0 chỉ đọc</span>
        </div>
      </div>
    </div>
  );
}

export function WorkspaceShell({
  activeWorkspaceId,
  fullBleed = false,
  children,
}: {
  activeWorkspaceId?: string;
  fullBleed?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isHome = pathname === "/";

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
      <div className="flex min-h-screen bg-canvas text-ink">
        <output aria-live="polite" className="sr-only">
          {liveMessage}
        </output>

        {/* Desktop sidebar */}
        <aside className="hidden w-60 shrink-0 border-r border-hairline bg-surface lg:block">
          <div className="sticky top-0 h-screen">
            <SidebarList
              workspaces={workspaces}
              loading={loadingWorkspaces}
              error={workspacesError}
              activeWorkspaceId={activeWorkspaceId}
              isHome={isHome}
              health={health}
              healthError={healthError}
              onOpenUpload={() => setUploadOpen(true)}
              onRequestDelete={(id) => setDeleteTarget(id)}
              onRefresh={() => void refreshAll()}
            />
          </div>
        </aside>

        {/* Right side: compact mobile header + main column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-hairline bg-surface px-4 lg:hidden">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Mở danh sách sổ dữ liệu"
                onClick={() => setMobileMenuOpen(true)}
                className="cursor-pointer"
              >
                <Menu
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Button>
              <Link href="/" className="flex items-center gap-1.5">
                <FileSpreadsheet
                  className="size-4 shrink-0 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold tracking-tight text-ink">
                  SheetProof
                </span>
              </Link>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setUploadOpen(true)}
              className="h-7 cursor-pointer whitespace-nowrap bg-surface px-2.5 text-xs"
            >
              <Plus
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Tải sổ
            </Button>
          </header>

          <main
            className={
              fullBleed
                ? "min-w-0 flex-1"
                : "min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8"
            }
          >
            {fullBleed ? (
              children
            ) : (
              <div className="mx-auto max-w-6xl">{children}</div>
            )}
          </main>
        </div>

        {/* Mobile sidebar drawer */}
        <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <DialogContent
            showCloseButton={true}
            className="top-0 left-0 h-full w-72 max-w-[85vw] translate-x-0 translate-y-0 gap-0 rounded-none border-r border-hairline bg-surface p-0 sm:max-w-xs"
          >
            <DialogHeader className="border-b border-subtle-border px-4 py-3">
              <DialogTitle className="flex items-center gap-2 text-sm font-semibold text-ink">
                <FileSpreadsheet
                  className="size-4 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                SheetProof
              </DialogTitle>
            </DialogHeader>
            <div className="h-[calc(100%-3rem)]">
              <SidebarList
                workspaces={workspaces}
                loading={loadingWorkspaces}
                error={workspacesError}
                activeWorkspaceId={activeWorkspaceId}
                isHome={isHome}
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
