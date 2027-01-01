"use client";

import { ArrowRight, HardDrive, KeyRound, RotateCcw } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { useByokConfig } from "@/adapters/browser/byok-config";
import { useExecutionMode } from "@/adapters/context";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatNumber } from "@/lib/format";
import {
  getProfileInitials,
  resetUiPreferences,
  useLocalProfile,
} from "@/lib/profile";

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  return mb < 0.1 ? "<0.1 MB" : `${mb.toFixed(1)} MB`;
}

export function AccountDialog({
  open,
  onOpenChange,
  workspacesCount,
  onOpenEngineSettings,
  onNotify,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspacesCount: number;
  onOpenEngineSettings: () => void;
  onNotify?: (message: string) => void;
}) {
  const baseId = useId();
  const { mode: engineMode } = useExecutionMode();
  const isBrowser = engineMode === "browser";
  const { profile, updateProfile } = useLocalProfile();
  const byok = useByokConfig();

  const [draftName, setDraftName] = useState(profile.displayName);
  const [draftRole, setDraftRole] = useState(profile.role);
  const [saved, setSaved] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [storageUsageText, setStorageUsageText] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraftName(profile.displayName);
    setDraftRole(profile.role);
    setSaved(false);
    setResetDone(false);

    if (!isBrowser || typeof navigator === "undefined" || !navigator.storage) {
      setStorageUsageText(null);
      return;
    }
    let cancelled = false;
    navigator.storage
      .estimate?.()
      .then((est) => {
        if (cancelled) return;
        if (typeof est.usage === "number") {
          const quotaText =
            typeof est.quota === "number" && est.quota > 0
              ? ` / ${formatMb(est.quota)}`
              : "";
          setStorageUsageText(`${formatMb(est.usage)}${quotaText}`);
        }
      })
      .catch(() => {
        if (!cancelled) setStorageUsageText(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isBrowser, open, profile.displayName, profile.role]);

  function handleSave(e: FormEvent) {
    e.preventDefault();
    const updated = updateProfile({
      displayName: draftName,
      role: draftRole,
    });
    setDraftName(updated.displayName);
    setDraftRole(updated.role);
    setSaved(true);
    onNotify?.(`Updated local profile name to ${updated.displayName}.`);
    window.setTimeout(() => setSaved(false), 1800);
  }

  function handleResetPrefs() {
    resetUiPreferences();
    setResetDone(true);
    onNotify?.("Reset UI layout preferences. Reload to apply defaults.");
    window.setTimeout(() => setResetDone(false), 2400);
  }

  const initials = getProfileInitials(draftName || profile.displayName);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-0 overflow-hidden border-hairline p-0 sm:max-w-md dark:ring-1 dark:ring-white/6">
        {/* Header with avatar & honest local badge */}
        <div className="flex items-center gap-3.5 border-b border-subtle-border px-5 py-4 pr-12">
          <div
            aria-hidden="true"
            className="flex size-11 shrink-0 items-center justify-center rounded-full border border-brand-accent/30 bg-brand-accent/12 text-sm font-semibold text-brand-accent"
          >
            {initials}
          </div>
          <div className="min-w-0">
            <DialogTitle className="truncate font-serif text-lg font-medium tracking-[-0.015em] text-ink">
              {profile.displayName}
            </DialogTitle>
            <DialogDescription className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <span
                  className="size-1.5 rounded-full bg-verified"
                  aria-hidden="true"
                />
                {isBrowser
                  ? "Browser Wasm · Local Profile"
                  : "Server · Local Profile"}
              </span>
              {profile.role && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{profile.role}</span>
                </>
              )}
            </DialogDescription>
          </div>
        </div>

        <div className="divide-y divide-subtle-border px-5">
          {/* Display Profile Form */}
          <form onSubmit={handleSave} className="space-y-3 py-4">
            <p className="font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
              Display profile
            </p>
            <div className="space-y-2.5">
              <div className="space-y-1">
                <label
                  htmlFor={`${baseId}-display-name`}
                  className="block text-xs font-medium text-ink"
                >
                  Display name
                </label>
                <Input
                  id={`${baseId}-display-name`}
                  type="text"
                  value={draftName}
                  onChange={(e) => {
                    setDraftName(e.target.value);
                    setSaved(false);
                  }}
                  maxLength={64}
                  placeholder="Your name"
                  className="h-8 rounded-lg border-hairline bg-surface-subtle text-xs focus:border-brand-accent/60 focus:bg-surface"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor={`${baseId}-role`}
                  className="block text-xs font-medium text-ink"
                >
                  Role{" "}
                  <span className="font-normal text-ink-subtle">
                    (optional)
                  </span>
                </label>
                <Input
                  id={`${baseId}-role`}
                  type="text"
                  value={draftRole}
                  onChange={(e) => {
                    setDraftRole(e.target.value);
                    setSaved(false);
                  }}
                  maxLength={80}
                  placeholder="e.g. Store Owner, Data Analyst"
                  className="h-8 rounded-lg border-hairline bg-surface-subtle text-xs focus:border-brand-accent/60 focus:bg-surface"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] text-ink-muted">
                Stored only in this browser.
              </span>
              <button
                type="submit"
                className="h-8 shrink-0 cursor-pointer rounded-full bg-cta px-4 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {saved ? "Saved" : "Save profile"}
              </button>
            </div>
          </form>

          {/* Local Session & Storage */}
          <div className="space-y-2.5 py-4">
            <p className="font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase">
              Local session &amp; storage
            </p>

            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 text-ink-muted">
                <HardDrive className="size-3.5 shrink-0" aria-hidden="true" />
                Workspaces &amp; storage
              </span>
              <span className="font-mono text-[11.5px] text-ink tabular-nums">
                {formatNumber(workspacesCount)} active
                {isBrowser && storageUsageText ? ` · ${storageUsageText}` : ""}
              </span>
            </div>

            {isBrowser && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 text-ink-muted">
                  <KeyRound className="size-3.5 shrink-0" aria-hidden="true" />
                  BYOK session key
                </span>
                {byok.config.apiKey ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[11.5px] font-medium text-verified">
                      Active in this tab
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        byok.clearKey();
                        onNotify?.("Cleared BYOK session key.");
                      }}
                      className="cursor-pointer rounded-full border border-hairline bg-surface px-2.5 py-0.5 text-[11px] text-ink-muted transition-colors hover:bg-recessed hover:text-ink"
                    >
                      Clear
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenEngineSettings();
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium text-brand-accent hover:underline"
                  >
                    <span>Configure</span>
                    <ArrowRight className="size-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* UI Preferences Reset */}
          <div className="flex items-center justify-between gap-4 py-4">
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-medium text-ink">Reset UI layout</p>
              <p className="text-[11px] text-ink-muted">
                Restores sidebar, split widths &amp; theme. Keeps all
                workspaces.
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetPrefs}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-xs text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              <span>{resetDone ? "Reset" : "Reset"}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-subtle-border bg-surface-subtle px-5 py-3">
          <span className="text-[11px] text-ink-muted">
            Local-only · no cloud sign-in
          </span>
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onOpenEngineSettings();
            }}
            className="cursor-pointer text-xs font-medium text-brand-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Engine settings →
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
