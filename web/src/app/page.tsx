import { WorkspaceHome } from "@/components/home/workspace-home";
import { WorkspaceShell } from "@/components/layout/workspace-shell";

export default function HomePage() {
  return (
    <WorkspaceShell fullBleed viewportLocked>
      <WorkspaceHome />
    </WorkspaceShell>
  );
}
