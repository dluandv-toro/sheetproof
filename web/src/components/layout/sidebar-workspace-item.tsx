"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ChevronRight,
  Database,
  Download,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  SquarePen,
  Table2,
  Terminal,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useExecutionAdapter } from "@/adapters/context";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatNumber, formatRelativeTimeShort } from "@/lib/format";
import {
  buildMarkdownExportFilename,
  downloadMarkdownFile,
  formatConversationMarkdown,
} from "@/lib/markdown-export";
import { queryKeys, useConversationsQuery } from "@/lib/queries";
import type { ConversationSummary, WorkspaceSummary } from "@/lib/types";

const MAX_VISIBLE_THREADS = 6;

export function SidebarWorkspaceItem({
  workspace: ws,
  isActiveWorkspace,
  activeConversationId,
  isAskRoute,
  expanded,
  onToggleExpand,
  onSelectNavigate,
  onRequestNewChat,
  onRequestRename,
  onRequestNavigate,
  onRequestClearHistory,
  onRequestDelete,
  onThreadDeleted,
  onNotify,
}: {
  workspace: WorkspaceSummary;
  isActiveWorkspace: boolean;
  activeConversationId: string | null;
  isAskRoute: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onSelectNavigate?: () => void;
  onRequestNewChat: (workspaceId: string) => void;
  onRequestRename: (workspace: WorkspaceSummary) => void;
  onRequestNavigate: (href: string) => void;
  onRequestClearHistory: (workspaceId: string) => void;
  onRequestDelete: (workspaceId: string) => void;
  onThreadDeleted: (workspaceId: string, convId: string) => void;
  onNotify: (message: string) => void;
}) {
  const adapter = useExecutionAdapter();
  const queryClient = useQueryClient();
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [openThreadMenuId, setOpenThreadMenuId] = useState<string | null>(null);
  const [showAllThreads, setShowAllThreads] = useState(false);

  const convsQuery = useConversationsQuery(ws.workspace_id, {
    enabled: expanded,
  });
  const conversations = convsQuery.data ?? [];
  const visibleThreads = showAllThreads
    ? conversations
    : conversations.slice(0, MAX_VISIBLE_THREADS);
  const hiddenCount = Math.max(0, conversations.length - visibleThreads.length);

  const hasHigh = ws.high_trap_count > 0;
  const hasWarn = ws.trap_count > 0;
  const label = ws.display_name?.trim() || ws.workspace_id;
  const isRenamed = label !== ws.workspace_id;
  const encodedId = encodeURIComponent(ws.workspace_id);
  const hasActiveChildThread =
    isActiveWorkspace && isAskRoute && Boolean(activeConversationId);

  async function handleExportThread(conv: ConversationSummary) {
    try {
      const res = await queryClient.fetchQuery({
        queryKey: queryKeys.messages(conv.id, adapter.mode),
        queryFn: () => adapter.listMessages(conv.id),
        staleTime: 30_000,
      });
      const md = formatConversationMarkdown({
        workspaceId: ws.workspace_id,
        workspaceLabel: label,
        conversation: res.conversation,
        messages: res.messages,
      });
      const filename = buildMarkdownExportFilename(
        ws.workspace_id,
        res.conversation.title ||
          (conv.is_default ? "default-thread" : "thread"),
      );
      downloadMarkdownFile(filename, md);
      onNotify(`Exported ${filename}.`);
    } catch {
      onNotify("Failed to export conversation.");
    }
  }

  async function handleDeleteThread(conv: ConversationSummary) {
    try {
      onThreadDeleted(ws.workspace_id, conv.id);
      await adapter.deleteConversation(conv.id);
      queryClient.removeQueries({
        queryKey: queryKeys.messages(conv.id, adapter.mode),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.conversations(ws.workspace_id, adapter.mode),
      });
      onNotify("Deleted conversation thread.");
    } catch {
      onNotify("Failed to delete conversation thread.");
    }
  }

  return (
    <li>
      {/* Workspace row — never highlight simultaneously with an active child thread */}
      <div
        className={`group flex items-center justify-between gap-0.5 rounded-md transition-colors ${
          (isActiveWorkspace && !hasActiveChildThread) || wsMenuOpen
            ? "bg-recessed text-ink"
            : "hover:bg-recessed/55"
        }`}
      >
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={
            expanded
              ? `Collapse threads for ${label}`
              : `Expand threads for ${label}`
          }
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggleExpand();
          }}
          className="ml-0.5 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight
            className={`size-3 transition-transform duration-150 ${
              expanded ? "rotate-90" : ""
            }`}
            strokeWidth={1.85}
            aria-hidden="true"
          />
        </button>

        <Link
          to="/workspaces/$workspaceId"
          params={{ workspaceId: ws.workspace_id }}
          onClick={onSelectNavigate}
          title={isRenamed ? `${label} (${ws.workspace_id})` : label}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-1.5 pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Database
            className={`size-3.5 shrink-0 ${
              isActiveWorkspace ? "text-verified" : "text-ink-muted"
            }`}
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <span
            className={`truncate font-sans text-xs font-medium ${
              isActiveWorkspace ? "text-ink" : "text-ink/90"
            }`}
          >
            {label}
          </span>
        </Link>

        {/* Right slot: warning count at rest -> swaps cleanly to ⋯ menu on hover/focus */}
        <div className="relative mr-1 flex h-6 shrink-0 items-center justify-end gap-0.5 lg:min-w-8">
          {(hasHigh || hasWarn) && (
            <span
              className={`pointer-events-none inline-flex items-center gap-1 pr-1 font-mono text-[11px] font-normal text-ink-muted/75 tabular-nums transition-opacity duration-150 ${
                wsMenuOpen
                  ? "lg:opacity-0"
                  : "lg:group-hover:opacity-0 lg:group-focus-within:opacity-0"
              }`}
              title={`${ws.trap_count} warnings`}
            >
              <span
                className={`size-1.5 rounded-full ${
                  hasHigh ? "bg-danger/70" : "bg-warning/70"
                }`}
                aria-hidden="true"
              />
              {formatNumber(ws.trap_count)}
            </span>
          )}

          <DropdownMenu open={wsMenuOpen} onOpenChange={setWsMenuOpen}>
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
                    wsMenuOpen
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
                onClick={() => onRequestNewChat(ws.workspace_id)}
                className="cursor-pointer gap-2"
              >
                <SquarePen className="size-3.5" aria-hidden="true" />
                New chat
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => onRequestRename(ws)}
                className="cursor-pointer gap-2"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => onRequestNavigate(`/workspaces/${encodedId}`)}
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
      </div>

      {/* Collapsible nested conversation threads */}
      {expanded && (
        <div className="mt-0.5 ml-3.5 border-l border-subtle-border/80 pl-2">
          {convsQuery.isPending ? (
            <p className="px-2 py-1 text-[11px] text-ink-muted/70">
              Loading threads…
            </p>
          ) : conversations.length === 0 ? (
            <p className="px-2 py-1 text-[11px] text-ink-muted/70">
              No threads yet
            </p>
          ) : (
            <ul className="space-y-0.5 py-0.5">
              {visibleThreads.map((conv) => {
                const isActiveThread =
                  isActiveWorkspace &&
                  isAskRoute &&
                  activeConversationId === conv.id;
                const title =
                  conv.title?.trim() ||
                  (conv.is_default ? "Default thread" : "Untitled thread");
                const relTime = formatRelativeTimeShort(conv.updated_at);
                const threadMenuOpen = openThreadMenuId === conv.id;

                return (
                  <li
                    key={conv.id}
                    className={`group/thread flex items-center justify-between gap-1 rounded-md transition-colors ${
                      isActiveThread || threadMenuOpen
                        ? "bg-recessed/85 text-ink"
                        : "text-ink-muted hover:bg-recessed/45 hover:text-ink"
                    }`}
                  >
                    <Link
                      to="/workspaces/$workspaceId/ask"
                      params={{ workspaceId: ws.workspace_id }}
                      search={{ c: conv.id }}
                      onClick={onSelectNavigate}
                      title={title}
                      className="min-w-0 flex-1 truncate rounded-md py-1 pl-2 pr-1 text-[11.5px] leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className={isActiveThread ? "font-medium" : ""}>
                        {title}
                      </span>
                    </Link>

                    <div className="relative mr-0.5 flex h-5 shrink-0 items-center justify-end lg:min-w-7">
                      {relTime && (
                        <span
                          className={`pointer-events-none pr-1 font-mono text-[10px] text-ink-muted/80 tabular-nums transition-opacity duration-150 ${
                            threadMenuOpen
                              ? "lg:opacity-0"
                              : "lg:group-hover/thread:opacity-0 lg:group-focus-within/thread:opacity-0"
                          }`}
                        >
                          {relTime}
                        </span>
                      )}

                      <DropdownMenu
                        open={threadMenuOpen}
                        onOpenChange={(nextOpen) =>
                          setOpenThreadMenuId(nextOpen ? conv.id : null)
                        }
                      >
                        <DropdownMenuTrigger
                          render={
                            <button
                              type="button"
                              aria-label={`Thread actions for ${title}`}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              className={`inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-ink-muted transition-opacity duration-150 hover:bg-surface/80 hover:text-ink focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:absolute lg:inset-y-0 lg:right-0 ${
                                threadMenuOpen
                                  ? "opacity-100 lg:pointer-events-auto lg:opacity-100"
                                  : "opacity-70 lg:pointer-events-none lg:opacity-0 lg:group-hover/thread:pointer-events-auto lg:group-hover/thread:opacity-100 lg:group-focus-within/thread:pointer-events-auto lg:group-focus-within/thread:opacity-100"
                              }`}
                            />
                          }
                        >
                          <MoreHorizontal
                            className="size-3"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          side="right"
                          align="start"
                          sideOffset={6}
                          className="w-36"
                        >
                          <DropdownMenuItem
                            onClick={() => void handleExportThread(conv)}
                            className="cursor-pointer gap-2"
                          >
                            <Download className="size-3.5" aria-hidden="true" />
                            Export .md
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => void handleDeleteThread(conv)}
                            className="cursor-pointer gap-2 text-danger focus:text-danger"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </li>
                );
              })}

              {(hiddenCount > 0 || showAllThreads) &&
                conversations.length > MAX_VISIBLE_THREADS && (
                  <li>
                    <button
                      type="button"
                      onClick={() => setShowAllThreads((prev) => !prev)}
                      className="w-full cursor-pointer rounded-md px-2 py-1 text-left text-[10.5px] font-medium text-ink-muted transition-colors hover:bg-recessed/45 hover:text-ink"
                    >
                      {showAllThreads
                        ? "Show fewer"
                        : `Show all ${conversations.length} threads`}
                    </button>
                  </li>
                )}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
