import { Suspense } from "react";
import { QaWorkbench } from "@/components/sheetproof/qa-workbench";
import { WorkspaceShell } from "@/components/sheetproof/workspace-shell";

async function WorkspaceAskBody({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const workspaceId = decodeURIComponent(id);
  return (
    <WorkspaceShell activeWorkspaceId={workspaceId} fullBleed viewportLocked>
      <QaWorkbench workspaceId={workspaceId} />
    </WorkspaceShell>
  );
}

export default function WorkspaceAskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-canvas p-8 text-sm text-ink-muted">
          Đang tải bàn hỏi đáp &amp; bằng chứng…
        </div>
      }
    >
      <WorkspaceAskBody params={params} />
    </Suspense>
  );
}
