"use client";

import {
  AlertTriangle,
  ArchiveX,
  Calendar,
  ChevronRight,
  Loader2,
  PanelLeft,
  Search,
  Table2,
  X,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SqlPlayground } from "@/components/sheetproof/sql-playground";
import { WorkspaceTopbar } from "@/components/sheetproof/workspace-topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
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

interface SidebarTableItem {
  name: string;
  rows: number;
  excluded: boolean;
  isCalendar: boolean;
  columns: Array<{ name: string; dtype: string }>;
}

export function WorkspaceSqlView({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const didConsumeHandoffRef = useRef(false);
  const insertSeqRef = useRef(0);

  const [ws, setWs] = useState<WorkspaceDetail | null>(null);
  const [loadingWs, setLoadingWs] = useState(true);
  const [wsError, setWsError] = useState<string | null>(null);
  const [sql, setSql] = useState("");
  const [insertRequest, setInsertRequest] = useState<{
    id: number;
    text: string;
  } | null>(null);

  const [schemaOpen, setSchemaOpen] = useState(true);
  const [mobileSchemaOpen, setMobileSchemaOpen] = useState(false);
  const [schemaFilter, setSchemaFilter] = useState("");
  const [expandedTables, setExpandedTables] = useState<Set<string>>(new Set());
  const [excludedGroupOpen, setExcludedGroupOpen] = useState(false);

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

  const { mainTables, excludedTables } = useMemo<{
    mainTables: SidebarTableItem[];
    excludedTables: SidebarTableItem[];
  }>(() => {
    if (!ws) return { mainTables: [], excludedTables: [] };
    const main = (ws.meta.tables ?? []).map((t) => ({
      name: t.name,
      rows: t.rows ?? 0,
      excluded: false,
      isCalendar: t.name === "calendar",
      columns: (t.columns ?? []).map(([name, dtype]) => ({ name, dtype })),
    }));
    const excluded = Object.entries(ws.meta.excluded_tables ?? {}).map(
      ([name, info]) => ({
        name,
        rows: info.rows ?? 0,
        excluded: true,
        isCalendar: false,
        columns: [],
      }),
    );
    return { mainTables: main, excludedTables: excluded };
  }, [ws]);

  const filterLower = schemaFilter.trim().toLowerCase();

  const filteredMain = useMemo(() => {
    if (!filterLower) return mainTables;
    return mainTables.filter(
      (t) =>
        t.name.toLowerCase().includes(filterLower) ||
        t.columns.some((c) => c.name.toLowerCase().includes(filterLower)),
    );
  }, [filterLower, mainTables]);

  const filteredExcluded = useMemo(() => {
    if (!filterLower) return excludedTables;
    return excludedTables.filter((t) =>
      t.name.toLowerCase().includes(filterLower),
    );
  }, [excludedTables, filterLower]);

  const totalRows = useMemo(
    () => (ws?.meta.tables ?? []).reduce((sum, t) => sum + (t.rows ?? 0), 0),
    [ws],
  );

  function toggleTableExpand(name: string) {
    setExpandedTables((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function handleInsertColumn(colName: string) {
    insertSeqRef.current += 1;
    setInsertRequest({ id: insertSeqRef.current, text: quoteIdent(colName) });
  }

  function handleSelectTable(tblName: string) {
    setSql(`SELECT *\nFROM ${quoteIdent(tblName)}\nLIMIT 20;`);
    setMobileSchemaOpen(false);
  }

  const mobileSchemaToggleBtn = (
    <div className="lg:hidden">
      <button
        type="button"
        aria-pressed={mobileSchemaOpen}
        aria-label="Mở cấu trúc bảng"
        onClick={() => setMobileSchemaOpen((prev) => !prev)}
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-ink-muted transition-colors hover:bg-recessed/70 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <PanelLeft className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
        <span className="hidden sm:inline">Cấu trúc bảng</span>
      </button>
    </div>
  );

  const renderSchemaSidebar = (showClose = false) => (
    <div className="flex h-full min-h-0 flex-col bg-surface-subtle">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-subtle-border px-3">
        <span className="truncate text-xs font-semibold text-ink">
          Cấu trúc bảng
        </span>
        {showClose ? (
          <button
            type="button"
            aria-label="Đóng cấu trúc bảng"
            onClick={() => setMobileSchemaOpen(false)}
            className="cursor-pointer rounded p-0.5 text-ink-muted hover:bg-recessed hover:text-ink"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="Thu gọn cấu trúc bảng"
                  aria-pressed={schemaOpen}
                  onClick={() => setSchemaOpen(false)}
                  className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <PanelLeft
                className="size-3.5"
                strokeWidth={1.7}
                aria-hidden="true"
              />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}>
              Thu gọn cấu trúc bảng
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* Filter input */}
      <div className="shrink-0 border-b border-subtle-border p-2">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-ink-muted/70"
            aria-hidden="true"
          />
          <input
            type="search"
            value={schemaFilter}
            onChange={(e) => setSchemaFilter(e.target.value)}
            placeholder="Tìm bảng, cột…"
            aria-label="Tìm bảng hoặc cột"
            className="h-7 w-full rounded-md border border-hairline bg-surface pr-2 pl-7 text-xs text-ink placeholder:text-ink-muted/70 focus:border-verified focus:outline-none"
          />
        </div>
      </div>

      {/* Scrollable schema tree */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2 text-xs">
        {/* Main tables group */}
        <div className="space-y-0.5">
          <div className="flex items-center justify-between px-1.5 py-1 text-[11px] font-medium text-ink-muted">
            <span>Bảng chính</span>
            <span className="font-mono tabular-nums">
              {formatNumber(filteredMain.length)}
            </span>
          </div>

          {filteredMain.length === 0 ? (
            <p className="px-2 py-2 text-[11px] text-ink-muted">
              Không khớp bảng nào.
            </p>
          ) : (
            filteredMain.map((tbl) => {
              const isExpanded =
                expandedTables.has(tbl.name) ||
                (Boolean(filterLower) &&
                  tbl.columns.some((c) =>
                    c.name.toLowerCase().includes(filterLower),
                  ));
              const visibleCols = filterLower
                ? tbl.columns.filter(
                    (c) =>
                      c.name.toLowerCase().includes(filterLower) ||
                      tbl.name.toLowerCase().includes(filterLower),
                  )
                : tbl.columns;

              return (
                <div key={tbl.name} className="space-y-0.5">
                  <div className="flex items-center gap-0.5 rounded-md hover:bg-recessed/70">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-label={`Mở cột của bảng ${tbl.name}`}
                      onClick={() => toggleTableExpand(tbl.name)}
                      className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-ink-muted hover:text-ink"
                    >
                      <ChevronRight
                        className={`size-3 transition-transform ${
                          isExpanded ? "rotate-90" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectTable(tbl.name)}
                      title={`Nạp SELECT * FROM ${quoteIdent(tbl.name)} LIMIT 20;`}
                      className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-1.5 py-1 pr-1.5 text-left"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {tbl.isCalendar ? (
                          <Calendar
                            className="size-3 shrink-0 text-info"
                            aria-hidden="true"
                          />
                        ) : (
                          <Table2
                            className="size-3 shrink-0 text-verified"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate font-mono text-[11px] font-medium text-ink">
                          {tbl.name}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-muted tabular-nums">
                        {formatNumber(tbl.rows)}
                      </span>
                    </button>
                  </div>

                  {isExpanded && visibleCols.length > 0 && (
                    <ul className="ml-4 space-y-0.5 border-l border-subtle-border pl-2">
                      {visibleCols.map((col) => (
                        <li key={col.name}>
                          <button
                            type="button"
                            onClick={() => handleInsertColumn(col.name)}
                            title={`Chèn ${quoteIdent(col.name)} vào editor`}
                            className="flex w-full cursor-pointer items-center justify-between gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[11px] text-ink-muted transition-colors hover:bg-recessed hover:text-ink"
                          >
                            <span className="truncate">{col.name}</span>
                            <span className="shrink-0 text-[9px] text-ink-muted/65">
                              {col.dtype.split("_")[0]}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Excluded tables group — collapsed by default */}
        {excludedTables.length > 0 && (
          <div className="space-y-0.5 border-t border-subtle-border pt-2">
            <button
              type="button"
              aria-expanded={excludedGroupOpen || Boolean(filterLower)}
              onClick={() => setExcludedGroupOpen((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between rounded px-1.5 py-1 text-[11px] font-medium text-ink-muted hover:bg-recessed/50 hover:text-ink"
            >
              <span className="flex items-center gap-1">
                <ChevronRight
                  className={`size-3 transition-transform ${
                    excludedGroupOpen || Boolean(filterLower) ? "rotate-90" : ""
                  }`}
                  aria-hidden="true"
                />
                <ArchiveX className="size-3 text-warning" aria-hidden="true" />
                <span>Dòng đã loại bỏ</span>
              </span>
              <span className="font-mono tabular-nums">
                {formatNumber(filteredExcluded.length)}
              </span>
            </button>

            {(excludedGroupOpen || Boolean(filterLower)) && (
              <ul className="space-y-0.5 pl-1">
                {filteredExcluded.map((tbl) => (
                  <li key={tbl.name}>
                    <button
                      type="button"
                      onClick={() => handleSelectTable(tbl.name)}
                      title={`Nạp SELECT * FROM ${quoteIdent(tbl.name)} LIMIT 20;`}
                      className="flex w-full cursor-pointer items-center justify-between gap-1.5 rounded px-1.5 py-1 text-left transition-colors hover:bg-recessed/70"
                    >
                      <span className="truncate font-mono text-[11px] text-warning">
                        {tbl.name.replace(/__excluded$/, "")}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-muted tabular-nums">
                        {formatNumber(tbl.rows)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col overflow-hidden bg-surface lg:h-dvh">
      <WorkspaceTopbar
        workspaceId={workspaceId}
        activeView="sql"
        subtitle={ws ? `${formatNumber(totalRows)} dòng` : null}
        semantic={ws?.semantic_layer}
        rightSlot={mobileSchemaToggleBtn}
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
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* Desktop collapsible Schema Sidebar aligned with its own left toggle */}
          {schemaOpen ? (
            <aside
              aria-label="Cấu trúc bảng dữ liệu"
              className="hidden w-56 shrink-0 border-r border-hairline lg:block"
            >
              {renderSchemaSidebar(false)}
            </aside>
          ) : (
            <div className="hidden w-10 shrink-0 flex-col items-center border-r border-hairline bg-surface-subtle pt-2 lg:flex">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label="Hiện cấu trúc bảng"
                      aria-pressed={schemaOpen}
                      onClick={() => setSchemaOpen(true)}
                      className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  }
                >
                  <PanelLeft
                    className="size-3.5"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={8}>
                  Hiện cấu trúc bảng
                </TooltipContent>
              </Tooltip>
            </div>
          )}

          {/* Mobile overlay Schema drawer */}
          {mobileSchemaOpen && (
            <div className="fixed inset-0 z-40 flex lg:hidden">
              <div className="h-full w-64 max-w-[82vw] border-r border-hairline bg-surface-subtle shadow-lg">
                {renderSchemaSidebar(true)}
              </div>
              <button
                type="button"
                aria-label="Đóng nền Schema"
                onClick={() => setMobileSchemaOpen(false)}
                className="flex-1 bg-ink/25"
              />
            </div>
          )}

          {/* Full-width Supabase-style SQL Playground */}
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
            <SqlPlayground
              workspaceId={workspaceId}
              sqlValue={sql}
              onSqlChange={setSql}
              schema={sqlSchema}
              insertRequest={insertRequest}
              editorMinHeight="220px"
              fullWidthLayout
            />
          </div>
        </div>
      )}
    </div>
  );
}
