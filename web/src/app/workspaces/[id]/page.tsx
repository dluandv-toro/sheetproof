import { Suspense } from "react";
import { WorkspaceAuditView } from "@/components/audit/workspace-audit-view";
import { WorkspaceShell } from "@/components/layout/workspace-shell";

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
          Loading workspace…
        </div>
      }
    >
      <WorkspacePageBody params={params} />
    </Suspense>
  );
}
