"use client";

import { Loader2, Pencil } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useExecutionAdapter } from "@/adapters/context";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";
import type { WorkspaceSummary } from "@/lib/types";

export function RenameWorkspaceDialog({
  workspace,
  open,
  onOpenChange,
  onRenamed,
}: {
  workspace: WorkspaceSummary | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRenamed: (updated: WorkspaceSummary) => void;
}) {
  const adapter = useExecutionAdapter();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && workspace) {
      setName(workspace.display_name?.trim() || workspace.workspace_id);
      setError(null);
    }
  }, [open, workspace]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!workspace || saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Display name cannot be empty.");
      return;
    }
    if (trimmed.length > 80) {
      setError("Display name must be 80 characters or fewer.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await adapter.renameWorkspace(
        workspace.workspace_id,
        trimmed,
      );
      onOpenChange(false);
      onRenamed(updated);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Failed to rename workspace. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!saving) {
          if (!nextOpen) setError(null);
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="gap-0 overflow-hidden border-hairline p-0 sm:max-w-md">
        <form onSubmit={(e) => void handleSubmit(e)}>
          <DialogHeader className="border-b border-subtle-border px-5 py-3.5">
            <DialogTitle className="flex items-center gap-2 font-serif text-lg font-medium tracking-[-0.015em] text-ink">
              <Pencil
                className="size-4 shrink-0 text-brand-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Rename workspace
            </DialogTitle>
            <DialogDescription className="text-xs text-ink-muted">
              Update the label shown in the sidebar and headers. The folder,
              URL, and database ID remain unchanged.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 px-5 py-4">
            <div className="space-y-1.5">
              <label
                htmlFor="rename-workspace-input"
                className="block text-xs font-medium text-ink"
              >
                Display name
              </label>
              <input
                id="rename-workspace-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                disabled={saving}
                autoFocus
                placeholder="e.g. Q2 Retail Ledger"
                className="h-9 w-full rounded-lg border border-hairline bg-surface-subtle px-3 text-sm text-ink placeholder:text-ink-subtle transition-colors focus:border-brand-accent/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ring/20"
              />
              {workspace && (
                <p className="font-mono text-[11px] text-ink-muted">
                  ID: {workspace.workspace_id}
                </p>
              )}
            </div>

            {error && (
              <Alert className="border-danger-border bg-danger-bg text-danger">
                <AlertDescription className="text-xs text-danger">
                  {error}
                </AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 rounded-none border-t border-subtle-border bg-surface-subtle px-5 py-3">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
              className="cursor-pointer rounded-full bg-surface text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || !name.trim()}
              className="cursor-pointer rounded-full bg-cta text-xs text-cta-fg hover:bg-cta/90"
            >
              {saving ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Saving…
                </>
              ) : (
                "Save name"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
