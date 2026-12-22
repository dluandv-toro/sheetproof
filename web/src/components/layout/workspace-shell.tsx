"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  Database,
  Home,
  Lock,
  Menu,
  Monitor,
  Moon,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sun,
  Table2,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { useExecutionAdapter } from "@/adapters/context";
import { SheetProofLogo } from "@/components/layout/sheetproof-logo";
import { DeleteWorkspaceDialog } from "@/components/shared/delete-workspace-dialog";
import { RenameWorkspaceDialog } from "@/components/shared/rename-workspace-dialog";
import { UploadWorkspaceDialog } from "@/components/shared/upload-workspace-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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
import { ApiError } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { queryKeys, useHealthQuery, useWorkspacesQuery } from "@/lib/queries";
import { type ThemePreference, useThemePreference } from "@/lib/theme";
import type {
  HealthResponse,
  WorkspaceDetail,
  WorkspaceSummary,
} from "@/lib/types";

const SIDEBAR_STORAGE_KEY = "sheetproof:sidebar-collapsed";

interface HistoryResetEvent {
  workspaceId: string;
  seq: number;
}

interface WorkspaceShellContextValue {
  workspaces: WorkspaceSummary[];
  loadingWorkspaces: boolean;
  workspacesError: string | null;
  health: HealthResponse | null;
  healthError: string | null;
  modelDisplayName: string | null;
  sidebarCollapsed: boolean;
  sidebarHidden: boolean;
  historyResetEvent: HistoryResetEvent | null;
  setSidebarHidden: (hidden: boolean) => void;
  toggleSidebar: () => void;
  openUpload: () => void;
  requestDelete: (workspaceId: string) => void;
  notifyHistoryCleared: (workspaceId: string) => void;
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
  onRequestRename,
  onRequestNavigate,
  onRequestClearHistory,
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
  onRequestRename: (workspace: WorkspaceSummary) => void;
  onRequestNavigate: (href: string) => void;
  onRequestClearHistory: (workspaceId: string) => void;
  onRequestDelete: (workspaceId: string) => void;
  onRefresh: () => void;
}) {
  const { preference, setPreference } = useThemePreference();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const themeOptions: Array<{
    value: ThemePreference;
    label: string;
    Icon: typeof Sun;
  }> = [
    { value: "light", label: "Light", Icon: Sun },
    { value: "dark", label: "Dark", Icon: Moon },
    { value: "system", label: "System", Icon: Monitor },
  ];

  const statusDotClass = healthError
    ? "bg-danger"
    : health?.llm_configured
      ? "bg-verified"
      : health
        ? "bg-warning"
        : "bg-ink-muted/40";

  const statusText = healthError
    ? "API offline"
    : health?.llm_configured
      ? "Ready"
      : health
        ? "LLM not set"
        : "Checking…";

  return (
    <div className="flex h-full flex-col bg-sidebar">
      {/* Brand header on desktop */}
      <div
        className={`hidden h-12 shrink-0 items-center lg:flex ${
          collapsed ? "justify-center px-2" : "justify-between px-3.5"
        }`}
      >
        {!collapsed && (
          <Link
            to="/"
            className="flex min-w-0 items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SheetProofLogo className="size-4.5 shrink-0" />
            <span className="truncate font-serif text-[16px] font-medium tracking-[-0.015em] text-ink">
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
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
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
              {collapsed ? "Expand sidebar" : "Collapse sidebar"}
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* Primary sidebar actions: Home above + New workspace */}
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
                  to="/"
                  onClick={onSelectNavigate}
                  aria-label="Home"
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
              Home
            </TooltipContent>
          </Tooltip>
        ) : (
          <Link
            to="/"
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
            Home
          </Link>
        )}

        {collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="New workspace"
                  onClick={onOpenUpload}
                  className="flex size-9 w-full cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <Plus className="size-4" strokeWidth={1.65} aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10}>
              New workspace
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
            New workspace
          </button>
        )}
      </div>

      {/* Flat workspace list */}
      <nav
        aria-label="Workspaces"
        className={`chat-scrollbar flex-1 overflow-y-auto pt-2 ${
          collapsed ? "px-2" : "px-3"
        }`}
      >
        {!collapsed && (
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
              Workspaces
            </span>
            <button
              type="button"
              aria-label="Refresh workspaces"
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
            No workspaces yet.
          </p>
        )}

        <ul className="space-y-0.5">
          {workspaces.map((ws) => {
            const isActive = ws.workspace_id === activeWorkspaceId;
            const hasHigh = ws.high_trap_count > 0;
            const hasWarn = ws.trap_count > 0;
            const label = ws.display_name?.trim() || ws.workspace_id;
            const isRenamed = label !== ws.workspace_id;
            const encodedId = encodeURIComponent(ws.workspace_id);
            const menuOpen = openMenuId === ws.workspace_id;

            if (collapsed) {
              return (
                <li key={ws.workspace_id}>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Link
                          to="/workspaces/$workspaceId"
                          params={{ workspaceId: ws.workspace_id }}
                          onClick={onSelectNavigate}
                          aria-label={label}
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
                      <span className={isRenamed ? "font-sans" : "font-mono"}>
                        {label}
                      </span>
                      {isRenamed && (
                        <span className="ml-1 font-mono opacity-70">
                          ({ws.workspace_id})
                        </span>
                      )}
                      {ws.trap_count > 0 && (
                        <span className="ml-1 opacity-80">
                          · {formatNumber(ws.trap_count)}{" "}
                          {ws.trap_count === 1 ? "warning" : "warnings"}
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
                  isActive || menuOpen
                    ? "bg-recessed text-ink"
                    : "hover:bg-recessed/55"
                }`}
              >
                <Link
                  to="/workspaces/$workspaceId"
                  params={{ workspaceId: ws.workspace_id }}
                  onClick={onSelectNavigate}
                  title={isRenamed ? `${label} (${ws.workspace_id})` : label}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 pl-2 pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Database
                    className={`size-3.5 shrink-0 ${
                      isActive ? "text-verified" : "text-ink-muted"
                    }`}
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <span
                    className={`truncate text-xs text-ink ${
                      isRenamed ? "font-sans" : "font-mono"
                    } ${isActive ? "font-semibold" : "font-medium"}`}
                  >
                    {label}
                  </span>
                </Link>

                {/* Right slot: count at rest → swaps cleanly to ⋯ menu on hover/focus (always softly visible on mobile) */}
                <div className="relative mr-1 flex h-6 shrink-0 items-center justify-end gap-0.5 lg:min-w-9">
                  {(hasHigh || hasWarn) && (
                    <span
                      className={`pointer-events-none inline-flex items-center gap-1 pr-1 font-mono text-[11px] tabular-nums transition-opacity duration-150 ${
                        hasHigh ? "text-danger" : "text-ink-muted"
                      } ${
                        menuOpen
                          ? "lg:opacity-0"
                          : "lg:group-hover:opacity-0 lg:group-focus-within:opacity-0"
                      }`}
                      title={`${ws.trap_count} warnings`}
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

                  <DropdownMenu
                    open={menuOpen}
                    onOpenChange={(nextOpen) =>
                      setOpenMenuId(nextOpen ? ws.workspace_id : null)
                    }
                  >
                    <DropdownMenuTrigger
                      render={
                        <button
                          type="button"
                          aria-label={`Workspace actions for ${label}`}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          className={`inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-opacity duration-150 hover:bg-surface/80 hover:text-ink focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:absolute lg:inset-y-0 lg:right-0 ${
                            menuOpen
                              ? "opacity-100 lg:pointer-events-auto lg:opacity-100"
                              : "opacity-75 lg:pointer-events-none lg:opacity-0 lg:group-hover:pointer-events-auto lg:group-hover:opacity-100 lg:group-focus-within:pointer-events-auto lg:group-focus-within:opacity-100"
                          }`}
                        />
                      }
                    >
                      <MoreHorizontal
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="right"
                      align="start"
                      sideOffset={6}
                      className="w-44"
                    >
                      <DropdownMenuItem
                        onClick={() => onRequestRename(ws)}
                        className="cursor-pointer gap-2"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() =>
                          onRequestNavigate(`/workspaces/${encodedId}`)
                        }
                        className="cursor-pointer gap-2"
                      >
                        <Table2 className="size-3.5" aria-hidden="true" />
                        Open Data
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() =>
                          onRequestNavigate(`/workspaces/${encodedId}/sql`)
                        }
                        className="cursor-pointer gap-2"
                      >
                        <Terminal className="size-3.5" aria-hidden="true" />
                        Open SQL
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => onRequestClearHistory(ws.workspace_id)}
                        className="cursor-pointer gap-2"
                      >
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                        Clear chat history
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => onRequestDelete(ws.workspace_id)}
                        className="cursor-pointer gap-2 text-danger focus:text-danger"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        Delete workspace
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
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
                aria-label="System and DuckDB status"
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
                className={`absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-sidebar ${statusDotClass}`}
                aria-hidden="true"
              />
            </span>
            {!collapsed && <span className="text-xs">System</span>}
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
                  Recheck
                </button>
              </div>

              <div className="space-y-1.5 border-t border-subtle-border pt-2 text-[11px] text-ink-muted">
                <div className="flex items-center justify-between gap-2">
                  <span>LLM model</span>
                  <span className="truncate font-mono text-ink">
                    {modelDisplayName ?? "Not configured"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="size-3" aria-hidden="true" />
                    DuckDB 2.0
                  </span>
                  <span className="text-verified">Read-only (Guard 2)</span>
                </div>
              </div>

              <div className="space-y-1.5 border-t border-subtle-border pt-2">
                <span className="block text-[11px] text-ink-muted">Theme</span>
                <div className="grid grid-cols-3 gap-0.5 rounded-full border border-subtle-border bg-recessed/70 p-0.5">
                  {themeOptions.map(({ value, label, Icon }) => {
                    const active = preference === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setPreference(value)}
                        className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-full px-1.5 py-1 text-[11px] whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
  const adapter = useExecutionAdapter();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (loc) => loc.pathname });
  const isHome = pathname === "/";

  const wsQuery = useWorkspacesQuery();
  const healthQuery = useHealthQuery();

  const workspaces = wsQuery.data ?? [];
  const loadingWorkspaces = wsQuery.isFetching || wsQuery.isPending;
  const workspacesError = wsQuery.error
    ? wsQuery.error instanceof ApiError
      ? wsQuery.error.detail
      : "Failed to load workspaces."
    : null;
  const health = healthQuery.data ?? null;
  const healthError = healthQuery.error
    ? healthQuery.error instanceof ApiError
      ? healthQuery.error.detail
      : "API /api/health unreachable."
    : null;

  const [uploadOpen, setUploadOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<WorkspaceSummary | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [historyResetEvent, setHistoryResetEvent] =
    useState<HistoryResetEvent | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [sidebarReady, setSidebarReady] = useState(false);

  // Restore sidebar visibility whenever route changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset intentionally keys off pathname changes.
  useEffect(() => {
    setSidebarHidden(false);
  }, [pathname]);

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
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaces() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.health() }),
    ]);
  }, [queryClient]);

  const handleCreated = useCallback(
    async (ws: WorkspaceDetail) => {
      setLiveMessage(`Created workspace ${ws.workspace_id}.`);
      queryClient.setQueryData(queryKeys.workspace(ws.workspace_id), ws);
      await refreshAll();
      void navigate({
        to: "/workspaces/$workspaceId",
        params: { workspaceId: ws.workspace_id },
      });
    },
    [navigate, queryClient, refreshAll],
  );

  const notifyHistoryCleared = useCallback((workspaceId: string) => {
    setHistoryResetEvent((prev) => ({
      workspaceId,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const handleRenamed = useCallback(
    async (updated: WorkspaceSummary) => {
      const nextLabel = updated.display_name?.trim() || updated.workspace_id;
      queryClient.setQueryData<WorkspaceSummary[]>(
        queryKeys.workspaces(),
        (prev) =>
          prev
            ? prev.map((w) =>
                w.workspace_id === updated.workspace_id ? updated : w,
              )
            : [updated],
      );
      setLiveMessage(`Renamed workspace to ${nextLabel}.`);
      await refreshAll();
    },
    [queryClient, refreshAll],
  );

  const handleClearHistory = useCallback(
    async (workspaceId: string) => {
      try {
        await adapter.clearDefaultHistory(workspaceId);
        await queryClient.invalidateQueries({
          queryKey: queryKeys.conversations(workspaceId),
        });
        notifyHistoryCleared(workspaceId);
        setLiveMessage(`Cleared chat history for ${workspaceId}.`);
      } catch (err) {
        setLiveMessage(
          err instanceof ApiError
            ? err.detail
            : `Failed to clear chat history for ${workspaceId}.`,
        );
      }
    },
    [adapter, notifyHistoryCleared, queryClient],
  );

  const handleDeleted = useCallback(
    async (workspaceId: string) => {
      setLiveMessage(`Deleted workspace ${workspaceId}.`);
      queryClient.removeQueries({
        queryKey: queryKeys.workspace(workspaceId),
      });
      queryClient.removeQueries({
        queryKey: queryKeys.conversations(workspaceId),
      });
      await refreshAll();
      if (activeWorkspaceId === workspaceId) {
        void navigate({ to: "/" });
      }
    },
    [activeWorkspaceId, navigate, queryClient, refreshAll],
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
    historyResetEvent,
    setSidebarHidden,
    toggleSidebar,
    openUpload: () => setUploadOpen(true),
    requestDelete: (id) => setDeleteTarget(id),
    notifyHistoryCleared,
    refreshAll,
  };

  const deleteTargetDisplayName =
    deleteTarget !== null
      ? (workspaces.find((w) => w.workspace_id === deleteTarget)
          ?.display_name ?? null)
      : null;

  return (
    <WorkspaceShellContext.Provider value={contextValue}>
      <div
        data-viewport-locked={viewportLocked ? "true" : undefined}
        className={`flex bg-canvas text-ink ${
          viewportLocked ? "h-dvh overflow-hidden" : "min-h-screen"
        }`}
      >
        {/* Whisper-quiet paper grain overlaid across both canvas and sidebar */}
        <div aria-hidden="true" className="sp-paper-grain" />

        <output aria-live="polite" className="sr-only">
          {liveMessage}
        </output>

        {/* Collapsible desktop sidebar */}
        <aside
          aria-hidden={sidebarHidden || undefined}
          inert={sidebarHidden || undefined}
          className={`sticky top-0 hidden h-dvh shrink-0 self-start overflow-hidden bg-sidebar lg:block ${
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
            className={`h-full ${sidebarCollapsed ? "w-14" : "w-60"} ${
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
              onRequestRename={(ws) => setRenameTarget(ws)}
              onRequestNavigate={(href) => void navigate({ to: href })}
              onRequestClearHistory={(id) => void handleClearHistory(id)}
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
                aria-label="Open workspaces menu"
                onClick={() => setMobileMenuOpen(true)}
                className="cursor-pointer"
              >
                <Menu
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </Button>
              <Link to="/" className="flex items-center gap-1.5">
                <SheetProofLogo className="size-4.5 shrink-0" />
                <span className="font-serif text-[16px] font-medium tracking-[-0.015em] text-ink">
                  SheetProof
                </span>
              </Link>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setUploadOpen(true)}
              className="h-7 cursor-pointer rounded-full whitespace-nowrap bg-surface px-3 text-xs"
            >
              <Plus
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Upload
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

        {/* Mobile sidebar drawer */}
        <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <DialogContent
            showCloseButton={true}
            className="top-0 left-0 h-full w-72 max-w-[85vw] translate-x-0 translate-y-0 gap-0 rounded-none border-r border-hairline bg-sidebar p-0 sm:max-w-xs"
          >
            <DialogHeader className="border-b border-subtle-border px-4 py-3">
              <DialogTitle className="flex items-center gap-2 font-serif text-[16px] font-medium text-ink">
                <SheetProofLogo className="size-4.5 shrink-0" />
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
                onRequestRename={(ws) => {
                  setMobileMenuOpen(false);
                  setRenameTarget(ws);
                }}
                onRequestNavigate={(href) => {
                  setMobileMenuOpen(false);
                  void navigate({ to: href });
                }}
                onRequestClearHistory={(id) => {
                  setMobileMenuOpen(false);
                  void handleClearHistory(id);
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

        <RenameWorkspaceDialog
          workspace={renameTarget}
          open={renameTarget !== null}
          onOpenChange={(open) => {
            if (!open) setRenameTarget(null);
          }}
          onRenamed={(updated) => void handleRenamed(updated)}
        />

        <DeleteWorkspaceDialog
          workspaceId={deleteTarget}
          displayName={deleteTargetDisplayName}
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
