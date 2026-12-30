import type { WorkspaceDetail } from "@/lib/types";

export type DuckDbLoadStage = "engine" | "data" | "traps";
export type DuckDbStageCallback = (stage: DuckDbLoadStage) => void;

export const DUCKDB_DEMO_STAGE_LABELS: Record<DuckDbLoadStage, string> = {
  engine: "Starting DuckDB…",
  data: "Loading demo…",
  traps: "Scanning traps…",
};

export const DUCKDB_UPLOAD_STAGE_LABELS: Record<DuckDbLoadStage, string> = {
  engine: "Starting DuckDB…",
  data: "Loading files…",
  traps: "Scanning traps…",
};

export async function loadDemoRetailWorkspaceLazy(
  onStage?: DuckDbStageCallback,
): Promise<WorkspaceDetail> {
  const mod = await import("./browser-adapter");
  return mod.loadDemoRetailWorkspace(onStage);
}
