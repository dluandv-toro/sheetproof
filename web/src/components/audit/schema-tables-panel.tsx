"use client";

import {
  AlertTriangle,
  ArchiveX,
  ArrowUpRight,
  Calendar,
  ChevronDown,
  Hash,
  LayoutGrid,
  Minus,
  Plus,
  Rows3,
  Search,
  Table2,
  Type,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { formatNumber } from "@/lib/format";
import { EXCLUDED_REASON_EN, quoteSqlIdent } from "@/lib/traps";
import type { ColumnProfileTuple, WorkspaceMeta } from "@/lib/types";

const UNION_SOURCE_RE = /^UNION of \d+ tables?:\s*(.+)$/i;
const SCHEMA_LAYOUT_STORAGE_KEY = "sheetproof:schema-layout";

function parseUnionSources(source: string): string[] | null {
  const match = UNION_SOURCE_RE.exec(source.trim());
  if (!match) return null;
  const parts = match[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length >= 2 ? parts : null;
}

function ColumnKindIcon({ dtype }: { dtype: string }) {
  const upper = dtype.toUpperCase();
  if (
    /DOUBLE|FLOAT|DECIMAL|NUMERIC|INT|BIGINT|HUGEINT|SMALLINT|TINYINT/.test(
      upper,
    )
  ) {
    return (
      <Hash
        className="size-3 shrink-0 text-ink-subtle"
        strokeWidth={1.7}
        aria-hidden="true"
      />
    );
  }
  if (/TIMESTAMP|DATE|TIME|INTERVAL/.test(upper)) {
    return (
      <Calendar
        className="size-3 shrink-0 text-ink-subtle"
        strokeWidth={1.7}
        aria-hidden="true"
      />
    );
  }
  return (
    <Type
      className="size-3 shrink-0 text-ink-subtle"
      strokeWidth={1.7}
      aria-hidden="true"
    />
  );
}

function DtypeBadge({ dtype }: { dtype: string }) {
  const upper = dtype.toUpperCase();
  let tone = "border-hairline bg-recessed/70 text-ink-muted";
  if (
    /DOUBLE|FLOAT|DECIMAL|NUMERIC|INT|BIGINT|HUGEINT|SMALLINT|TINYINT/.test(
      upper,
    )
  ) {
    tone = "border-warning-border/80 bg-warning-bg/65 text-warning";
  } else if (/TIMESTAMP|DATE|TIME|INTERVAL/.test(upper)) {
    tone = "border-brand-accent-border/80 bg-warm-tint/70 text-brand-accent";
  } else if (/VARCHAR|CHAR|TEXT|STRING|BOOL/.test(upper)) {
    tone = "border-verified-border/80 bg-verified-bg/65 text-verified";
  }
  return (
    <span
      className={`inline-block rounded-md border px-1.5 py-0.5 font-mono text-[10px] leading-none whitespace-nowrap ${tone}`}
    >
      {dtype}
    </span>
  );
}

function ColumnRowsTable({
  columns,
  ariaLabel,
  tableRows = 0,
  muted = false,
  wideSamples = false,
}: {
  columns: ColumnProfileTuple[];
  ariaLabel: string;
  tableRows?: number;
  muted?: boolean;
  wideSamples?: boolean;
}) {
  return (
    <section
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide schema tables
      tabIndex={0}
      aria-label={ariaLabel}
      className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="bg-surface-subtle">
          <tr>
            <th className="border-b border-subtle-border px-3 py-2 text-left text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
              Column
            </th>
            <th className="border-b border-subtle-border px-2.5 py-2 text-left text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
              Type
            </th>
            <th className="border-b border-subtle-border px-2.5 py-2 text-right text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
              Dist.
            </th>
            <th className="border-b border-subtle-border px-3 py-2 text-left text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
              Sample values
            </th>
          </tr>
        </thead>
        <tbody>
          {columns.map(([colName, dtype, distinct, samples]) => (
            <tr key={colName} className="hover:bg-recessed/25">
              <td
                className={`border-b border-subtle-border px-3 py-2 font-mono text-xs whitespace-nowrap ${
                  muted ? "text-ink-muted" : "font-medium text-ink"
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ColumnKindIcon dtype={dtype} />
                  <span>{colName}</span>
                </span>
              </td>
              <td className="border-b border-subtle-border px-2.5 py-2 whitespace-nowrap">
                <DtypeBadge dtype={dtype} />
              </td>
              <td className="border-b border-subtle-border px-2.5 py-2 text-right font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap">
                <div className="inline-flex items-center justify-end gap-1.5">
                  <span>
                    {distinct !== null ? formatNumber(distinct) : "—"}
                  </span>
                  {distinct !== null && tableRows > 0 && (
                    <span
                      aria-hidden="true"
                      className="hidden h-1 w-6 overflow-hidden rounded-full bg-recessed sm:inline-block"
                    >
                      <span
                        className="block h-full rounded-full bg-verified/65"
                        style={{
                          width: `${Math.max(6, Math.min(100, (distinct / tableRows) * 100))}%`,
                        }}
                      />
                    </span>
                  )}
                </div>
              </td>
              <td
                className={`truncate border-b border-subtle-border px-3 py-2 font-mono text-[11px] text-ink-muted ${
                  wideSamples ? "max-w-130" : "max-w-57.5"
                }`}
              >
                {Array.isArray(samples) && samples.length > 0
                  ? samples.slice(0, 4).join(" · ")
                  : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function SchemaTablesPanel({
  meta,
  onInspectSql,
}: {
  meta: WorkspaceMeta;
  onInspectSql?: (sql: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"main" | "excluded">("main");
  const [layout, setLayout] = useState<"grid" | "list">("grid");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SCHEMA_LAYOUT_STORAGE_KEY);
      if (saved === "list" || saved === "grid") {
        setLayout(saved);
      }
    } catch {
      // Ignore storage access errors in private contexts.
    }
  }, []);

  function handleLayoutChange(next: "grid" | "list") {
    setLayout(next);
    try {
      localStorage.setItem(SCHEMA_LAYOUT_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors in private contexts.
    }
  }

  const tables = meta.tables ?? [];
  const excludedEntries = useMemo(
    () => Object.entries(meta.excluded_tables ?? {}),
    [meta.excluded_tables],
  );
  const totalExcludedRows = useMemo(
    () => excludedEntries.reduce((sum, [, info]) => sum + (info.rows ?? 0), 0),
    [excludedEntries],
  );

  const queryLower = query.trim().toLowerCase();

  const filteredTables = useMemo(() => {
    if (!queryLower) return tables;
    return tables.filter(
      (tbl) =>
        tbl.name.toLowerCase().includes(queryLower) ||
        (tbl.source ?? "").toLowerCase().includes(queryLower) ||
        (tbl.columns ?? []).some(([colName]) =>
          colName.toLowerCase().includes(queryLower),
        ),
    );
  }, [queryLower, tables]);

  const filteredExcluded = useMemo(() => {
    if (!queryLower) return excludedEntries;
    return excludedEntries.filter(
      ([exclName, info]) =>
        exclName.toLowerCase().includes(queryLower) ||
        (info.source_table ?? "").toLowerCase().includes(queryLower),
    );
  }, [excludedEntries, queryLower]);

  return (
    <div className="space-y-4">
      {/* Compact toolbar: search + Main tables | Excluded rows */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 shadow-(--shadow-card)">
        <div className="relative min-w-50 flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-subtle"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter tables, columns…"
            aria-label="Filter tables or columns"
            className="h-8 w-full rounded-lg border border-transparent bg-recessed/75 pr-2.5 pl-8 text-xs text-ink placeholder:text-ink-subtle transition-colors focus:border-hairline focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ring/20"
          />
        </div>

        <div className="flex items-center gap-2">
          <fieldset className="inline-flex items-center gap-1 rounded-md border border-subtle-border bg-recessed/70 p-0.5 text-xs">
            <legend className="sr-only">Schema view</legend>
            <button
              type="button"
              aria-pressed={view === "main"}
              onClick={() => setView("main")}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                view === "main"
                  ? "bg-surface font-medium text-ink shadow-(--shadow-pill)"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <span>Main tables</span>
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {formatNumber(filteredTables.length)}
              </span>
            </button>

            <button
              type="button"
              aria-pressed={view === "excluded"}
              disabled={excludedEntries.length === 0}
              onClick={() => setView("excluded")}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                view === "excluded"
                  ? "bg-surface font-medium text-ink shadow-(--shadow-pill)"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <span>Excluded rows</span>
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {formatNumber(filteredExcluded.length)}
              </span>
            </button>
          </fieldset>

          <fieldset
            className="hidden items-center gap-0.5 rounded-md border border-subtle-border bg-recessed/70 p-0.5 lg:inline-flex"
            disabled={view === "excluded"}
          >
            <legend className="sr-only">Schema column layout</legend>
            <button
              type="button"
              aria-pressed={layout === "grid"}
              aria-label="Two-column grid view"
              title="2-column grid"
              onClick={() => handleLayoutChange("grid")}
              className={`inline-flex size-7 cursor-pointer items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                layout === "grid"
                  ? "bg-surface text-ink shadow-(--shadow-pill)"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <LayoutGrid
                className="size-3.5"
                strokeWidth={1.7}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              aria-pressed={layout === "list"}
              aria-label="Single-column list view"
              title="1-column list"
              onClick={() => handleLayoutChange("list")}
              className={`inline-flex size-7 cursor-pointer items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                layout === "list"
                  ? "bg-surface text-ink shadow-(--shadow-pill)"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Rows3
                className="size-3.5"
                strokeWidth={1.7}
                aria-hidden="true"
              />
            </button>
          </fieldset>
        </div>
      </div>

      {view === "main" ? (
        filteredTables.length === 0 ? (
          <div className="rounded-xl border border-hairline bg-surface px-4 py-10 text-center text-xs text-ink-muted">
            No tables or columns match{" "}
            <span className="font-mono text-ink">{query.trim()}</span>.
          </div>
        ) : (
          /* Responsive 2-column / 1-column schema layout — zero cell animation */
          <div
            className={
              layout === "grid"
                ? "grid grid-cols-1 items-start gap-4 lg:grid-cols-2"
                : "grid grid-cols-1 gap-4"
            }
          >
            {filteredTables.map((tbl) => {
              const userCols = (tbl.columns ?? []).filter(
                ([colName]) => !colName.startsWith("_"),
              );
              const systemCols = (tbl.columns ?? []).filter(([colName]) =>
                colName.startsWith("_"),
              );
              const unionSources = parseUnionSources(tbl.source ?? "");
              const isCalendar = tbl.name === "calendar";

              return (
                <article
                  key={tbl.name}
                  className="overflow-hidden rounded-xl border border-hairline bg-surface"
                >
                  <div className="space-y-1 border-b border-subtle-border px-3.5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {isCalendar ? (
                          <Calendar
                            className="size-3.5 shrink-0 text-info"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        ) : (
                          <Table2
                            className="size-3.5 shrink-0 text-verified"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        )}
                        <h3 className="truncate font-mono text-sm font-semibold text-ink">
                          {tbl.name}
                        </h3>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="rounded-md bg-recessed/75 px-2 py-0.5 font-mono text-[10px] text-ink-muted tabular-nums whitespace-nowrap">
                          {formatNumber(tbl.rows)}{" "}
                          {tbl.rows === 1 ? "row" : "rows"} ·{" "}
                          {formatNumber(userCols.length)}{" "}
                          {userCols.length === 1 ? "col" : "cols"}
                          {systemCols.length > 0
                            ? ` (+${formatNumber(systemCols.length)} sys)`
                            : ""}
                        </span>
                        {onInspectSql && (
                          <button
                            type="button"
                            onClick={() =>
                              onInspectSql(
                                `SELECT *\nFROM ${quoteSqlIdent(tbl.name)}\nLIMIT 20;`,
                              )
                            }
                            className="inline-flex cursor-pointer items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-brand-accent whitespace-nowrap transition-colors hover:bg-warm-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span>Query</span>
                            <ArrowUpRight
                              className="size-3"
                              aria-hidden="true"
                            />
                          </button>
                        )}
                      </div>
                    </div>

                    {unionSources ? (
                      <Popover>
                        <PopoverTrigger
                          render={
                            <button
                              type="button"
                              className="inline-flex cursor-pointer items-center gap-1 rounded py-0.5 font-mono text-[11px] text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          }
                        >
                          <span>
                            Combined from {formatNumber(unionSources.length)}{" "}
                            sources
                          </span>
                          <ChevronDown className="size-3" aria-hidden="true" />
                        </PopoverTrigger>
                        <PopoverContent
                          side="bottom"
                          align="start"
                          className="w-72 p-0"
                        >
                          <div className="border-b border-subtle-border px-3 py-2 text-[11px] font-medium text-ink">
                            {formatNumber(unionSources.length)} combined sources
                          </div>
                          <ul className="max-h-60 divide-y divide-subtle-border overflow-y-auto px-3 py-1 font-mono text-[11px] text-ink-muted">
                            {unionSources.map((src) => (
                              <li key={src} className="py-1.5 break-all">
                                {src}
                              </li>
                            ))}
                          </ul>
                        </PopoverContent>
                      </Popover>
                    ) : (
                      <p className="truncate font-mono text-[11px] text-ink-muted">
                        {tbl.source}
                      </p>
                    )}
                  </div>

                  {tbl.order_level && tbl.order_level.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 border-b border-subtle-border bg-warning-bg/50 px-3.5 py-2 text-xs text-warning">
                      <AlertTriangle
                        className="size-3.5 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="font-medium">Order-level columns:</span>
                      <span className="font-mono text-[11px] text-ink">
                        {tbl.order_level.join(", ")}
                      </span>
                    </div>
                  )}

                  <ColumnRowsTable
                    columns={userCols}
                    tableRows={tbl.rows}
                    ariaLabel={`Columns of table ${tbl.name}`}
                    wideSamples={layout === "list"}
                  />

                  {systemCols.length > 0 && (
                    <Collapsible defaultOpen={false}>
                      <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between bg-surface-subtle px-3.5 py-2 text-xs text-ink-muted transition-colors hover:bg-recessed/50 hover:text-ink">
                        <span className="inline-flex items-center gap-1.5">
                          <Plus
                            className="size-3 shrink-0 text-ink-muted group-data-panel-open:hidden"
                            aria-hidden="true"
                          />
                          <Minus
                            className="hidden size-3 shrink-0 text-ink-muted group-data-panel-open:inline"
                            aria-hidden="true"
                          />
                          <span className="group-data-panel-open:hidden">
                            Show {formatNumber(systemCols.length)} system{" "}
                            {systemCols.length === 1 ? "column" : "columns"}
                          </span>
                          <span className="hidden group-data-panel-open:inline">
                            Hide {formatNumber(systemCols.length)} system{" "}
                            {systemCols.length === 1 ? "column" : "columns"}
                          </span>
                        </span>
                        <ChevronDown
                          className="size-3.5 shrink-0 transition-transform group-data-panel-open:rotate-180"
                          aria-hidden="true"
                        />
                      </CollapsibleTrigger>
                      <CollapsibleContent className="border-t border-subtle-border">
                        <ColumnRowsTable
                          columns={systemCols}
                          tableRows={tbl.rows}
                          ariaLabel={`System columns of table ${tbl.name}`}
                          muted
                          wideSamples={layout === "list"}
                        />
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : filteredExcluded.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface px-4 py-10 text-center text-xs text-ink-muted">
          No excluded-row tables match{" "}
          <span className="font-mono text-ink">{query.trim()}</span>.
        </div>
      ) : (
        <section className="overflow-hidden rounded-xl border border-hairline bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle-border px-4 py-3">
            <div className="flex items-center gap-2">
              <ArchiveX
                className="size-4 shrink-0 text-warning"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="text-sm font-medium text-ink">
                Excluded rows summary
              </span>
            </div>
            <span className="rounded-md bg-recessed/75 px-2 py-0.5 font-mono text-[11px] text-ink-muted tabular-nums">
              {formatNumber(filteredExcluded.length)}{" "}
              {filteredExcluded.length === 1 ? "table" : "tables"} ·{" "}
              {formatNumber(totalExcludedRows)}{" "}
              {totalExcludedRows === 1 ? "row" : "rows"}
            </span>
          </div>

          <section
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide summary table
            tabIndex={0}
            aria-label="Excluded rows summary table"
            className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead className="bg-surface-subtle">
                <tr>
                  <th className="border-b border-subtle-border px-4 py-2.5 text-left text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
                    Table
                  </th>
                  <th className="border-b border-subtle-border px-3 py-2.5 text-right text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
                    Duplicates
                  </th>
                  <th className="border-b border-subtle-border px-3 py-2.5 text-left text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
                    Other reasons
                  </th>
                  <th className="border-b border-subtle-border px-4 py-2.5 text-right text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredExcluded.map(([exclName, info]) => {
                  const reasons = info.reasons ?? {};
                  const dupCount = Number(reasons.duplicate_export_row ?? 0);
                  const otherReasons = Object.entries(reasons).filter(
                    ([key, cnt]) =>
                      key !== "duplicate_export_row" && Number(cnt) > 0,
                  );
                  return (
                    <tr key={exclName} className="hover:bg-recessed/25">
                      <td className="border-b border-subtle-border px-4 py-2 font-mono text-xs text-ink whitespace-nowrap">
                        {info.source_table || exclName}
                      </td>
                      <td className="border-b border-subtle-border px-3 py-2 text-right font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                        {dupCount > 0 ? formatNumber(dupCount) : "—"}
                      </td>
                      <td className="border-b border-subtle-border px-3 py-2 text-xs text-ink-muted">
                        {otherReasons.length > 0 ? (
                          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                            {otherReasons.map(([reason, cnt]) => (
                              <span key={reason} className="whitespace-nowrap">
                                {EXCLUDED_REASON_EN[reason] ?? reason}:{" "}
                                <span className="font-mono text-ink tabular-nums">
                                  {formatNumber(cnt)}
                                </span>
                              </span>
                            ))}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="border-b border-subtle-border px-4 py-2 text-right font-mono text-xs font-medium text-warning tabular-nums whitespace-nowrap">
                        {formatNumber(info.rows)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </section>
      )}
    </div>
  );
}
