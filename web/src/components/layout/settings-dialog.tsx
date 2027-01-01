"use client";

import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  Cpu,
  Eye,
  EyeOff,
  Monitor,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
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
import { SegmentedControl } from "@/components/shared/segmented-control";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatNumber } from "@/lib/format";
import { useDefaultAskMode } from "@/lib/preferences";
import { type ThemePreference, useThemePreference } from "@/lib/theme";
import type { HealthResponse, InferenceMode } from "@/lib/types";

export type SettingsTab = "general" | "engine" | "system";

const NAV_ITEMS: Array<{
  id: SettingsTab;
  label: string;
  Icon: typeof SlidersHorizontal;
}> = [
  { id: "general", label: "General", Icon: SlidersHorizontal },
  { id: "engine", label: "Engine & AI", Icon: Cpu },
  { id: "system", label: "System", Icon: Activity },
];

export function SettingsDialog({
  open,
  onOpenChange,
  initialTab = "general",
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
  initialTab?: SettingsTab;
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

  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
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
    setActiveTab(initialTab);
    setDraftPreset(byok.config.preset);
    setDraftBaseUrl(byok.config.baseUrl);
    setDraftModel(byok.config.model);
    setDraftKey(byok.config.apiKey);
    setSavedToast(false);
  }, [byok.config, initialTab, open]);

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
      <DialogContent className="max-w-2xl gap-0 overflow-hidden border-hairline p-0 sm:max-w-2xl dark:ring-1 dark:ring-white/6">
        <div className="flex max-h-[85vh] flex-col sm:h-115 sm:flex-row">
          {/* Left Navigation Rail */}
          <div className="shrink-0 border-b border-subtle-border bg-sidebar p-3 sm:flex sm:w-46 sm:flex-col sm:border-r sm:border-b-0 sm:p-3.5">
            <div className="mb-2.5 px-2 pt-0.5 pr-10 sm:mb-4 sm:pr-2">
              <DialogTitle className="font-serif text-lg font-medium tracking-[-0.015em] text-ink">
                Settings
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-[11px] text-ink-muted">
                Workbench preferences
              </DialogDescription>
            </div>

            <div
              role="tablist"
              aria-label="Settings sections"
              aria-orientation="vertical"
              className="flex gap-1 overflow-x-auto sm:flex-col sm:overflow-x-visible"
            >
              {NAV_ITEMS.map(({ id, label, Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    id={`settings-tab-${id}`}
                    aria-selected={active}
                    aria-controls={`settings-panel-${id}`}
                    onClick={() => setActiveTab(id)}
                    className={`flex shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? "bg-recessed font-medium text-ink"
                        : "text-ink-muted hover:bg-recessed/60 hover:text-ink"
                    }`}
                  >
                    <Icon
                      className={`size-3.5 shrink-0 ${
                        active ? "text-brand-accent" : "text-ink-muted"
                      }`}
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                    <span className="whitespace-nowrap">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Content Pane — footerless, changes apply immediately */}
          <div className="chat-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto bg-popover p-5 sm:p-6 sm:pr-12">
            {activeTab === "general" && (
              <div
                role="tabpanel"
                id="settings-panel-general"
                aria-labelledby="settings-tab-general"
                className="space-y-5"
              >
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-ink">General</h2>
                  <p className="text-xs text-ink-muted">
                    Theme and default verification depth. Changes apply
                    immediately.
                  </p>
                </div>

                <div className="divide-y divide-subtle-border border-t border-subtle-border">
                  <div className="flex flex-wrap items-center justify-between gap-4 py-4">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium text-ink">Appearance</p>
                      <p className="text-[11.5px] text-ink-muted">
                        Match your system or lock light or dark mode.
                      </p>
                    </div>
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

                  <div className="flex flex-wrap items-center justify-between gap-4 py-4">
                    <div className="min-w-0 max-w-65 space-y-0.5">
                      <p className="text-xs font-medium text-ink">
                        Default Ask mode
                      </p>
                      <p className="text-[11.5px] leading-relaxed text-ink-muted">
                        Fast runs 2+2 waves (cap 6 calls / 90s); Deep runs
                        thorough 8+4 voting.
                      </p>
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
            )}

            {activeTab === "engine" && (
              <div
                role="tabpanel"
                id="settings-panel-engine"
                aria-labelledby="settings-tab-engine"
                className="space-y-5"
              >
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-ink">
                    Engine &amp; AI
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Choose where DuckDB executes and configure optional browser
                    LLM keys.
                  </p>
                </div>

                <div className="divide-y divide-subtle-border border-t border-subtle-border">
                  <div className="flex flex-wrap items-center justify-between gap-4 py-4">
                    <div className="min-w-0 max-w-60 space-y-0.5">
                      <p className="text-xs font-medium text-ink">
                        Execution engine
                      </p>
                      <p className="text-[11.5px] leading-relaxed text-ink-muted">
                        Server (FastAPI + DuckDB 2.0) or Browser Wasm (local
                        OPFS).
                      </p>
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

                  {isBrowser ? (
                    <div className="space-y-3 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium text-ink">BYOK LLM</p>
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
                            aria-label={
                              showKey ? "Hide API key" : "Show API key"
                            }
                            onClick={() => setShowKey((prev) => !prev)}
                            className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-ink-muted hover:text-ink"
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

                      <p className="text-[11px] leading-relaxed text-ink-muted">
                        Your API key stays in this tab&apos;s{" "}
                        <code className="font-mono text-[10.5px] text-ink">
                          sessionStorage
                        </code>{" "}
                        (cleared when the tab closes). Questions, schema/sample
                        labels, and up to 3 recent follow-up turns are sent
                        directly to your provider; raw spreadsheet rows stay
                        local in DuckDB-Wasm.
                      </p>
                    </div>
                  ) : (
                    <div className="py-4">
                      <p className="text-[11.5px] leading-relaxed text-ink-muted">
                        Server mode reads{" "}
                        <code className="font-mono text-[11px] text-ink">
                          OPENAI_BASE_URL
                        </code>
                        ,{" "}
                        <code className="font-mono text-[11px] text-ink">
                          OPENAI_API_KEY
                        </code>
                        , and{" "}
                        <code className="font-mono text-[11px] text-ink">
                          MODEL_NAME
                        </code>{" "}
                        from your backend{" "}
                        <code className="font-mono text-[11px] text-ink">
                          .env
                        </code>{" "}
                        file.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === "system" && (
              <div
                role="tabpanel"
                id="settings-panel-system"
                aria-labelledby="settings-tab-system"
                className="space-y-5"
              >
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-ink">
                    System &amp; Health
                  </h2>
                  <p className="text-xs text-ink-muted">
                    Active runtime status, SQL sandbox guardrails, and
                    workspaces.
                  </p>
                </div>

                <div className="divide-y divide-subtle-border border-t border-subtle-border">
                  <div className="flex items-center justify-between gap-4 py-3.5">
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

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <span className="text-xs font-medium text-ink">Model</span>
                    <span className="max-w-56 truncate rounded-md border border-subtle-border bg-recessed/70 px-2 py-0.5 font-mono text-xs text-ink">
                      {isBrowser
                        ? byok.configured
                          ? byok.config.model
                          : "Not set (BYOK)"
                        : (modelDisplayName ?? "Not configured")}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <span className="text-xs font-medium text-ink">
                      SQL engine
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-verified">
                      <DuckDbIcon className="size-3.5 shrink-0" />
                      <span>{sqlEngineLabel}</span>
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-4 py-3.5">
                    <span className="text-xs font-medium text-ink">
                      Safety guardrails
                    </span>
                    <span className="text-right font-mono text-[11px] leading-relaxed text-ink-muted">
                      Guard 1: 6 calls / 90s
                      <br />
                      Guard 2: fail-closed read-only SQL
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-4 py-3.5">
                    <span className="text-xs font-medium text-ink">
                      Workspaces
                    </span>
                    <span className="font-mono text-xs text-ink-muted tabular-nums">
                      {formatNumber(workspacesCount)} active
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
