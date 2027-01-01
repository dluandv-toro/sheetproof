"use client";

import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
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

export function DeleteWorkspaceDialog({
  workspaceId,
  displayName,
  open,
  onOpenChange,
  onDeleted,
}: {
  workspaceId: string | null;
  displayName?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: (workspaceId: string) => void;
}) {
  const adapter = useExecutionAdapter();
  const isBrowserMode = adapter.mode === "browser";
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmedDisplay = displayName?.trim() || "";
  const showDisplay = Boolean(trimmedDisplay && trimmedDisplay !== workspaceId);

  async function handleConfirm() {
    if (!workspaceId) return;
    setDeleting(true);
    setError(null);
    try {
      await adapter.deleteWorkspace(workspaceId);
      onOpenChange(false);
      onDeleted(workspaceId);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Failed to delete workspace. Please try again.",
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!deleting) {
          if (!nextOpen) setError(null);
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="border-hairline p-5 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-serif text-lg font-medium text-ink">
            <AlertTriangle
              className="size-4 shrink-0 text-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Delete workspace
          </DialogTitle>
          <DialogDescription className="text-ink-muted">
            You are about to permanently delete{" "}
            {showDisplay ? (
              <>
                <span className="font-medium text-ink">{trimmedDisplay}</span>{" "}
                <span className="rounded bg-recessed px-1.5 py-0.5 font-mono text-xs text-ink">
                  {workspaceId ?? ""}
                </span>
              </>
            ) : (
              <span className="rounded bg-recessed px-1.5 py-0.5 font-mono text-xs font-semibold text-ink">
                {workspaceId ?? ""}
              </span>
            )}{" "}
            {isBrowserMode ? (
              <>
                along with its local DuckDB-Wasm database, trap audit metadata,
                rulebook, and chat threads stored in this browser.
              </>
            ) : (
              <>
                along with its{" "}
                <code className="font-mono text-xs text-ink">shop.duckdb</code>,{" "}
                <code className="font-mono text-xs text-ink">meta.json</code>,{" "}
                <code className="font-mono text-xs text-ink">traps.json</code>,
                and{" "}
                <code className="font-mono text-xs text-ink">rulebook.md</code>.
              </>
            )}{" "}
            This action cannot be undone.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert className="border-danger-border bg-danger-bg text-danger">
            <AlertDescription className="text-danger">{error}</AlertDescription>
          </Alert>
        )}

        <DialogFooter className="-mx-5 -mb-5 border-t border-hairline bg-recessed/50 px-5 py-3">
          <Button
            type="button"
            variant="outline"
            disabled={deleting}
            onClick={() => onOpenChange(false)}
            className="cursor-pointer rounded-full bg-surface"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deleting}
            onClick={() => void handleConfirm()}
            className="cursor-pointer rounded-full bg-danger text-danger-fg hover:bg-danger/90"
          >
            {deleting ? (
              <>
                <Loader2
                  className="size-4 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Deleting…
              </>
            ) : (
              <>
                <Trash2
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Delete workspace
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
