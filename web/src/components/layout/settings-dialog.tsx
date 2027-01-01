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
        <DialogHeader className="border-b border-subtle-border bg-popover px-5 py-4">
          <DialogTitle className="font-serif text-lg font-medium tracking-[-0.015em] text-ink">
            Settings
          </DialogTitle>
          <DialogDescription className="text-xs text-ink-muted">
            Configure workbench preferences and runtime engine.
          </DialogDescription>
        </DialogHeader>

        <div className="chat-scrollbar max-h-[70vh] space-y-4 overflow-y-auto bg-surface-subtle/85 px-5 py-4 dark:bg-canvas/70">
          {/* Section 1: Preferences */}
          <section aria-label="Preferences">
            <p className="mb-1.5 px-0.5 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
              Preferences
            </p>
            <div className="divide-y divide-subtle-border overflow-hidden rounded-xl border border-hairline bg-surface shadow-(--shadow-card)">
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <span className="text-xs font-medium text-ink">Appearance</span>
                <fieldset className="inline-flex items-center gap-0.5 rounded-lg border border-subtle-border bg-recessed/80 p-0.5">
                  <legend className="sr-only">Theme preference</legend>
                  {themeOptions.map(({ value, label, Icon }) => {
                    const active = preference === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setPreference(value)}
                        className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          active
                            ? "bg-surface font-medium text-ink shadow-(--shadow-pill) dark:ring-1 dark:ring-white/6"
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

              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-ink">
                    Default Ask mode
                  </span>
                  <InfoHint
                    label="Default Ask mode details"
                    text="Fast runs Wave 1 (2 streams) + Wave 2 (+2 on split), capped at 4–6 LLM calls / 90s (Guard 1). Deep runs thorough voting."
                  />
                </div>
                <fieldset className="inline-flex items-center gap-0.5 rounded-lg border border-subtle-border bg-recessed/80 p-0.5">
                  <legend className="sr-only">Default ask mode</legend>
                  {modeOptions.map((opt) => {
                    const active = defaultMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDefaultMode(opt.value)}
                        className={`inline-flex cursor-pointer items-center justify-center rounded-md px-3 py-1 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          active
                            ? "bg-surface font-medium text-ink shadow-(--shadow-pill) dark:ring-1 dark:ring-white/6"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </fieldset>
              </div>
            </div>
          </section>

          {/* Section 2: Engine & Credentials */}
          <section aria-label="Engine and credentials">
            <p className="mb-1.5 px-0.5 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
              Engine &amp; Credentials
            </p>
            <div className="divide-y divide-subtle-border overflow-hidden rounded-xl border border-hairline bg-surface shadow-(--shadow-card)">
              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-ink">
                    Execution engine
                  </span>
                  <InfoHint
                    label="Execution engine details"
                    text="Server runs FastAPI + DuckDB 2.0 + SQLite. Browser Wasm runs DuckDB-Wasm + OPFS locally with zero backend required."
                  />
                </div>
                <fieldset className="inline-flex items-center gap-0.5 rounded-lg border border-subtle-border bg-recessed/80 p-0.5">
                  <legend className="sr-only">Execution engine</legend>
                  {(["server", "browser"] as const).map((m) => {
                    const active = engineMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={active}
                        onClick={() => void handleSelectEngine(m)}
                        className={`inline-flex cursor-pointer items-center justify-center gap-1 rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          active
                            ? "bg-surface font-medium text-ink shadow-(--shadow-pill) dark:ring-1 dark:ring-white/6"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        {m === "server" ? (
                          <PythonIcon className="size-3 shrink-0" />
                        ) : (
                          <DuckDbIcon className="size-3 shrink-0" />
                        )}
                        <span>
                          {m === "server" ? "Server" : "Browser Wasm"}
                        </span>
                      </button>
                    );
                  })}
                </fieldset>
              </div>

              {isBrowser && (
                <div className="space-y-2.5 px-4 py-3">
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
                    <fieldset className="inline-flex items-center gap-0.5 rounded-lg border border-subtle-border bg-recessed/80 p-0.5">
                      <legend className="sr-only">LLM provider preset</legend>
                      {(["gemini", "openrouter", "custom"] as const).map(
                        (p) => {
                          const active = draftPreset === p;
                          return (
                            <button
                              key={p}
                              type="button"
                              aria-pressed={active}
                              onClick={() => handleSelectPreset(p)}
                              className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] whitespace-nowrap transition-colors ${
                                active
                                  ? "bg-surface font-medium text-ink shadow-(--shadow-pill) dark:ring-1 dark:ring-white/6"
                                  : "text-ink-muted hover:text-ink"
                              }`}
                            >
                              {p === "gemini" && (
                                <GeminiMarkIcon className="size-2.5 shrink-0" />
                              )}
                              <span>{BYOK_PRESETS[p].label}</span>
                            </button>
                          );
                        },
                      )}
                    </fieldset>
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
                      className="h-8 rounded-lg border-subtle-border bg-recessed/65 font-mono text-xs focus:border-hairline focus:bg-surface"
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
                    className="h-8 rounded-lg border-subtle-border bg-recessed/65 font-mono text-xs focus:border-hairline focus:bg-surface"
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
                        className="h-8 rounded-lg border-subtle-border bg-recessed/65 pr-8 font-mono text-xs focus:border-hairline focus:bg-surface"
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
                      className="h-8 shrink-0 cursor-pointer rounded-md bg-cta px-3 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90"
                    >
                      {savedToast ? "Saved" : "Save"}
                    </button>
                    {byok.config.apiKey && (
                      <button
                        type="button"
                        onClick={handleClearByokKey}
                        className="h-8 shrink-0 cursor-pointer rounded-md border border-hairline px-2.5 text-xs text-ink-muted transition-colors hover:bg-recessed hover:text-ink"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Section 3: Runtime */}
          <section aria-label="Runtime">
            <p className="mb-1.5 px-0.5 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
              Runtime
            </p>
            <div className="divide-y divide-subtle-border overflow-hidden rounded-xl border border-hairline bg-surface shadow-(--shadow-card)">
              <div className="flex items-center justify-between gap-4 px-4 py-3">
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

              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <span className="text-xs font-medium text-ink">Model</span>
                <span className="max-w-56 truncate rounded-md border border-subtle-border bg-recessed/70 px-2 py-0.5 font-mono text-xs text-ink">
                  {isBrowser
                    ? byok.configured
                      ? byok.config.model
                      : "Not set (BYOK)"
                    : (modelDisplayName ?? "Not configured")}
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 px-4 py-3">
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

              <div className="flex items-center justify-between gap-4 px-4 py-3">
                <span className="text-xs font-medium text-ink">Workspaces</span>
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  {formatNumber(workspacesCount)} active
                </span>
              </div>
            </div>
          </section>
        </div>

        <div className="flex items-center justify-end border-t border-subtle-border bg-surface px-5 py-3">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg bg-cta px-4 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
