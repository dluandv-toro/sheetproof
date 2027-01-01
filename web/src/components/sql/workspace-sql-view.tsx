"use client";

import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArchiveX,
  Calendar,
  ChevronRight,
  Loader2,
  Search,
  Table2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { WorkspaceTopbar } from "@/components/layout/workspace-topbar";
import { PanelToggleIcon } from "@/components/shared/panel-toggle-icon";
import {
  SqlPlayground,
  type SqlTemplate,
} from "@/components/sql/sql-playground";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { useWorkspaceDetailQuery } from "@/lib/queries";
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
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { sql?: string };
  const didConsumeHandoffRef = useRef(false);
  const insertSeqRef = useRef(0);

  const wsQuery = useWorkspaceDetailQuery(workspaceId);
  const ws = wsQuery.data ?? null;
  const loadingWs = wsQuery.isPending;
  const wsError = wsQuery.error
    ? wsQuery.error instanceof ApiError
      ? wsQuery.error.detail
      : `Unable to open workspace ${workspaceId}.`
    : null;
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

  useEffect(() => {
    if (!ws || didConsumeHandoffRef.current) return;
    didConsumeHandoffRef.current = true;
    const querySql = search.sql;
    const handoffSql = consumePlaygroundSqlHandoff(workspaceId);
    if (querySql?.trim()) {
      setSql(querySql);
      void navigate({
        to: "/workspaces/$workspaceId/sql",
        params: { workspaceId },
        search: {},
        replace: true,
      });
    } else if (handoffSql) {
      setSql(handoffSql);
    } else {
      setSql(buildDefaultSql(ws));
    }
  }, [navigate, search.sql, workspaceId, ws]);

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

  const sqlTemplates = useMemo<SqlTemplate[]>(() => {
    if (!ws) return [];
    const list: SqlTemplate[] = [];
    const main = ws.meta.tables ?? [];
    if (main.length > 0) {
      const count = Math.min(main.length, 12);
      const unionCounts = main
        .slice(0, 12)
        .map(
          (t) =>
            `SELECT '${t.name.replaceAll("'", "''")}' AS table_name, COUNT(*) AS rows FROM ${quoteIdent(t.name)}`,
        )
        .join("\nUNION ALL\n");
      list.push({
        label: "Table row counts",
        description: `Count rows across ${count} main ${count === 1 ? "table" : "tables"}`,
        sql: `${unionCounts}\nORDER BY rows DESC;`,
      });
    }
    const statusTarget = main.find((t) =>
      (t.columns ?? []).some(([c]) => /tr[ạa]ng\s*th[áa]i|status/i.test(c)),
    );
    if (statusTarget) {
      const statusCol = (statusTarget.columns ?? []).find(([c]) =>
        /tr[ạa]ng\s*th[áa]i|status/i.test(c),
      )?.[0];
      if (statusCol) {
        list.push({
          label: "Accent-stripped status breakdown",
          description: `${statusTarget.name}.${statusCol}`,
          sql: `SELECT\n  replace(strip_accents(lower(${quoteIdent(statusCol)})), 'đ', 'd') AS normalized_status,\n  COUNT(*) AS rows\nFROM ${quoteIdent(statusTarget.name)}\nGROUP BY 1\nORDER BY 2 DESC;`,
        });
      }
    }
    const firstExcluded = Object.keys(ws.meta.excluded_tables ?? {})[0];
    if (firstExcluded) {
      list.push({
        label: "Inspect excluded rows",
        description: firstExcluded,
        sql: `SELECT *\nFROM ${quoteIdent(firstExcluded)}\nLIMIT 50;`,
      });
    }
    return list;
  }, [ws]);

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
        aria-label="Open schema sidebar"
        onClick={() => setMobileSchemaOpen((prev) => !prev)}
        className="group/panel inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-ink-muted transition-colors hover:bg-recessed/70 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <PanelToggleIcon side="left" open={mobileSchemaOpen} />
        <span className="hidden sm:inline">Schema</span>
      </button>
    </div>
  );

  const renderSchemaSidebar = (showClose = false) => (
    <div className="flex h-full min-h-0 flex-col bg-surface-subtle">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-subtle-border px-3">
        <span className="truncate text-xs font-semibold text-ink">Schema</span>
        {showClose ? (
          <button
            type="button"
            aria-label="Close schema sidebar"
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
                  aria-label="Collapse schema sidebar"
                  aria-pressed={schemaOpen}
                  onClick={() => setSchemaOpen(false)}
                  className="group/panel inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              <PanelToggleIcon side="left" open={true} />
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}>
              Collapse schema
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* Filter input */}
      <div className="shrink-0 border-b border-subtle-border p-2">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-ink-subtle"
            aria-hidden="true"
          />
          <input
            type="search"
            value={schemaFilter}
            onChange={(e) => setSchemaFilter(e.target.value)}
            placeholder="Filter tables, columns…"
            aria-label="Filter tables or columns"
            className="h-7 w-full rounded-lg border border-transparent bg-recessed/80 pr-2 pl-7 text-xs text-ink placeholder:text-ink-subtle transition-colors focus:border-hairline focus:bg-surface focus:outline-none"
          />
        </div>
      </div>

      {/* Scrollable schema tree */}
      <div className="chat-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-2 text-xs">
        <div className="space-y-0.5">
          <div className="flex items-center justify-between px-1.5 py-1 text-[11px] font-medium text-ink-muted">
            <span>Main tables</span>
            <span className="font-mono tabular-nums">
              {formatNumber(filteredMain.length)}
            </span>
          </div>

          {filteredMain.length === 0 ? (
            <p className="px-2 py-2 text-[11px] text-ink-muted">
              No matching tables.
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
                      aria-label={`Toggle columns for ${tbl.name}`}
                      onClick={() => toggleTableExpand(tbl.name)}
                      className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                      title={`Load SELECT * FROM ${quoteIdent(tbl.name)} LIMIT 20;`}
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
                            title={`Insert ${quoteIdent(col.name)} into editor`}
                            className="flex w-full cursor-pointer items-center justify-between gap-1.5 rounded px-1.5 py-0.5 text-left font-mono text-[11px] text-ink-muted transition-colors hover:bg-recessed hover:text-ink"
                          >
                            <span className="truncate">{col.name}</span>
                            <span className="shrink-0 text-[9px] text-ink-subtle">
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
                    excludedGroupOpen || filterLower ? "rotate-90" : ""
                  }`}
                  aria-hidden="true"
                />
                <ArchiveX className="size-3 text-warning" aria-hidden="true" />
                <span>Excluded rows</span>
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
                      title={`Load SELECT * FROM ${quoteIdent(tbl.name)} LIMIT 20;`}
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
        subtitle={ws ? `${formatNumber(totalRows)} rows` : null}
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
          Opening SQL Playground ({workspaceId})…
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
              Unable to open{" "}
              <code className="font-mono text-sm">{workspaceId}</code>
            </AlertTitle>
            <AlertDescription className="text-danger/90">
              {wsError ?? "No workspace metadata returned."}
            </AlertDescription>
          </Alert>
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* Desktop collapsible Schema Sidebar aligned with its own left toggle */}
          {schemaOpen ? (
            <aside
              aria-label="Database schema"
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
                      aria-label="Show schema sidebar"
                      aria-pressed={schemaOpen}
                      onClick={() => setSchemaOpen(true)}
                      className="group/panel inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  }
                >
                  <PanelToggleIcon side="left" open={false} />
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={8}>
                  Show schema
                </TooltipContent>
              </Tooltip>
            </div>
          )}

          {/* Accessible mobile Schema drawer (focus trap + Esc) */}
          <Dialog open={mobileSchemaOpen} onOpenChange={setMobileSchemaOpen}>
            <DialogContent
              showCloseButton={false}
              className="top-0 left-0 flex h-full w-64 max-w-[82vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-r border-hairline bg-surface-subtle p-0 sm:max-w-xs lg:hidden"
            >
              <DialogTitle className="sr-only">Database schema</DialogTitle>
              {renderSchemaSidebar(true)}
            </DialogContent>
          </Dialog>

          {/* Full-width SQL Playground */}
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
            <SqlPlayground
              workspaceId={workspaceId}
              sqlValue={sql}
              onSqlChange={setSql}
              schema={sqlSchema}
              templates={sqlTemplates}
              insertRequest={insertRequest}
              onInsertColumn={handleInsertColumn}
              editorMinHeight="220px"
              fullWidthLayout
            />
          </div>
        </div>
      )}
    </div>
  );
}
