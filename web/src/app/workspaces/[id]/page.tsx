import { Suspense } from "react";
import { WorkspaceAuditView } from "@/components/sheetproof/workspace-audit-view";
import { WorkspaceShell } from "@/components/sheetproof/workspace-shell";

async function WorkspacePageBody({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const workspaceId = decodeURIComponent(id);
  return (
    <WorkspaceShell activeWorkspaceId={workspaceId} fullBleed>
      <WorkspaceAuditView workspaceId={workspaceId} />
    </WorkspaceShell>
  );
}

export default function WorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas p-8 text-sm text-ink-muted">
          Đang tải sổ dữ liệu…
        </div>
      }
    >
      <WorkspacePageBody params={params} />
    </Suspense>
  );
}
