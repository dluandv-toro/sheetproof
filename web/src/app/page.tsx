import { WorkspaceHome } from "@/components/sheetproof/workspace-home";
import { WorkspaceShell } from "@/components/sheetproof/workspace-shell";

export default function HomePage() {
  return (
    <WorkspaceShell fullBleed viewportLocked>
      <WorkspaceHome />
    </WorkspaceShell>
  );
}
