"use client";

import { useNavigate } from "@tanstack/react-router";
import {
  Compass,
  Database,
  FileCode2,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Sun,
  Table2,
  Terminal,
  UserRound,
} from "lucide-react";
import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useExecutionMode } from "@/adapters/context";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { formatModShortcut, useIsApplePlatform } from "@/lib/shortcuts";
import { useThemePreference } from "@/lib/theme";
import type { WorkspaceSummary } from "@/lib/types";

interface PaletteItem {
  id: string;
  group: "Actions" | "Workspaces" | "Preferences";
  label: string;
  hint?: string;
  shortcut?: string;
  keywords: string;
  Icon: typeof Search;
  onSelect: () => void;
}

/** Zero-dependency Cmd/Ctrl+K Command Palette built on the L3 Dialog primitive. */
export function CommandPalette({
  open,
  onOpenChange,
  workspaces,
  activeWorkspaceId,
  onNewChat,
  onOpenUpload,
  onOpenSettings,
  onOpenAccount,
  onOpenIntro,
  onToggleSidebar,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaces: WorkspaceSummary[];
  activeWorkspaceId?: string;
  onNewChat: () => void;
  onOpenUpload: () => void;
  onOpenSettings: () => void;
  onOpenAccount?: () => void;
  onOpenIntro?: () => void;
  onToggleSidebar?: () => void;
}) {
  const navigate = useNavigate();
  const isApple = useIsApplePlatform();
  const { mode: engineMode, setMode: setEngineMode } = useExecutionMode();
  const { resolvedTheme, setPreference } = useThemePreference();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(t);
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const modB = formatModShortcut("B", isApple);
    const list: PaletteItem[] = [
      {
        id: "new-chat",
        group: "Actions",
        label: "New chat",
        hint: activeWorkspaceId ? activeWorkspaceId : undefined,
        keywords: "new chat ask conversation question",
        Icon: SquarePen,
        onSelect: () => onNewChat(),
      },
      {
        id: "upload-ws",
        group: "Actions",
        label: "Create workspace (Upload)",
        hint: ".xlsx / .csv / README.md",
        keywords: "upload create workspace import excel csv parquet readme",
        Icon: Plus,
        onSelect: () => onOpenUpload(),
      },
      ...(onToggleSidebar
        ? [
            {
              id: "toggle-sidebar",
              group: "Actions" as const,
              label: "Toggle sidebar",
              shortcut: modB,
              keywords: "sidebar collapse expand rail toggle layout",
              Icon: PanelLeft,
              onSelect: () => onToggleSidebar(),
            },
          ]
        : []),
      {
        id: "open-intro",
        group: "Actions",
        label: "How SheetProof verifies",
        hint: "Scene 2 overview",
        keywords: "intro overview benchmarks guardrails demo how it works",
        Icon: Compass,
        onSelect: () => {
          if (onOpenIntro) {
            onOpenIntro();
          } else {
            void navigate({ to: "/" });
          }
        },
      },
    ];

    if (engineMode === "browser" && workspaces.length === 0) {
      list.unshift({
        id: "home-demo",
        group: "Actions",
        label: "Load Demo Retail Ledger",
        hint: "DuckDB-Wasm",
        keywords: "demo sample retail ledger load",
        Icon: Sparkles,
        onSelect: () => {
          void navigate({ to: "/" });
        },
      });
    }

    for (const ws of workspaces) {
      const label = ws.display_name?.trim() || ws.workspace_id;
      list.push(
        {
          id: `ws-data-${ws.workspace_id}`,
          group: "Workspaces",
          label,
          hint: "Data & Traps",
          keywords: `${label} ${ws.workspace_id} data traps schema audit`,
          Icon: Table2,
          onSelect: () => {
            void navigate({
              to: "/workspaces/$workspaceId",
              params: { workspaceId: ws.workspace_id },
            });
          },
        },
        {
          id: `ws-ask-${ws.workspace_id}`,
          group: "Workspaces",
          label: `Ask ${label}`,
          hint: "Q&A Proof",
          keywords: `${label} ${ws.workspace_id} ask chat qa proof`,
          Icon: Database,
          onSelect: () => {
            void navigate({
              to: "/workspaces/$workspaceId/ask",
              params: { workspaceId: ws.workspace_id },
            });
          },
        },
        {
          id: `ws-sql-${ws.workspace_id}`,
          group: "Workspaces",
          label: `SQL — ${label}`,
          hint: "Playground",
          keywords: `${label} ${ws.workspace_id} sql query playground`,
          Icon: Terminal,
          onSelect: () => {
            void navigate({
              to: "/workspaces/$workspaceId/sql",
              params: { workspaceId: ws.workspace_id },
            });
          },
        },
      );
    }

    const nextTheme = resolvedTheme === "dark" ? "light" : "dark";
    const nextEngine = engineMode === "browser" ? "server" : "browser";

    list.push(
      {
        id: "toggle-theme",
        group: "Preferences",
        label: `Switch to ${nextTheme === "dark" ? "Dark" : "Light"} mode`,
        hint: "Appearance",
        keywords: "theme dark light appearance sun moon",
        Icon: nextTheme === "dark" ? Moon : Sun,
        onSelect: () => setPreference(nextTheme),
      },
      {
        id: "switch-engine",
        group: "Preferences",
        label: `Switch engine to ${nextEngine === "browser" ? "Browser Wasm" : "Server"}`,
        hint: engineMode === "browser" ? "Now: Browser Wasm" : "Now: Server",
        keywords: "engine duckdb wasm server switch mode",
        Icon: FileCode2,
        onSelect: () => {
          void navigate({ to: "/" });
          setEngineMode(nextEngine);
        },
      },
      ...(onOpenAccount
        ? [
            {
              id: "open-account",
              group: "Preferences" as const,
              label: "Local profile & session",
              hint: "Name · Storage",
              keywords: "profile account name storage reset session local",
              Icon: UserRound,
              onSelect: () => onOpenAccount(),
            },
          ]
        : []),
      {
        id: "open-settings",
        group: "Preferences",
        label: "Open Settings",
        hint: "BYOK · Theme · Engine",
        keywords: "settings preferences byok api key model",
        Icon: Settings,
        onSelect: () => onOpenSettings(),
      },
    );

    return list;
  }, [
    activeWorkspaceId,
    engineMode,
    isApple,
    navigate,
    onNewChat,
    onOpenAccount,
    onOpenIntro,
    onOpenSettings,
    onOpenUpload,
    onToggleSidebar,
    resolvedTheme,
    setEngineMode,
    setPreference,
    workspaces,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.label.toLowerCase().includes(q) ||
        it.keywords.toLowerCase().includes(q) ||
        (it.hint ?? "").toLowerCase().includes(q),
    );
  }, [items, query]);

  const clampedIndex =
    filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;

  function runItem(item: PaletteItem) {
    onOpenChange(false);
    item.onSelect();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filtered.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex(
          (prev) => (prev - 1 + filtered.length) % filtered.length,
        );
      }
    } else if (e.key === "Enter" && filtered[clampedIndex]) {
      e.preventDefault();
      runItem(filtered[clampedIndex]);
    }
  }

  const groups = (["Actions", "Workspaces", "Preferences"] as const)
    .map((group) => ({
      group,
      entries: filtered.filter((it) => it.group === group),
    }))
    .filter((g) => g.entries.length > 0);

  let runningFlatIdx = -1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-[22%] max-w-lg translate-y-0 gap-0 overflow-hidden border-hairline p-0 sm:max-w-lg dark:ring-1 dark:ring-white/6"
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <div className="flex items-center gap-2.5 border-b border-subtle-border px-4 py-3">
          <Search
            className="size-4 shrink-0 text-ink-subtle"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search workspaces, actions, or settings…"
            aria-label="Search commands"
            className="w-full bg-transparent text-sm text-ink placeholder:text-ink-subtle focus:outline-none"
          />
          <kbd className="hidden shrink-0 rounded border border-subtle-border bg-recessed px-1.5 py-0.5 font-mono text-[10px] text-ink-muted sm:inline">
            Esc
          </kbd>
        </div>

        <div className="chat-scrollbar max-h-80 overflow-y-auto p-2">
          {groups.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-ink-muted">
              No matching commands for “{query.trim()}”.
            </p>
          ) : (
            <div className="space-y-3">
              {groups.map(({ group, entries }) => (
                <div key={group} className="space-y-0.5">
                  <p className="px-2.5 py-1 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
                    {group}
                  </p>
                  {entries.map((item) => {
                    runningFlatIdx += 1;
                    const idx = runningFlatIdx;
                    const active = idx === clampedIndex;
                    const Icon = item.Icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => runItem(item)}
                        className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                          active
                            ? "bg-recessed text-ink"
                            : "text-ink-muted hover:bg-recessed/60 hover:text-ink"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className={`size-3.5 shrink-0 ${
                              active ? "text-brand-accent" : "text-ink-muted"
                            }`}
                            strokeWidth={1.7}
                            aria-hidden="true"
                          />
                          <span className="truncate font-medium text-ink">
                            {item.label}
                          </span>
                        </span>
                        {item.shortcut ? (
                          <kbd className="shrink-0 rounded border border-subtle-border bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-none text-ink-muted">
                            {item.shortcut}
                          </kbd>
                        ) : item.hint ? (
                          <span className="shrink-0 font-mono text-[10.5px] text-ink-subtle">
                            {item.hint}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
