import { Suspense } from "react";
import { WorkspaceShell } from "@/components/sheetproof/workspace-shell";
import { WorkspaceSqlView } from "@/components/sheetproof/workspace-sql-view";

async function WorkspaceSqlBody({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const workspaceId = decodeURIComponent(id);
  return (
    <WorkspaceShell activeWorkspaceId={workspaceId} fullBleed viewportLocked>
      <WorkspaceSqlView workspaceId={workspaceId} />
    </WorkspaceShell>
  );
}

export default function WorkspaceSqlPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas p-8 text-sm text-ink-muted">
          Đang tải SQL Playground…
        </div>
      }
    >
      <WorkspaceSqlBody params={params} />
    </Suspense>
  );
}
