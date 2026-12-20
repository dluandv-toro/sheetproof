"use client";

import { AlertTriangle, Loader2, Lock, Table2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SqlPlayground } from "@/components/sheetproof/sql-playground";
import { WorkspaceTopbar } from "@/components/sheetproof/workspace-topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ApiError, getWorkspace } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { consumePlaygroundSqlHandoff } from "@/lib/sql-handoff";
import type { WorkspaceDetail } from "@/lib/types";

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function buildDefaultSql(ws: WorkspaceDetail): string {
  const firstTable = ws.meta.tables?.[0]?.name;
  if (!firstTable) return "SELECT 1 AS ok";
  return `SELECT *\nFROM ${quoteIdent(firstTable)}\nLIMIT 20;`;
}

function buildSqlSchema(ws: WorkspaceDetail): Record<string, string[]> {
  const schema: Record<string, string[]> = {};
  for (const tbl of ws.meta.tables ?? []) {
    schema[tbl.name] = (tbl.columns ?? []).map(([colName]) => colName);
  }
  for (const exclName of Object.keys(ws.meta.excluded_tables ?? {})) {
    schema[exclName] = [];
  }
  return schema;
}

export function WorkspaceSqlView({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const didConsumeHandoffRef = useRef(false);

  const [ws, setWs] = useState<WorkspaceDetail | null>(null);
  const [loadingWs, setLoadingWs] = useState(true);
  const [wsError, setWsError] = useState<string | null>(null);
  const [sql, setSql] = useState("");

  const loadWorkspace = useCallback(async () => {
    setLoadingWs(true);
    setWsError(null);
    try {
      const data = await getWorkspace(workspaceId);
      setWs(data);
      if (!didConsumeHandoffRef.current) {
        didConsumeHandoffRef.current = true;
        const querySql = searchParams.get("sql");
        const handoffSql = consumePlaygroundSqlHandoff(workspaceId);
        if (querySql?.trim()) {
          setSql(querySql);
          router.replace(`/workspaces/${encodeURIComponent(workspaceId)}/sql`, {
            scroll: false,
          });
        } else if (handoffSql) {
          setSql(handoffSql);
        } else {
          setSql(buildDefaultSql(data));
        }
      }
    } catch (err) {
      setWs(null);
      setWsError(
        err instanceof ApiError
          ? err.detail
          : `Không thể mở sổ dữ liệu ${workspaceId}.`,
      );
    } finally {
      setLoadingWs(false);
    }
  }, [router, searchParams, workspaceId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const sqlSchema = useMemo(() => (ws ? buildSqlSchema(ws) : {}), [ws]);
  const tableItems = useMemo(() => {
    if (!ws) return [];
    const main = (ws.meta.tables ?? []).map((t) => ({
      name: t.name,
      rows: t.rows ?? 0,
      excluded: false,
    }));
    const excluded = Object.entries(ws.meta.excluded_tables ?? {}).map(
      ([name, info]) => ({
        name,
        rows: info.rows ?? 0,
        excluded: true,
      }),
    );
    return [...main, ...excluded];
  }, [ws]);

  const totalRows = useMemo(
    () => (ws?.meta.tables ?? []).reduce((sum, t) => sum + (t.rows ?? 0), 0),
    [ws],
  );

  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col overflow-hidden bg-surface lg:h-dvh">
      <WorkspaceTopbar
        workspaceId={workspaceId}
        activeView="sql"
        subtitle={ws ? `${formatNumber(totalRows)} dòng` : null}
        semantic={ws?.semantic_layer}
        rightSlot={
          <span className="hidden items-center gap-1 text-xs text-ink-muted sm:inline-flex whitespace-nowrap">
            <Lock className="size-3" strokeWidth={1.75} aria-hidden="true" />
            DuckDB 2.0
          </span>
        }
      />

      {loadingWs && !ws ? (
        <div className="flex flex-1 items-center justify-center gap-2 p-8 text-sm text-ink-muted">
          <Loader2
            className="size-4 animate-spin"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          Đang mở SQL Playground ({workspaceId})…
        </div>
      ) : wsError || !ws ? (
        <div className="p-6">
          <Alert className="mx-auto max-w-2xl border-danger-border bg-danger-bg text-danger">
            <AlertTriangle
              className="size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <AlertTitle>
              Không mở được sổ{" "}
              <code className="font-mono text-sm">{workspaceId}</code>
            </AlertTitle>
            <AlertDescription className="text-danger/90">
              {wsError ?? "Không có dữ liệu trả về."}
            </AlertDescription>
          </Alert>
        </div>
      ) : (
        <>
          {/* Compact clickable table reference bar */}
          {tableItems.length > 0 && (
            <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-subtle-border bg-surface-subtle px-4 py-1.5 text-xs no-scrollbar">
              <span className="shrink-0 text-[11px] font-medium text-ink-muted uppercase tracking-wider">
                Bảng:
              </span>
              {tableItems.map((tbl) => (
                <button
                  key={tbl.name}
                  type="button"
                  onClick={() =>
                    setSql(`SELECT *\nFROM ${quoteIdent(tbl.name)}\nLIMIT 20;`)
                  }
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded px-2 py-0.5 font-mono text-[11px] transition-colors hover:bg-recessed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    tbl.excluded ? "text-warning" : "text-ink"
                  }`}
                  title={`Nạp câu SELECT mẫu cho ${tbl.name}`}
                >
                  <Table2
                    className="size-3 shrink-0 opacity-70"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span>{tbl.name}</span>
                  <span className="text-ink-muted tabular-nums">
                    ({formatNumber(tbl.rows)})
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Full-width Supabase-style SQL Playground */}
          <div className="min-h-0 flex-1 overflow-hidden">
            <SqlPlayground
              workspaceId={workspaceId}
              sqlValue={sql}
              onSqlChange={setSql}
              schema={sqlSchema}
              editorMinHeight="220px"
              fullWidthLayout
            />
          </div>
        </>
      )}
    </div>
  );
}
