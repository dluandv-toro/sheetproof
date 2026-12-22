"use client";

import { Monitor, Moon, RefreshCw, Sun } from "lucide-react";
import { InfoHint } from "@/components/shared/info-hint";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatNumber } from "@/lib/format";
import { useDefaultAskMode } from "@/lib/preferences";
import { type ThemePreference, useThemePreference } from "@/lib/theme";
import type { HealthResponse, InferenceMode } from "@/lib/types";

export function SettingsDialog({
  open,
  onOpenChange,
  health,
  healthError,
  modelDisplayName,
  loading,
  onRefresh,
  workspacesCount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  health: HealthResponse | null;
  healthError: string | null;
  modelDisplayName: string | null;
  loading: boolean;
  onRefresh: () => void;
  workspacesCount: number;
}) {
  const { preference, setPreference } = useThemePreference();
  const { defaultMode, setDefaultMode } = useDefaultAskMode();

  const themeOptions: Array<{
    value: ThemePreference;
    label: string;
    Icon: typeof Sun;
  }> = [
    { value: "light", label: "Light", Icon: Sun },
    { value: "dark", label: "Dark", Icon: Moon },
    { value: "system", label: "System", Icon: Monitor },
  ];

  const modeOptions: Array<{
    value: InferenceMode;
    label: string;
  }> = [
    { value: "fast", label: "Fast" },
    { value: "thorough", label: "Deep" },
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-hairline bg-surface p-0 sm:max-w-md dark:ring-1 dark:ring-white/[0.06]">
        <DialogHeader className="border-b border-subtle-border px-5 py-3.5">
          <DialogTitle className="font-serif text-lg font-normal tracking-[-0.015em] text-ink">
            Settings
          </DialogTitle>
        </DialogHeader>

        <div className="divide-y divide-subtle-border px-5 pb-2">
          {/* Appearance */}
          <div className="flex items-center justify-between gap-4 py-3">
            <span className="text-xs font-medium text-ink">Appearance</span>
            <fieldset className="inline-flex items-center gap-0.5 rounded-full border border-subtle-border bg-recessed/80 p-0.5">
              <legend className="sr-only">Theme preference</legend>
              {themeOptions.map(({ value, label, Icon }) => {
                const active = preference === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPreference(value)}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-full px-2.5 py-1 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? "bg-surface font-medium text-ink shadow-[var(--shadow-pill)] dark:ring-1 dark:ring-white/[0.06]"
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
            </fieldset>
          </div>

          {/* Default Ask mode */}
          <div className="flex items-center justify-between gap-4 py-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-ink">
                Default Ask mode
              </span>
              <InfoHint
                label="Default Ask mode details"
                text="Fast runs Wave 1 (2 streams) + Wave 2 (+2 on split), capped at 4 LLM calls / 90s (Guard 1). Deep runs 8+4 thorough voting."
              />
            </div>
            <fieldset className="inline-flex items-center gap-0.5 rounded-full border border-subtle-border bg-recessed/80 p-0.5">
              <legend className="sr-only">Default ask mode</legend>
              {modeOptions.map((opt) => {
                const active = defaultMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDefaultMode(opt.value)}
                    className={`inline-flex cursor-pointer items-center justify-center rounded-full px-3 py-1 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? "bg-surface font-medium text-ink shadow-[var(--shadow-pill)] dark:ring-1 dark:ring-white/[0.06]"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </fieldset>
          </div>

          {/* Execution engine */}
          <div className="flex items-center justify-between gap-4 py-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-ink">
                Execution engine
              </span>
              <InfoHint
                label="Execution engine details"
                text="Server runs FastAPI + DuckDB 2.0 with SQLite control-plane. Browser Local-First (DuckDB-Wasm + OPFS) arrives in Stage 3."
              />
            </div>
            <div className="inline-flex items-center gap-0.5 rounded-full border border-subtle-border bg-recessed/80 p-0.5">
              <span className="inline-flex items-center rounded-full bg-surface px-2.5 py-1 text-xs font-medium text-ink shadow-[var(--shadow-pill)] dark:ring-1 dark:ring-white/[0.06]">
                Server
              </span>
              <span
                aria-disabled="true"
                className="inline-flex cursor-not-allowed items-center gap-1 rounded-full px-2.5 py-1 text-xs text-ink-muted/70"
              >
                Wasm
                <span className="font-mono text-[10px] opacity-80">
                  Stage 3
                </span>
              </span>
            </div>
          </div>

          {/* API status */}
          <div className="flex items-center justify-between gap-4 py-3">
            <span className="text-xs font-medium text-ink">API status</span>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs text-ink">
                <span
                  className={`size-2 rounded-full ${statusDotClass}`}
                  aria-hidden="true"
                />
                {statusText}
              </span>
              <button
                type="button"
                aria-label="Recheck API health"
                onClick={onRefresh}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RefreshCw
                  className={`size-3.5 ${loading ? "animate-spin" : ""}`}
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {/* Model */}
          <div className="flex items-center justify-between gap-4 py-3">
            <span className="text-xs font-medium text-ink">Model</span>
            <span className="max-w-[220px] truncate font-mono text-xs text-ink">
              {modelDisplayName ?? "Not configured"}
            </span>
          </div>

          {/* SQL engine */}
          <div className="flex items-center justify-between gap-4 py-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-ink">SQL engine</span>
              <InfoHint
                label="SQL guardrail details"
                text="Guard 2: sqlglot DuckDB AST validator blocks DDL/DML and local/remote file scans."
              />
            </div>
            <span className="text-xs font-medium text-verified">
              DuckDB 2.0 · Read-only
            </span>
          </div>

          {/* Workspaces */}
          <div className="flex items-center justify-between gap-4 py-3">
            <span className="text-xs font-medium text-ink">Workspaces</span>
            <span className="font-mono text-xs text-ink tabular-nums">
              {formatNumber(workspacesCount)}
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
