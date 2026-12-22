"use client";

import { Link } from "@tanstack/react-router";
import { Database } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useWorkspaceShell } from "@/components/layout/workspace-shell";
import { SemanticLayerBadge } from "@/components/shared/status-badge";
import { EDITORIAL_SPRING } from "@/lib/motion";
import type { SemanticLayerStatus } from "@/lib/types";

export type WorkspaceViewTab = "ask" | "data" | "sql";

export interface WorkspaceTopbarProps {
  workspaceId: string;
  activeView: WorkspaceViewTab;
  subtitle?: string | null;
  semantic?: SemanticLayerStatus | null;
  rightSlot?: ReactNode;
}

const VIEW_ITEMS: Array<{ key: WorkspaceViewTab; label: string }> = [
  { key: "ask", label: "Ask" },
  { key: "data", label: "Data" },
  { key: "sql", label: "SQL" },
];

export function WorkspaceTopbar({
  workspaceId,
  activeView,
  subtitle,
  semantic,
  rightSlot,
}: WorkspaceTopbarProps) {
  const { workspaces } = useWorkspaceShell();
  const displayName =
    workspaces
      .find((w) => w.workspace_id === workspaceId)
      ?.display_name?.trim() || workspaceId;
  const isRenamed = displayName !== workspaceId;
  const encodedId = encodeURIComponent(workspaceId);

  const hrefFor = (key: WorkspaceViewTab) => {
    if (key === "ask") return `/workspaces/${encodedId}/ask`;
    if (key === "sql") return `/workspaces/${encodedId}/sql`;
    return `/workspaces/${encodedId}`;
  };

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-hairline bg-surface px-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <Database
            className="size-3.5 shrink-0 text-verified"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span
            title={isRenamed ? `${displayName} (${workspaceId})` : workspaceId}
            className={`max-w-[140px] truncate text-sm font-semibold text-ink sm:max-w-[220px] ${
              isRenamed ? "font-sans" : "font-mono"
            }`}
          >
            {displayName}
          </span>
        </div>

        <nav
          aria-label="Workspace views"
          className="inline-flex shrink-0 items-center rounded-full border border-subtle-border bg-recessed/75 p-0.5 text-xs"
        >
          {VIEW_ITEMS.map((item) => {
            const active = activeView === item.key;
            return (
              <Link
                key={item.key}
                to={hrefFor(item.key)}
                aria-current={active ? "page" : undefined}
                className={`relative rounded-full px-3 py-1 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "font-medium text-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="workspace-view-pill"
                    transition={EDITORIAL_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-surface shadow-[var(--shadow-pill)]"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {subtitle && (
          <span className="hidden truncate text-xs text-ink-muted tabular-nums xl:inline">
            · {subtitle}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {semantic && (
          <div className="hidden md:block">
            <SemanticLayerBadge semantic={semantic} />
          </div>
        )}
        {rightSlot}
      </div>
    </header>
  );
}
