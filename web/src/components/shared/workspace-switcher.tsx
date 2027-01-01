"use client";

import { Check, ChevronDown, Database, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatNumber } from "@/lib/format";

export interface SwitcherWorkspaceItem {
  workspace_id: string;
  display_name?: string | null;
  trap_count?: number;
  high_trap_count?: number;
}

/** Custom L3 workspace dropdown replacing OS-native <select> in Home & Ask composers. */
export function WorkspaceSwitcherDropdown({
  workspaces,
  value,
  onChange,
  onNewWorkspace,
  side = "top",
  compact = false,
  triggerId,
}: {
  workspaces: SwitcherWorkspaceItem[];
  value: string;
  onChange: (workspaceId: string) => void;
  onNewWorkspace?: () => void;
  side?: "top" | "bottom";
  compact?: boolean;
  triggerId?: string;
}) {
  const activeWs =
    workspaces.find((w) => w.workspace_id === value) ?? workspaces[0] ?? null;
  const activeLabel =
    activeWs?.display_name?.trim() || activeWs?.workspace_id || value;
  const isActiveRenamed = Boolean(
    activeWs && activeLabel !== activeWs.workspace_id,
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            id={triggerId}
            type="button"
            aria-label={`Select workspace: ${activeLabel}`}
            className={`inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-ink transition-colors hover:bg-recessed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              compact ? "max-w-36" : "max-w-44"
            }`}
          />
        }
      >
        <Database
          className="size-3.5 shrink-0 text-verified"
          strokeWidth={1.65}
          aria-hidden="true"
        />
        <span
          className={`truncate ${
            isActiveRenamed ? "font-sans font-medium" : "font-mono font-medium"
          }`}
        >
          {activeLabel}
        </span>
        <ChevronDown
          className="size-3 shrink-0 text-ink-muted"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </DropdownMenuTrigger>

      <DropdownMenuContent
        side={side}
        align="start"
        sideOffset={8}
        className="w-60"
      >
        {workspaces.map((ws) => {
          const isSelected = ws.workspace_id === value;
          const label = ws.display_name?.trim() || ws.workspace_id;
          const isRenamed = label !== ws.workspace_id;
          const trapCount = ws.trap_count ?? 0;
          const highCount = ws.high_trap_count ?? 0;

          return (
            <DropdownMenuItem
              key={ws.workspace_id}
              onClick={() => onChange(ws.workspace_id)}
              className="cursor-pointer justify-between gap-2 py-1.5"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Check
                  className={`size-3.5 shrink-0 text-verified ${
                    isSelected ? "opacity-100" : "opacity-0"
                  }`}
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span
                  className={`truncate text-xs ${
                    isSelected ? "font-medium text-ink" : "text-ink/90"
                  } ${isRenamed ? "font-sans" : "font-mono"}`}
                >
                  {label}
                </span>
              </span>
              {trapCount > 0 && (
                <span
                  className={`shrink-0 rounded bg-recessed/70 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums ${
                    highCount > 0 ? "text-danger" : "text-warning"
                  }`}
                >
                  {formatNumber(trapCount)}
                </span>
              )}
            </DropdownMenuItem>
          );
        })}

        {onNewWorkspace && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={onNewWorkspace}
              className="cursor-pointer gap-2 py-1.5 text-xs text-ink-muted hover:text-ink"
            >
              <Plus className="size-3.5 shrink-0" aria-hidden="true" />
              <span>New workspace</span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
