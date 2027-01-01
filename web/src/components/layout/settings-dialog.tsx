"use client";

import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Eye, EyeOff, Monitor, Moon, RefreshCw, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import {
  BYOK_PRESETS,
  type ByokPreset,
  useByokConfig,
} from "@/adapters/browser/byok-config";
import { useExecutionMode } from "@/adapters/context";
import type { ExecutionMode } from "@/adapters/types";
import {
  DuckDbIcon,
  GeminiMarkIcon,
  PythonIcon,
} from "@/components/shared/brand-icons";
import { InfoHint } from "@/components/shared/info-hint";
import { SegmentedControl } from "@/components/shared/segmented-control";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
  onEngineSwitched,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  health: HealthResponse | null;
  healthError: string | null;
  modelDisplayName: string | null;
  loading: boolean;
  onRefresh: () => void;
  workspacesCount: number;
  onEngineSwitched?: (mode: ExecutionMode) => void;
}) {
  const { mode: engineMode, setMode: setEngineMode } = useExecutionMode();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { preference, setPreference } = useThemePreference();
  const { defaultMode, setDefaultMode } = useDefaultAskMode();
  const byok = useByokConfig();

  const [draftBaseUrl, setDraftBaseUrl] = useState(byok.config.baseUrl);
  const [draftModel, setDraftModel] = useState(byok.config.model);
  const [draftKey, setDraftKey] = useState(byok.config.apiKey);
  const [draftPreset, setDraftPreset] = useState<ByokPreset>(
    byok.config.preset,
  );
  const [showKey, setShowKey] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraftPreset(byok.config.preset);
    setDraftBaseUrl(byok.config.baseUrl);
    setDraftModel(byok.config.model);
    setDraftKey(byok.config.apiKey);
    setSavedToast(false);
  }, [byok.config, open]);

  const isBrowser = engineMode === "browser";
  const isHealthy = isBrowser || Boolean(health?.llm_configured);
  const statusDotClass = isBrowser
    ? "bg-verified"
    : healthError
      ? "bg-danger"
      : health?.llm_configured
        ? "bg-verified"
        : health
          ? "bg-warning"
          : "bg-ink-subtle";

  const statusPillClass = isHealthy
    ? "border-verified-border/70 bg-verified-bg text-verified"
    : healthError
      ? "border-danger-border bg-danger-bg text-danger"
      : health
        ? "border-warning-border bg-warning-bg text-warning"
        : "border-subtle-border bg-recessed text-ink-muted";

  const statusText = isBrowser
    ? byok.configured
      ? "Local Ready · BYOK"
      : "Local Ready"
    : healthError
      ? "API offline"
      : health?.llm_configured
        ? "Ready"
        : health
          ? "LLM not set"
          : "Checking…";

  const sqlEngineLabel = isBrowser
    ? health?.llm_backend === "duckdb-wasm-opfs"
      ? "DuckDB-Wasm (OPFS)"
      : "DuckDB-Wasm (IndexedDB)"
    : "DuckDB 2.0 · Read-only";

  async function handleSelectEngine(next: ExecutionMode) {
    if (next === engineMode) return;
    if (pathname.startsWith("/workspaces")) {
      await navigate({ to: "/" });
    }
    setEngineMode(next);
    onEngineSwitched?.(next);
  }

  function handleSelectPreset(preset: ByokPreset) {
    setDraftPreset(preset);
    if (preset !== "custom") {
      setDraftBaseUrl(BYOK_PRESETS[preset].baseUrl);
      setDraftModel(BYOK_PRESETS[preset].model);
    }
    setSavedToast(false);
  }

  function handleSaveByok() {
    byok.save({
      preset: draftPreset,
      baseUrl: draftBaseUrl,
      model: draftModel,
      apiKey: draftKey,
    });
    setSavedToast(true);
    onRefresh();
    window.setTimeout(() => setSavedToast(false), 1800);
  }

  function handleClearByokKey() {
    setDraftKey("");
    byok.clearKey();
    onRefresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden border-hairline p-0 sm:max-w-lg dark:ring-1 dark:ring-white/6">
        <DialogHeader className="border-b border-subtle-border px-5 py-3.5">
          <DialogTitle className="font-serif text-lg font-medium tracking-[-0.015em] text-ink">
            Settings
          </DialogTitle>
          <DialogDescription className="text-xs text-ink-muted">
            Configure workbench preferences and runtime engine.
          </DialogDescription>
        </DialogHeader>

        {/* Flat SheetProof bg-popover body (no inverted surface or box-in-box nesting) */}
        <div className="chat-scrollbar max-h-[70vh] divide-y divide-subtle-border overflow-y-auto px-5 pb-2">
          {/* Preferences */}
          <div className="pt-3 pb-1">
            <p className="mb-1 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
              Preferences
            </p>
            <div className="divide-y divide-subtle-border/70">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-xs font-medium text-ink">Appearance</span>
                <SegmentedControl<ThemePreference>
                  legend="Theme preference"
                  variant="pill"
                  layoutId="settings-theme-pill"
                  value={preference}
                  onChange={setPreference}
                  options={[
                    {
                      value: "light",
                      label: "Light",
                      icon: (
                        <Sun
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ),
                    },
                    {
                      value: "dark",
                      label: "Dark",
                      icon: (
                        <Moon
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ),
                    },
                    {
                      value: "system",
                      label: "System",
                      icon: (
                        <Monitor
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ),
                    },
                  ]}
                />
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-ink">
                    Default Ask mode
                  </span>
                  <InfoHint
                    label="Default Ask mode details"
                    text="Fast runs Wave 1 (2 streams) + Wave 2 (+2 on split), capped at 4–6 LLM calls / 90s (Guard 1). Deep runs thorough voting."
                  />
                </div>
                <SegmentedControl<InferenceMode>
                  legend="Default ask mode"
                  variant="pill"
                  layoutId="settings-ask-mode-pill"
                  value={defaultMode}
                  onChange={setDefaultMode}
                  options={[
                    { value: "fast", label: "Fast" },
                    { value: "thorough", label: "Deep" },
                  ]}
                />
              </div>
            </div>
          </div>

          {/* Engine & Credentials */}
          <div className="pt-3.5 pb-1">
            <p className="mb-1 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
              Engine &amp; Credentials
            </p>
            <div className="divide-y divide-subtle-border/70">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-ink">
                    Execution engine
                  </span>
                  <InfoHint
                    label="Execution engine details"
                    text="Server runs FastAPI + DuckDB 2.0 + SQLite. Browser Wasm runs DuckDB-Wasm + OPFS locally with zero backend required."
                  />
                </div>
                <SegmentedControl<ExecutionMode>
                  legend="Execution engine"
                  variant="pill"
                  layoutId="settings-engine-pill"
                  value={engineMode}
                  onChange={(next) => void handleSelectEngine(next)}
                  options={[
                    {
                      value: "server",
                      label: "Server",
                      icon: <PythonIcon className="size-3 shrink-0" />,
                    },
                    {
                      value: "browser",
                      label: "Browser Wasm",
                      icon: <DuckDbIcon className="size-3 shrink-0" />,
                    },
                  ]}
                />
              </div>

              {isBrowser && (
                <div className="space-y-2.5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-ink">
                        BYOK LLM
                      </span>
                      <InfoHint
                        label="BYOK API key privacy"
                        text="Your API key stays in this tab's sessionStorage (cleared when the tab closes) and provider/model settings stay in localStorage. Questions, table schema/sample labels, and up to 3 recent follow-up turns (including short answer summaries) are sent directly to your chosen provider; raw spreadsheet rows stay local in DuckDB-Wasm."
                      />
                    </div>
                    <SegmentedControl<ByokPreset>
                      legend="LLM provider preset"
                      variant="pill"
                      size="xs"
                      layoutId="settings-byok-preset-pill"
                      value={draftPreset}
                      onChange={handleSelectPreset}
                      options={[
                        {
                          value: "gemini",
                          label: BYOK_PRESETS.gemini.label,
                          icon: (
                            <GeminiMarkIcon className="size-2.5 shrink-0" />
                          ),
                        },
                        {
                          value: "openrouter",
                          label: BYOK_PRESETS.openrouter.label,
                        },
                        {
                          value: "custom",
                          label: BYOK_PRESETS.custom.label,
                        },
                      ]}
                    />
                  </div>

                  {draftPreset === "custom" && (
                    <Input
                      type="url"
                      value={draftBaseUrl}
                      onChange={(e) => {
                        setDraftBaseUrl(e.target.value);
                        setSavedToast(false);
                      }}
                      placeholder="https://api.openai.com/v1"
                      aria-label="Custom OpenAI-compatible base URL"
                      className="h-8 rounded-lg border-hairline bg-surface-subtle font-mono text-xs focus:border-brand-accent/60 focus:bg-surface"
                    />
                  )}

                  <Input
                    type="text"
                    value={draftModel}
                    onChange={(e) => {
                      setDraftModel(e.target.value);
                      setSavedToast(false);
                    }}
                    placeholder="Model name"
                    aria-label="BYOK model name"
                    className="h-8 rounded-lg border-hairline bg-surface-subtle font-mono text-xs focus:border-brand-accent/60 focus:bg-surface"
                  />

                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <Input
                        type={showKey ? "text" : "password"}
                        value={draftKey}
                        onChange={(e) => {
                          setDraftKey(e.target.value);
                          setSavedToast(false);
                        }}
                        placeholder="Paste your API key (optional)"
                        aria-label="BYOK API key"
                        className="h-8 rounded-lg border-hairline bg-surface-subtle pr-8 font-mono text-xs focus:border-brand-accent/60 focus:bg-surface"
                      />
                      <button
                        type="button"
                        aria-label={showKey ? "Hide API key" : "Show API key"}
                        onClick={() => setShowKey((prev) => !prev)}
                        className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-ink-muted hover:text-ink"
                      >
                        {showKey ? (
                          <EyeOff className="size-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="size-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveByok}
                      className="h-8 shrink-0 cursor-pointer rounded-full bg-cta px-3.5 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {savedToast ? "Saved" : "Save"}
                    </button>
                    {byok.config.apiKey && (
                      <button
                        type="button"
                        onClick={handleClearByokKey}
                        className="h-8 shrink-0 cursor-pointer rounded-full border border-hairline bg-surface px-3 text-xs text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Runtime */}
          <div className="pt-3.5 pb-1">
            <p className="mb-1 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
              Runtime
            </p>
            <div className="divide-y divide-subtle-border/70">
              <div className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-xs font-medium text-ink">Status</span>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusPillClass}`}
                  >
                    <span
                      className={`size-1.5 rounded-full ${statusDotClass}`}
                      aria-hidden="true"
                    />
                    {statusText}
                  </span>
                  <button
                    type="button"
                    aria-label="Recheck status"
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

              <div className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-xs font-medium text-ink">Model</span>
                <span className="max-w-56 truncate rounded-md border border-subtle-border bg-recessed/70 px-2 py-0.5 font-mono text-xs text-ink">
                  {isBrowser
                    ? byok.configured
                      ? byok.config.model
                      : "Not set (BYOK)"
                    : (modelDisplayName ?? "Not configured")}
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-ink">
                    SQL engine
                  </span>
                  <InfoHint
                    label="SQL guardrail details"
                    text={
                      isBrowser
                        ? "Guard 2 runs client-side read-only AST/lexical validation blocking DDL/DML and file scans before hitting DuckDB-Wasm."
                        : "Guard 2: sqlglot DuckDB AST validator blocks DDL/DML and local/remote file scans."
                    }
                  />
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-verified">
                  <DuckDbIcon className="size-3.5 shrink-0" />
                  <span>{sqlEngineLabel}</span>
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-xs font-medium text-ink">Workspaces</span>
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  {formatNumber(workspacesCount)} active
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-subtle-border bg-surface-subtle px-5 py-3">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 cursor-pointer items-center justify-center rounded-full bg-cta px-4 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
