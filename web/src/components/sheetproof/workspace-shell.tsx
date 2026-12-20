"use client";

import {
  Database,
  FileSpreadsheet,
  Home,
  Lock,
  Menu,
  Monitor,
  Moon,
  PanelLeft,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sun,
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError, getHealth, listWorkspaces } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { type ThemePreference, useThemePreference } from "@/lib/theme";
import type {
  HealthResponse,
  WorkspaceDetail,
  WorkspaceSummary,
} from "@/lib/types";

const SIDEBAR_STORAGE_KEY = "sheetproof:sidebar-collapsed";

interface WorkspaceShellContextValue {
  workspaces: WorkspaceSummary[];
  loadingWorkspaces: boolean;
  workspacesError: string | null;
  health: HealthResponse | null;
  healthError: string | null;
  modelDisplayName: string | null;
  sidebarCollapsed: boolean;
  sidebarHidden: boolean;
  setSidebarHidden: (hidden: boolean) => void;
  toggleSidebar: () => void;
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
  modelDisplayName,
  collapsed = false,
  onToggleCollapse,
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
  modelDisplayName: string | null;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onSelectNavigate?: () => void;
  onOpenUpload: () => void;
  onRequestDelete: (workspaceId: string) => void;
  onRefresh: () => void;
}) {
  const { preference, setPreference } = useThemePreference();

  const themeOptions: Array<{
    value: ThemePreference;
    label: string;
    Icon: typeof Sun;
  }> = [
    { value: "light", label: "Sáng", Icon: Sun },
    { value: "dark", label: "Tối", Icon: Moon },
    { value: "system", label: "Hệ thống", Icon: Monitor },
  ];

  const statusDotClass = healthError
    ? "bg-danger"
    : health?.llm_configured
      ? "bg-verified"
      : health
        ? "bg-warning"
        : "bg-ink-muted/40";

  const statusText = healthError
    ? "Mất kết nối API"
    : health?.llm_configured
      ? "Sẵn sàng"
      : health
        ? "Chưa cấu hình LLM"
        : "Đang kiểm tra…";

  return (
    <div className="flex h-full flex-col bg-surface">
      {/* Brand header on desktop */}
      <div
        className={`hidden h-12 shrink-0 items-center lg:flex ${
          collapsed ? "justify-center px-2" : "justify-between px-3.5"
        }`}
      >
        {!collapsed && (
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FileSpreadsheet
              className="size-4 shrink-0 text-verified"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span className="truncate text-sm font-semibold tracking-tight text-ink">
              SheetProof
            </span>
          </Link>
        )}

        {onToggleCollapse && (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={
                    collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"
                  }
                  onClick={onToggleCollapse}
                  className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <PanelLeft
                className="size-4"
                strokeWidth={1.65}
                aria-hidden="true"
              />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10}>
              {collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* Primary sidebar actions: Trang chủ above + Tải sổ mới */}
      <div
        className={`space-y-1.5 pb-3 pt-3 lg:pt-1 ${
          collapsed ? "px-2" : "px-3"
        }`}
      >
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Link
                  href="/"
                  onClick={onSelectNavigate}
                  aria-label="Trang chủ"
                  className={`flex size-9 w-full items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isHome
                      ? "bg-recessed text-ink"
                      : "text-ink-muted hover:bg-recessed/60 hover:text-ink"
                  }`}
                />
              }
            >
              <Home className="size-4" strokeWidth={1.65} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10}>
              Trang chủ
            </TooltipContent>
          </Tooltip>
        ) : (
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
        )}

        {collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="Tải sổ mới"
                  onClick={onOpenUpload}
                  className="flex size-9 w-full cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <Plus className="size-4" strokeWidth={1.65} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10}>
              Tải sổ mới
            </TooltipContent>
          </Tooltip>
        ) : (
          <button
            type="button"
            onClick={onOpenUpload}
            className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-ink-muted transition-colors hover:bg-recessed/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus
              className="size-4 shrink-0"
              strokeWidth={1.65}
              aria-hidden="true"
            />
            Tải sổ mới
          </button>
        )}
      </div>

      {/* Flat workspace list */}
      <nav
        aria-label="Danh sách sổ dữ liệu"
        className={`flex-1 overflow-y-auto pt-2 ${collapsed ? "px-2" : "px-3"}`}
      >
        {!collapsed && (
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
        )}

        {!collapsed && error && (
          <p className="mx-1 rounded-md border border-danger-border bg-danger-bg px-2.5 py-2 text-xs text-danger">
            {error}
          </p>
        )}

        {!collapsed && !loading && !error && workspaces.length === 0 && (
          <p className="px-2 py-4 text-xs leading-relaxed text-ink-muted">
            Chưa có sổ nào.
          </p>
        )}

        <ul className="space-y-0.5">
          {workspaces.map((ws) => {
            const isActive = ws.workspace_id === activeWorkspaceId;
            const hasHigh = ws.high_trap_count > 0;
            const hasWarn = ws.trap_count > 0;

            if (collapsed) {
              return (
                <li key={ws.workspace_id}>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Link
                          href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
                          onClick={onSelectNavigate}
                          aria-label={ws.workspace_id}
                          className={`relative flex size-9 w-full items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            isActive
                              ? "bg-recessed text-verified"
                              : "text-ink-muted hover:bg-recessed/60 hover:text-ink"
                          }`}
                        />
                      }
                    >
                      <Database
                        className="size-4"
                        strokeWidth={1.65}
                        aria-hidden="true"
                      />
                      {(hasHigh || hasWarn) && (
                        <span
                          className={`absolute top-1.5 right-1.5 size-1.5 rounded-full ${
                            hasHigh ? "bg-danger" : "bg-warning"
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </TooltipTrigger>
                    <TooltipContent side="right" sideOffset={10}>
                      <span className="font-mono">{ws.workspace_id}</span>
                      {ws.trap_count > 0 && (
                        <span className="ml-1 opacity-80">
                          · {formatNumber(ws.trap_count)} cảnh báo
                        </span>
                      )}
                    </TooltipContent>
                  </Tooltip>
                </li>
              );
            }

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
                      className={`truncate font-mono text-xs text-ink ${
                        isActive ? "font-semibold" : "font-medium"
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

      {/* Ultra-compact status popover trigger at bottom */}
      <div
        className={`flex shrink-0 border-t border-subtle-border py-2.5 ${
          collapsed ? "justify-center px-2" : "px-3"
        }`}
      >
        <Popover>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label="Xem trạng thái hệ thống và DuckDB"
                className={`relative inline-flex cursor-pointer items-center gap-2 rounded-md text-xs text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  collapsed ? "size-8 justify-center" : "px-2 py-1.5"
                }`}
              />
            }
          >
            <span className="relative inline-flex items-center justify-center">
              <ShieldCheck
                className="size-4"
                strokeWidth={1.65}
                aria-hidden="true"
              />
              <span
                className={`absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-surface ${statusDotClass}`}
                aria-hidden="true"
              />
            </span>
            {!collapsed && <span className="text-xs">Hệ thống</span>}
          </PopoverTrigger>
          <PopoverContent side="right" align="end" sideOffset={8}>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <span
                    className={`size-2 rounded-full ${statusDotClass}`}
                    aria-hidden="true"
                  />
                  API {statusText}
                </span>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RefreshCw
                    className={`size-3 ${loading ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  Kiểm tra lại
                </button>
              </div>

              <div className="space-y-1.5 border-t border-subtle-border pt-2 text-[11px] text-ink-muted">
                <div className="flex items-center justify-between gap-2">
                  <span>Mô hình LLM</span>
                  <span className="truncate font-mono text-ink">
                    {modelDisplayName ?? "Chưa cấu hình"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="size-3" aria-hidden="true" />
                    DuckDB 2.0
                  </span>
                  <span className="text-verified">Chỉ đọc (Guard 2)</span>
                </div>
              </div>

              <div className="space-y-1.5 border-t border-subtle-border pt-2">
                <span className="block text-[11px] text-ink-muted">
                  Giao diện
                </span>
                <div className="grid grid-cols-3 gap-0.5 rounded-md border border-subtle-border bg-recessed/70 p-0.5">
                  {themeOptions.map(({ value, label, Icon }) => {
                    const active = preference === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setPreference(value)}
                        className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded px-1.5 py-1 text-[11px] whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          active
                            ? "bg-surface font-medium text-ink shadow-[var(--shadow-pill)]"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        <Icon
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

export function WorkspaceShell({
  activeWorkspaceId,
  fullBleed = false,
  viewportLocked = false,
  children,
}: {
  activeWorkspaceId?: string;
  fullBleed?: boolean;
  viewportLocked?: boolean;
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [sidebarReady, setSidebarReady] = useState(false);

  // Restore sidebar visibility whenever route changes (avoid getting stuck hidden).
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset intentionally keys off pathname changes.
  useEffect(() => {
    setSidebarHidden(false);
  }, [pathname]);

  // Hydration-safe read of sidebar collapse state after mount.
  useEffect(() => {
    try {
      setSidebarCollapsed(localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1");
    } catch {
      // Ignore storage access errors in private contexts.
    }
    const raf = requestAnimationFrame(() => setSidebarReady(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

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

  const modelDisplayName = health?.model_name
    ? health.model_name.replace(/^models\//, "")
    : null;

  const contextValue: WorkspaceShellContextValue = {
    workspaces,
    loadingWorkspaces,
    workspacesError,
    health,
    healthError,
    modelDisplayName,
    sidebarCollapsed,
    sidebarHidden,
    setSidebarHidden,
    toggleSidebar,
    openUpload: () => setUploadOpen(true),
    requestDelete: (id) => setDeleteTarget(id),
    refreshAll,
  };

  return (
    <WorkspaceShellContext.Provider value={contextValue}>
      <div
        className={`flex bg-canvas text-ink ${
          viewportLocked ? "h-dvh overflow-hidden" : "min-h-screen"
        }`}
      >
        <output aria-live="polite" className="sr-only">
          {liveMessage}
        </output>

        {/* Collapsible desktop sidebar */}
        <aside
          aria-hidden={sidebarHidden || undefined}
          inert={sidebarHidden || undefined}
          className={`hidden shrink-0 overflow-hidden bg-surface lg:block ${
            sidebarHidden
              ? "pointer-events-none w-0 border-r-0"
              : `${sidebarCollapsed ? "w-14" : "w-60"} border-r border-hairline`
          } ${
            sidebarReady
              ? "transition-[width,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              : ""
          }`}
        >
          <div
            className={`sticky top-0 h-dvh ${
              sidebarCollapsed ? "w-14" : "w-60"
            } ${
              sidebarHidden
                ? "-translate-x-full opacity-0"
                : "translate-x-0 opacity-100"
            } ${
              sidebarReady
                ? "transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                : ""
            }`}
          >
            <SidebarList
              workspaces={workspaces}
              loading={loadingWorkspaces}
              error={workspacesError}
              activeWorkspaceId={activeWorkspaceId}
              isHome={isHome}
              health={health}
              healthError={healthError}
              modelDisplayName={modelDisplayName}
              collapsed={sidebarCollapsed}
              onToggleCollapse={toggleSidebar}
              onOpenUpload={() => setUploadOpen(true)}
              onRequestDelete={(id) => setDeleteTarget(id)}
              onRefresh={() => void refreshAll()}
            />
          </div>
        </aside>

        {/* Right side: compact mobile header + main column */}
        <div
          className={`flex min-w-0 flex-1 flex-col ${
            viewportLocked ? "min-h-0 overflow-hidden" : ""
          }`}
        >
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
              viewportLocked
                ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                : fullBleed
                  ? "min-w-0 flex-1"
                  : "min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8"
            }
          >
            {fullBleed || viewportLocked ? (
              children
            ) : (
              <div className="mx-auto max-w-6xl">{children}</div>
            )}
          </main>
        </div>

        {/* Mobile sidebar drawer (always expanded) */}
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
                modelDisplayName={modelDisplayName}
                collapsed={false}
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
