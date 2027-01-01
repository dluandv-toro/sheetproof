"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  Database,
  Home,
  Menu,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SquarePen,
} from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { useExecutionAdapter, useExecutionMode } from "@/adapters/context";
import { AccountDialog } from "@/components/layout/account-dialog";
import { CommandPalette } from "@/components/layout/command-palette";
import {
  SettingsDialog,
  type SettingsTab,
} from "@/components/layout/settings-dialog";
import { SheetProofLogo } from "@/components/layout/sheetproof-logo";
import { SidebarWorkspaceItem } from "@/components/layout/sidebar-workspace-item";
import { DeleteWorkspaceDialog } from "@/components/shared/delete-workspace-dialog";
import { PanelToggleIcon } from "@/components/shared/panel-toggle-icon";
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
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { getProfileInitials, useLocalProfile } from "@/lib/profile";
import { queryKeys, useHealthQuery, useWorkspacesQuery } from "@/lib/queries";
import { formatModShortcut, useIsApplePlatform } from "@/lib/shortcuts";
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

interface NewChatEvent {
  workspaceId: string;
  seq: number;
}

interface DeletedConversationEvent {
  workspaceId: string;
  conversationId: string;
  seq: number;
}

interface OpenIntroEvent {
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
  historyResetEvent: HistoryResetEvent | null;
  newChatEvent: NewChatEvent | null;
  deletedConversationEvent: DeletedConversationEvent | null;
  openIntroEvent: OpenIntroEvent | null;
  toggleSidebar: () => void;
  openUpload: (initialFiles?: File[]) => void;
  openSettings: (tab?: SettingsTab) => void;
  openAccount: () => void;
  openIntro: () => void;
  requestDelete: (workspaceId: string) => void;
  notifyHistoryCleared: (workspaceId: string) => void;
  notifyConversationDeleted: (
    workspaceId: string,
    conversationId: string,
  ) => void;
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
  activeConversationId,
  isAskRoute,
  isHome,
  health,
  healthError,
  expandedWsIds,
  collapsed = false,
  onToggleExpandWs,
  onToggleCollapse,
  onSelectNavigate,
  onOpenUpload,
  onOpenSettings,
  onOpenAccount,
  onOpenPalette,
  onRequestNewChat,
  onRequestRename,
  onRequestNavigate,
  onRequestClearHistory,
  onRequestDelete,
  onThreadDeleted,
  onNotify,
  onRefresh,
}: {
  workspaces: WorkspaceSummary[];
  loading: boolean;
  error: string | null;
  activeWorkspaceId?: string;
  activeConversationId: string | null;
  isAskRoute: boolean;
  isHome: boolean;
  health: HealthResponse | null;
  healthError: string | null;
  expandedWsIds: Record<string, boolean>;
  collapsed?: boolean;
  onToggleExpandWs: (workspaceId: string) => void;
  onToggleCollapse?: () => void;
  onSelectNavigate?: () => void;
  onOpenUpload: () => void;
  onOpenSettings: () => void;
  onOpenAccount: () => void;
  onOpenPalette: () => void;
  onRequestNewChat: (workspaceId?: string) => void;
  onRequestRename: (workspace: WorkspaceSummary) => void;
  onRequestNavigate: (href: string) => void;
  onRequestClearHistory: (workspaceId: string) => void;
  onRequestDelete: (workspaceId: string) => void;
  onThreadDeleted: (workspaceId: string, convId: string) => void;
  onNotify: (message: string) => void;
  onRefresh: () => void;
}) {
  const adapter = useExecutionAdapter();
  const { setMode: setEngineMode } = useExecutionMode();
  const { profile } = useLocalProfile();
  const isApple = useIsApplePlatform();
  const profileInitials = getProfileInitials(profile.displayName);
  const modK = formatModShortcut("K", isApple);
  const modB = formatModShortcut("B", isApple);
  const isBrowserMode = adapter.mode === "browser";
  const statusDotClass = isBrowserMode
    ? "bg-verified"
    : healthError
      ? "bg-danger"
      : health?.llm_configured
        ? "bg-verified"
        : health
          ? "bg-warning"
          : "bg-ink-muted/40";

  return (
    <div className="flex h-full flex-col bg-sidebar">
      {/* Brand header on desktop */}
      <div
        className={`hidden h-12 shrink-0 items-center lg:flex ${
          collapsed ? "justify-center px-2" : "justify-between px-3.5"
        }`}
      >
        {collapsed ? (
          onToggleCollapse ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="Open sidebar"
                    onClick={onToggleCollapse}
                    className="group/expand relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                }
              >
                <SheetProofLogo className="size-4.5 transition-all duration-150 group-hover/expand:scale-90 group-hover/expand:opacity-0 group-focus-visible/expand:scale-90 group-focus-visible/expand:opacity-0 motion-reduce:transition-none" />
                <PanelLeftOpen
                  className="absolute size-4 scale-90 opacity-0 transition-all duration-150 group-hover/expand:scale-100 group-hover/expand:opacity-100 group-focus-visible/expand:scale-100 group-focus-visible/expand:opacity-100 motion-reduce:transition-none"
                  strokeWidth={1.65}
                  aria-hidden="true"
                />
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={10}>
                Open sidebar
              </TooltipContent>
            </Tooltip>
          ) : (
            <SheetProofLogo className="size-4.5 shrink-0" />
          )
        ) : (
          <>
            <Link
              to="/"
              className="flex min-w-0 items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <SheetProofLogo className="size-4.5 shrink-0" />
              <span className="truncate font-serif text-[16px] font-medium tracking-[-0.015em] text-ink">
                SheetProof
              </span>
            </Link>

            {onToggleCollapse && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label="Collapse sidebar"
                      onClick={onToggleCollapse}
                      className="group/panel inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  }
                >
                  <PanelToggleIcon side="left" open={true} />
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={10}>
                  Collapse sidebar · {modB}
                </TooltipContent>
              </Tooltip>
            )}
          </>
        )}
      </div>

      {/* Primary sidebar actions: Home, New chat, New workspace */}
      <div
        className={`space-y-1 pb-3 pt-3 lg:pt-1 ${collapsed ? "px-2" : "px-3"}`}
      >
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="Open command palette"
                  onClick={onOpenPalette}
                  className="flex size-9 w-full cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <Search
                className="size-4"
                strokeWidth={1.65}
                aria-hidden="true"
              />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10}>
              Command palette · {modK}
            </TooltipContent>
          </Tooltip>
        ) : (
          <button
            type="button"
            onClick={onOpenPalette}
            className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-sm text-ink-muted transition-colors hover:bg-recessed/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex items-center gap-2">
              <Search
                className="size-4 shrink-0"
                strokeWidth={1.6}
                aria-hidden="true"
              />
              Search
            </span>
            <kbd className="hidden rounded border border-subtle-border bg-recessed/70 px-1.5 py-0.5 font-mono text-[10px] leading-none text-ink-subtle opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 lg:inline">
              {modK}
            </kbd>
          </button>
        )}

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
                  aria-label="New chat"
                  onClick={() => onRequestNewChat()}
                  className="flex size-9 w-full cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <SquarePen
                className="size-4"
                strokeWidth={1.65}
                aria-hidden="true"
              />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10}>
              New chat
            </TooltipContent>
          </Tooltip>
        ) : (
          <button
            type="button"
            onClick={() => onRequestNewChat()}
            className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-ink-muted transition-colors hover:bg-recessed/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SquarePen
              className="size-4 shrink-0"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            New chat
          </button>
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

      {/* Workspaces & nested conversation threads */}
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
          <div className="mx-1 space-y-2 rounded-lg border border-danger-border bg-danger-bg px-2.5 py-2 text-xs text-danger">
            <p>{error}</p>
            {!isBrowserMode && (
              <button
                type="button"
                onClick={() => {
                  onSelectNavigate?.();
                  setEngineMode("browser");
                }}
                className="inline-flex cursor-pointer items-center rounded-full border border-danger-border bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-recessed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Switch to Browser Wasm
              </button>
            )}
          </div>
        )}

        {!collapsed && !loading && !error && workspaces.length === 0 && (
          <p className="px-2 py-4 text-xs leading-relaxed text-ink-muted">
            No workspaces yet.
          </p>
        )}

        <ul className="space-y-1">
          {workspaces.map((ws) => {
            if (collapsed) {
              const isActive = ws.workspace_id === activeWorkspaceId;
              const hasHigh = ws.high_trap_count > 0;
              const hasWarn = ws.trap_count > 0;
              const label = ws.display_name?.trim() || ws.workspace_id;
              const isRenamed = label !== ws.workspace_id;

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
              <SidebarWorkspaceItem
                key={ws.workspace_id}
                workspace={ws}
                isActiveWorkspace={ws.workspace_id === activeWorkspaceId}
                activeConversationId={activeConversationId}
                isAskRoute={isAskRoute}
                expanded={Boolean(expandedWsIds[ws.workspace_id])}
                onToggleExpand={() => onToggleExpandWs(ws.workspace_id)}
                onSelectNavigate={onSelectNavigate}
                onRequestNewChat={(wsId) => onRequestNewChat(wsId)}
                onRequestRename={onRequestRename}
                onRequestNavigate={onRequestNavigate}
                onRequestClearHistory={onRequestClearHistory}
                onRequestDelete={onRequestDelete}
                onThreadDeleted={onThreadDeleted}
                onNotify={onNotify}
              />
            );
          })}
        </ul>
      </nav>

      {/* Footer: Local Demo Profile + Settings trigger */}
      <div
        className={`shrink-0 border-t border-subtle-border py-2.5 ${
          collapsed
            ? "flex flex-col items-center gap-2 px-2"
            : "flex items-center justify-between gap-2 px-3"
        }`}
      >
        {collapsed ? (
          <>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="Settings"
                    onClick={onOpenSettings}
                    className="relative inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                }
              >
                <Settings
                  className="size-4"
                  strokeWidth={1.65}
                  aria-hidden="true"
                />
                <span
                  className={`absolute top-1.5 right-1.5 size-1.5 rounded-full ring-2 ring-sidebar ${statusDotClass}`}
                  aria-hidden="true"
                />
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={10}>
                Settings
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={onOpenAccount}
                    aria-label={`Open local profile (${profile.displayName})`}
                    className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-brand-accent/30 bg-brand-accent/12 text-[10.5px] font-semibold text-brand-accent transition-colors hover:bg-brand-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {profileInitials}
                  </button>
                }
              />
              <TooltipContent side="right" sideOffset={10}>
                {profile.displayName} ·{" "}
                {isBrowserMode ? "Browser Wasm" : "Server · Local"}
              </TooltipContent>
            </Tooltip>
          </>
        ) : (
          <>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={onOpenAccount}
                    aria-label={`Open local profile (${profile.displayName})`}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-recessed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div
                      aria-hidden="true"
                      className="flex size-7 shrink-0 items-center justify-center rounded-full border border-brand-accent/30 bg-brand-accent/12 text-[10.5px] font-semibold text-brand-accent"
                    >
                      {profileInitials}
                    </div>
                    <div className="min-w-0 leading-tight">
                      <p className="truncate text-xs font-medium text-ink">
                        {profile.displayName}
                      </p>
                      <p className="truncate text-[10px] text-ink-muted">
                        {profile.role ||
                          (isBrowserMode ? "Browser Wasm" : "Server · Local")}
                      </p>
                    </div>
                  </button>
                }
              />
              <TooltipContent side="top" sideOffset={8}>
                Local profile &amp; session
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="Settings"
                    onClick={onOpenSettings}
                    className="relative inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                }
              >
                <Settings
                  className="size-4"
                  strokeWidth={1.65}
                  aria-hidden="true"
                />
                <span
                  className={`absolute top-1.5 right-1.5 size-1.5 rounded-full ring-2 ring-sidebar ${statusDotClass}`}
                  aria-hidden="true"
                />
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={10}>
                Settings
              </TooltipContent>
            </Tooltip>
          </>
        )}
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
  const searchStr = useLocation({ select: (loc) => loc.searchStr });
  const isHome = pathname === "/";
  const isAskRoute = pathname.endsWith("/ask");
  const activeConversationId = (() => {
    if (!searchStr) return null;
    const raw = searchStr.startsWith("?") ? searchStr.slice(1) : searchStr;
    return new URLSearchParams(raw).get("c") || null;
  })();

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
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("general");
  const [accountOpen, setAccountOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<WorkspaceSummary | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [historyResetEvent, setHistoryResetEvent] =
    useState<HistoryResetEvent | null>(null);
  const [newChatEvent, setNewChatEvent] = useState<NewChatEvent | null>(null);
  const [deletedConversationEvent, setDeletedConversationEvent] =
    useState<DeletedConversationEvent | null>(null);
  const [openIntroEvent, setOpenIntroEvent] = useState<OpenIntroEvent | null>(
    null,
  );
  const [expandedWsIds, setExpandedWsIds] = useState<Record<string, boolean>>(
    () => (activeWorkspaceId ? { [activeWorkspaceId]: true } : {}),
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarReady, setSidebarReady] = useState(false);

  // Auto-expand the active workspace whenever route switches to it.
  useEffect(() => {
    if (!activeWorkspaceId) return;
    setExpandedWsIds((prev) =>
      prev[activeWorkspaceId] ? prev : { ...prev, [activeWorkspaceId]: true },
    );
  }, [activeWorkspaceId]);

  const toggleExpandWorkspace = useCallback((workspaceId: string) => {
    setExpandedWsIds((prev) => ({
      ...prev,
      [workspaceId]: !prev[workspaceId],
    }));
  }, []);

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

  // Global Cmd/Ctrl+B (sidebar) and Cmd/Ctrl+K (command palette) shortcuts.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (key !== "b") return;
      if (document.querySelector('[role="dialog"]')) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        if (
          active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable ||
          active.closest(".cm-editor")
        ) {
          return;
        }
      }
      e.preventDefault();
      toggleSidebar();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggleSidebar]);

  const openUpload = useCallback((initialFiles?: File[]) => {
    if (initialFiles && initialFiles.length > 0) {
      setPendingUploadFiles(initialFiles);
    } else {
      setPendingUploadFiles([]);
    }
    setUploadOpen(true);
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.workspaces(adapter.mode),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.health(adapter.mode),
      }),
    ]);
  }, [adapter.mode, queryClient]);

  const handleCreated = useCallback(
    async (ws: WorkspaceDetail) => {
      setLiveMessage(`Created workspace ${ws.workspace_id}.`);
      queryClient.setQueryData(
        queryKeys.workspace(ws.workspace_id, adapter.mode),
        ws,
      );
      await refreshAll();
      void navigate({
        to: "/workspaces/$workspaceId",
        params: { workspaceId: ws.workspace_id },
      });
    },
    [adapter.mode, navigate, queryClient, refreshAll],
  );

  const notifyHistoryCleared = useCallback((workspaceId: string) => {
    setHistoryResetEvent((prev) => ({
      workspaceId,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const notifyConversationDeleted = useCallback(
    (workspaceId: string, conversationId: string) => {
      setDeletedConversationEvent((prev) => ({
        workspaceId,
        conversationId,
        seq: (prev?.seq ?? 0) + 1,
      }));
    },
    [],
  );

  const handleRequestNewChat = useCallback(
    (explicitWorkspaceId?: string) => {
      const targetId =
        explicitWorkspaceId ??
        activeWorkspaceId ??
        workspaces[0]?.workspace_id ??
        null;
      if (!targetId) {
        setUploadOpen(true);
        return;
      }
      setExpandedWsIds((prev) =>
        prev[targetId] ? prev : { ...prev, [targetId]: true },
      );
      if (isAskRoute && activeWorkspaceId === targetId) {
        setNewChatEvent((prev) => ({
          workspaceId: targetId,
          seq: (prev?.seq ?? 0) + 1,
        }));
        return;
      }
      void navigate({
        to: "/workspaces/$workspaceId/ask",
        params: { workspaceId: targetId },
        search: { new: "1" },
      });
    },
    [activeWorkspaceId, isAskRoute, navigate, workspaces],
  );

  const handleRenamed = useCallback(
    async (updated: WorkspaceSummary) => {
      const nextLabel = updated.display_name?.trim() || updated.workspace_id;
      queryClient.setQueryData<WorkspaceSummary[]>(
        queryKeys.workspaces(adapter.mode),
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
    [adapter.mode, queryClient, refreshAll],
  );

  const handleClearHistory = useCallback(
    async (workspaceId: string) => {
      try {
        await adapter.clearDefaultHistory(workspaceId);
        await queryClient.invalidateQueries({
          queryKey: queryKeys.conversations(workspaceId, adapter.mode),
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
        queryKey: queryKeys.workspace(workspaceId, adapter.mode),
      });
      queryClient.removeQueries({
        queryKey: queryKeys.conversations(workspaceId, adapter.mode),
      });
      await refreshAll();
      if (activeWorkspaceId === workspaceId) {
        void navigate({ to: "/" });
      }
    },
    [activeWorkspaceId, adapter.mode, navigate, queryClient, refreshAll],
  );

  const modelDisplayName = health?.model_name
    ? health.model_name.replace(/^models\//, "")
    : null;

  const openSettings = useCallback((tab: SettingsTab = "general") => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const openIntro = useCallback(() => {
    if (isHome) {
      setOpenIntroEvent((prev) => ({ seq: (prev?.seq ?? 0) + 1 }));
      return;
    }
    void navigate({ to: "/", search: { intro: "1" } });
  }, [isHome, navigate]);

  const contextValue: WorkspaceShellContextValue = {
    workspaces,
    loadingWorkspaces,
    workspacesError,
    health,
    healthError,
    modelDisplayName,
    sidebarCollapsed,
    historyResetEvent,
    newChatEvent,
    deletedConversationEvent,
    openIntroEvent,
    toggleSidebar,
    openUpload,
    openSettings,
    openAccount: () => setAccountOpen(true),
    openIntro,
    requestDelete: (id) => setDeleteTarget(id),
    notifyHistoryCleared,
    notifyConversationDeleted,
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
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-cta focus:px-3.5 focus:py-1.5 focus:text-xs focus:font-medium focus:text-cta-fg focus:shadow-(--shadow-popover) focus:outline-none focus:ring-2 focus:ring-ring"
        >
          Skip to main content
        </a>

        <output aria-live="polite" className="sr-only">
          {liveMessage}
        </output>

        {/* Collapsible desktop sidebar (never width-animated during Scene 1↔2 scroll) */}
        <aside
          className={`sticky top-0 hidden h-dvh shrink-0 self-start overflow-hidden border-r border-hairline bg-sidebar lg:block ${
            sidebarCollapsed ? "w-14" : "w-60"
          } ${
            sidebarReady
              ? "transition-[width] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              : ""
          }`}
        >
          <div className={`h-full ${sidebarCollapsed ? "w-14" : "w-60"}`}>
            <SidebarList
              workspaces={workspaces}
              loading={loadingWorkspaces}
              error={workspacesError}
              activeWorkspaceId={activeWorkspaceId}
              activeConversationId={activeConversationId}
              isAskRoute={isAskRoute}
              isHome={isHome}
              health={health}
              healthError={healthError}
              expandedWsIds={expandedWsIds}
              collapsed={sidebarCollapsed}
              onToggleExpandWs={toggleExpandWorkspace}
              onToggleCollapse={toggleSidebar}
              onOpenUpload={() => setUploadOpen(true)}
              onOpenSettings={() => openSettings("general")}
              onOpenAccount={() => setAccountOpen(true)}
              onOpenPalette={() => setPaletteOpen(true)}
              onRequestNewChat={handleRequestNewChat}
              onRequestRename={(ws) => setRenameTarget(ws)}
              onRequestNavigate={(href) => void navigate({ to: href })}
              onRequestClearHistory={(id) => void handleClearHistory(id)}
              onRequestDelete={(id) => setDeleteTarget(id)}
              onThreadDeleted={notifyConversationDeleted}
              onNotify={setLiveMessage}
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
            id="main-content"
            tabIndex={-1}
            className={
              viewportLocked
                ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden focus:outline-none"
                : fullBleed
                  ? "min-w-0 flex-1 focus:outline-none"
                  : "min-w-0 flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8"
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
            className="top-0 left-0 flex h-full w-72 max-w-[85vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-r border-hairline bg-sidebar p-0 sm:max-w-xs dark:ring-1 dark:ring-white/6"
          >
            <DialogHeader className="flex h-12 shrink-0 justify-center border-b border-subtle-border px-4">
              <DialogTitle className="flex items-center gap-2 font-serif text-[16px] font-medium text-ink">
                <SheetProofLogo className="size-4.5 shrink-0" />
                SheetProof
              </DialogTitle>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-hidden">
              <SidebarList
                workspaces={workspaces}
                loading={loadingWorkspaces}
                error={workspacesError}
                activeWorkspaceId={activeWorkspaceId}
                activeConversationId={activeConversationId}
                isAskRoute={isAskRoute}
                isHome={isHome}
                health={health}
                healthError={healthError}
                expandedWsIds={expandedWsIds}
                collapsed={false}
                onToggleExpandWs={toggleExpandWorkspace}
                onSelectNavigate={() => setMobileMenuOpen(false)}
                onOpenUpload={() => {
                  setMobileMenuOpen(false);
                  setUploadOpen(true);
                }}
                onOpenSettings={() => {
                  setMobileMenuOpen(false);
                  openSettings("general");
                }}
                onOpenAccount={() => {
                  setMobileMenuOpen(false);
                  setAccountOpen(true);
                }}
                onOpenPalette={() => {
                  setMobileMenuOpen(false);
                  setPaletteOpen(true);
                }}
                onRequestNewChat={(wsId) => {
                  setMobileMenuOpen(false);
                  handleRequestNewChat(wsId);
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
                onThreadDeleted={notifyConversationDeleted}
                onNotify={setLiveMessage}
                onRefresh={() => void refreshAll()}
              />
            </div>
          </DialogContent>
        </Dialog>

        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
          onNewChat={() => handleRequestNewChat()}
          onOpenUpload={() => setUploadOpen(true)}
          onOpenSettings={() => openSettings("general")}
          onOpenAccount={() => setAccountOpen(true)}
          onOpenIntro={openIntro}
          onToggleSidebar={toggleSidebar}
        />

        <SettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          initialTab={settingsTab}
          health={health}
          healthError={healthError}
          modelDisplayName={modelDisplayName}
          loading={loadingWorkspaces || healthQuery.isFetching}
          onRefresh={() => void refreshAll()}
          workspacesCount={workspaces.length}
          onEngineSwitched={() => {
            setExpandedWsIds({});
          }}
        />

        <AccountDialog
          open={accountOpen}
          onOpenChange={setAccountOpen}
          workspacesCount={workspaces.length}
          onOpenEngineSettings={() => openSettings("engine")}
          onNotify={setLiveMessage}
        />

        <UploadWorkspaceDialog
          open={uploadOpen}
          onOpenChange={(nextOpen) => {
            setUploadOpen(nextOpen);
            if (!nextOpen) setPendingUploadFiles([]);
          }}
          initialFiles={pendingUploadFiles}
          onInitialFilesConsumed={() => setPendingUploadFiles([])}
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
