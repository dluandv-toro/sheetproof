import type { WorkspaceDetail } from "@/lib/types";

export type DuckDbLoadStage = "engine" | "data" | "traps";
export type DuckDbStageCallback = (stage: DuckDbLoadStage) => void;

export const DUCKDB_DEMO_STAGE_LABELS: Record<DuckDbLoadStage, string> = {
  engine: "Loading DuckDB-Wasm engine (first visit)…",
  data: "Loading demo retail ledger…",
  traps: "Scanning data traps…",
};

export const DUCKDB_UPLOAD_STAGE_LABELS: Record<DuckDbLoadStage, string> = {
  engine: "Loading DuckDB-Wasm engine (first visit)…",
  data: "Loading data into DuckDB-Wasm…",
  traps: "Scanning data traps…",
};

export async function loadDemoRetailWorkspaceLazy(
  onStage?: DuckDbStageCallback,
): Promise<WorkspaceDetail> {
  const mod = await import("./browser-adapter");
  return mod.loadDemoRetailWorkspace(onStage);
}
