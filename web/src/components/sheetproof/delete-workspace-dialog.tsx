"use client";

import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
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
import { ApiError, deleteWorkspace } from "@/lib/api";

export function DeleteWorkspaceDialog({
  workspaceId,
  open,
  onOpenChange,
  onDeleted,
}: {
  workspaceId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: (workspaceId: string) => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (!workspaceId) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteWorkspace(workspaceId);
      onOpenChange(false);
      onDeleted(workspaceId);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.detail
          : "Không thể xóa sổ dữ liệu. Vui lòng thử lại.",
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
      <DialogContent className="border-hairline bg-surface p-5 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-ink">
            <AlertTriangle
              className="size-4 shrink-0 text-danger"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Xác nhận xóa sổ dữ liệu
          </DialogTitle>
          <DialogDescription className="text-ink-muted">
            Bạn sắp xóa vĩnh viễn sổ{" "}
            <span className="rounded bg-recessed px-1.5 py-0.5 font-mono text-xs font-semibold text-ink">
              {workspaceId ?? ""}
            </span>{" "}
            cùng toàn bộ{" "}
            <code className="font-mono text-xs text-ink">shop.duckdb</code>,{" "}
            <code className="font-mono text-xs text-ink">meta.json</code>,{" "}
            <code className="font-mono text-xs text-ink">traps.json</code> và{" "}
            <code className="font-mono text-xs text-ink">rulebook.md</code>.
            Thao tác này không thể hoàn tác.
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
            className="cursor-pointer bg-surface"
          >
            Hủy
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deleting}
            onClick={() => void handleConfirm()}
            className="cursor-pointer bg-danger text-danger-fg hover:bg-danger/90"
          >
            {deleting ? (
              <>
                <Loader2
                  className="size-4 animate-spin"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Đang xóa…
              </>
            ) : (
              <>
                <Trash2
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Xóa sổ này
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
