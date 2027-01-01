"use client";

import {
  AlertTriangle,
  ArchiveX,
  ArrowUpRight,
  Calendar,
  ChevronDown,
  Hash,
  Minus,
  Plus,
  Search,
  Table2,
  Type,
} from "lucide-react";
import { useMemo, useState } from "react";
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
const EXCLUDED_VIEW_KEY = "__excluded_summary__";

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

/** Restrained monochrome type indicator: quiet semantic dot + mono dtype (zero colorful pill soup). */
function DtypeIndicator({ dtype }: { dtype: string }) {
  const upper = dtype.toUpperCase();
  let dotClass = "bg-ink-subtle/70";
  if (
    /DOUBLE|FLOAT|DECIMAL|NUMERIC|INT|BIGINT|HUGEINT|SMALLINT|TINYINT/.test(
      upper,
    )
  ) {
    dotClass = "bg-warning/80";
  } else if (/TIMESTAMP|DATE|TIME|INTERVAL/.test(upper)) {
    dotClass = "bg-brand-accent/80";
  } else if (/VARCHAR|CHAR|TEXT|STRING|BOOL/.test(upper)) {
    dotClass = "bg-verified/80";
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-muted whitespace-nowrap">
      <span
        className={`size-1.5 shrink-0 rounded-full ${dotClass}`}
        aria-hidden="true"
      />
      <span>{dtype}</span>
    </span>
  );
}

function ColumnRowsTable({
  columns,
  ariaLabel,
  tableRows = 0,
  muted = false,
  highlightQuery = "",
}: {
  columns: ColumnProfileTuple[];
  ariaLabel: string;
  tableRows?: number;
  muted?: boolean;
  highlightQuery?: string;
}) {
  const qLower = highlightQuery.trim().toLowerCase();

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
            <th
              scope="col"
              className="border-b border-subtle-border px-4 py-2 text-left text-[10.5px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
            >
              Column
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-3 py-2 text-left text-[10.5px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
            >
              Type
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-3 py-2 text-right text-[10.5px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
            >
              Distinct
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-4 py-2 text-left text-[10.5px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
            >
              Sample values
            </th>
          </tr>
        </thead>
        <tbody>
          {columns.map(([colName, dtype, distinct, samples]) => {
            const matches =
              Boolean(qLower) && colName.toLowerCase().includes(qLower);
            return (
              <tr
                key={colName}
                className={matches ? "bg-warm-tint/60" : "hover:bg-recessed/25"}
              >
                <td
                  className={`border-b border-subtle-border px-4 py-2.5 font-mono text-xs whitespace-nowrap ${
                    muted ? "text-ink-muted" : "font-medium text-ink"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ColumnKindIcon dtype={dtype} />
                    <span>{colName}</span>
                  </span>
                </td>
                <td className="border-b border-subtle-border px-3 py-2.5 whitespace-nowrap">
                  <DtypeIndicator dtype={dtype} />
                </td>
                <td className="border-b border-subtle-border px-3 py-2.5 text-right font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap">
                  <div className="inline-flex items-center justify-end gap-2">
                    <span>
                      {distinct !== null ? formatNumber(distinct) : "—"}
                    </span>
                    {distinct !== null && tableRows > 0 && (
                      <span
                        aria-hidden="true"
                        className="hidden h-1 w-8 overflow-hidden rounded-full bg-recessed sm:inline-block"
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
                <td className="max-w-md border-b border-subtle-border px-4 py-2.5 text-[11px] text-ink-muted">
                  {Array.isArray(samples) && samples.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1">
                      {(() => {
                        const seen = new Map<string, number>();
                        return samples.slice(0, 4).map((val) => {
                          const text = String(val);
                          const count = (seen.get(text) ?? 0) + 1;
                          seen.set(text, count);
                          const chipKey =
                            count === 1
                              ? `${colName}:${text}`
                              : `${colName}:${text}#${count}`;
                          return (
                            <span
                              key={chipKey}
                              className="max-w-52 truncate rounded bg-recessed/65 px-1.5 py-0.5 font-mono text-[10.5px] text-ink-muted"
                            >
                              {text}
                            </span>
                          );
                        });
                      })()}
                    </div>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            );
          })}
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
  const tables = meta.tables ?? [];
  const excludedEntries = useMemo(
    () => Object.entries(meta.excluded_tables ?? {}),
    [meta.excluded_tables],
  );
  const totalExcludedRows = useMemo(
    () => excludedEntries.reduce((sum, [, info]) => sum + (info.rows ?? 0), 0),
    [excludedEntries],
  );

  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string>(
    () => tables[0]?.name ?? EXCLUDED_VIEW_KEY,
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

  const showDirectory = tables.length > 1 || excludedEntries.length > 0;

  const activeKey = useMemo(() => {
    if (selectedKey === EXCLUDED_VIEW_KEY && excludedEntries.length > 0) {
      return EXCLUDED_VIEW_KEY;
    }
    if (filteredTables.some((t) => t.name === selectedKey)) {
      return selectedKey;
    }
    if (filteredTables.length > 0) return filteredTables[0].name;
    if (filteredExcluded.length > 0) return EXCLUDED_VIEW_KEY;
    return "";
  }, [
    excludedEntries.length,
    filteredExcluded.length,
    filteredTables,
    selectedKey,
  ]);

  const activeTable =
    activeKey && activeKey !== EXCLUDED_VIEW_KEY
      ? (tables.find((t) => t.name === activeKey) ?? null)
      : null;

  const renderTableInspector = (
    tbl: (typeof tables)[number],
    wideMode: boolean,
  ) => {
    const userCols = (tbl.columns ?? []).filter(
      ([colName]) => !colName.startsWith("_"),
    );
    const systemCols = (tbl.columns ?? []).filter(([colName]) =>
      colName.startsWith("_"),
    );
    const unionSources = parseUnionSources(tbl.source ?? "");
    const isCalendar = tbl.name === "calendar";

    return (
      <article className="overflow-hidden rounded-xl border border-hairline bg-surface">
        <div className="space-y-1.5 border-b border-subtle-border px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              {isCalendar ? (
                <Calendar
                  className="size-4 shrink-0 text-info"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <Table2
                  className="size-4 shrink-0 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              <h3 className="truncate font-mono text-base font-semibold text-ink">
                {tbl.name}
              </h3>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <span className="font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                {formatNumber(tbl.rows)} {tbl.rows === 1 ? "row" : "rows"} ·{" "}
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
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-hairline bg-surface-subtle px-3 text-xs font-medium text-brand-accent whitespace-nowrap transition-colors hover:border-brand-accent-border hover:bg-warm-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Query table</span>
                  <ArrowUpRight className="size-3" aria-hidden="true" />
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
                  Combined from {formatNumber(unionSources.length)} sources
                </span>
                <ChevronDown className="size-3" aria-hidden="true" />
              </PopoverTrigger>
              <PopoverContent side="bottom" align="start" className="w-72 p-0">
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
          <div className="flex flex-wrap items-center gap-1.5 border-b border-subtle-border bg-warning-bg/45 px-4 py-2 text-xs text-warning">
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
          highlightQuery={wideMode ? "" : query}
        />

        {systemCols.length > 0 && (
          <Collapsible defaultOpen={false}>
            <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between bg-surface-subtle px-4 py-2 text-xs text-ink-muted transition-colors hover:bg-recessed/50 hover:text-ink">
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
                highlightQuery={wideMode ? "" : query}
              />
            </CollapsibleContent>
          </Collapsible>
        )}
      </article>
    );
  };

  const renderExcludedSummary = () => (
    <section className="overflow-hidden rounded-xl border border-hairline bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle-border px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ArchiveX
            className="size-4 shrink-0 text-warning"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <h3 className="text-sm font-semibold text-ink">
            Excluded rows summary
          </h3>
        </div>
        <span className="font-mono text-xs text-ink-muted tabular-nums">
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
              <th
                scope="col"
                className="border-b border-subtle-border px-4 py-2.5 text-left text-[10.5px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
              >
                Table
              </th>
              <th
                scope="col"
                className="border-b border-subtle-border px-3 py-2.5 text-right text-[10.5px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
              >
                Duplicates
              </th>
              <th
                scope="col"
                className="border-b border-subtle-border px-3 py-2.5 text-left text-[10.5px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
              >
                Other reasons
              </th>
              <th
                scope="col"
                className="border-b border-subtle-border px-4 py-2.5 text-right text-[10.5px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
              >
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
                  <td className="border-b border-subtle-border px-4 py-2.5 font-mono text-xs text-ink whitespace-nowrap">
                    {info.source_table || exclName}
                  </td>
                  <td className="border-b border-subtle-border px-3 py-2.5 text-right font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                    {dupCount > 0 ? formatNumber(dupCount) : "—"}
                  </td>
                  <td className="border-b border-subtle-border px-3 py-2.5 text-xs text-ink-muted">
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
                  <td className="border-b border-subtle-border px-4 py-2.5 text-right font-mono text-xs font-medium text-warning tabular-nums whitespace-nowrap">
                    {formatNumber(info.rows)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </section>
  );

  // Single-table workspace with no excluded companions: full-width inspector
  if (!showDirectory && tables[0]) {
    return renderTableInspector(tables[0], true);
  }

  return (
    <div className="space-y-4 lg:grid lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start lg:gap-5 lg:space-y-0">
      {/* Left rail: Table Directory (Desktop vertical card, Mobile compact pill strip + search) */}
      <aside
        aria-label="Workspace tables"
        className="overflow-hidden rounded-xl border border-hairline bg-surface"
      >
        <div className="border-b border-subtle-border p-2.5">
          <div className="relative">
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
              className="h-8 w-full rounded-lg border border-hairline bg-surface-subtle pr-2.5 pl-8 text-xs text-ink placeholder:text-ink-subtle transition-colors focus:border-brand-accent/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ring/20"
            />
          </div>
        </div>

        <div className="chat-scrollbar max-h-[68vh] space-y-3 overflow-y-auto p-2">
          {/* Mobile horizontal pill strip + Desktop vertical list */}
          <div className="space-y-1">
            <p className="hidden px-2 py-1 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase lg:block">
              Main tables ({formatNumber(filteredTables.length)})
            </p>
            {filteredTables.length === 0 ? (
              <p className="px-2 py-2 text-xs text-ink-muted">
                No matching tables.
              </p>
            ) : (
              <ul className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-x-visible lg:pb-0">
                {filteredTables.map((tbl) => {
                  const selected = activeKey === tbl.name;
                  const isCalendar = tbl.name === "calendar";
                  return (
                    <li key={tbl.name} className="shrink-0 lg:shrink">
                      <button
                        type="button"
                        aria-current={selected ? "true" : undefined}
                        onClick={() => setSelectedKey(tbl.name)}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          selected
                            ? "bg-recessed font-medium text-ink"
                            : "text-ink-muted hover:bg-recessed/55 hover:text-ink"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          {isCalendar ? (
                            <Calendar
                              className="size-3.5 shrink-0 text-info"
                              strokeWidth={1.7}
                              aria-hidden="true"
                            />
                          ) : (
                            <Table2
                              className={`size-3.5 shrink-0 ${
                                selected ? "text-verified" : "text-ink-subtle"
                              }`}
                              strokeWidth={1.7}
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate font-mono text-[11.5px]">
                            {tbl.name}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-[10.5px] text-ink-subtle tabular-nums">
                          {formatNumber(tbl.rows)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {excludedEntries.length > 0 && (
            <div className="space-y-1 border-t border-subtle-border pt-2">
              <p className="hidden px-2 py-1 font-mono text-[10px] font-medium tracking-wider text-ink-subtle uppercase lg:block">
                Excluded
              </p>
              <button
                type="button"
                disabled={filteredExcluded.length === 0}
                aria-current={
                  activeKey === EXCLUDED_VIEW_KEY ? "true" : undefined
                }
                onClick={() => setSelectedKey(EXCLUDED_VIEW_KEY)}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  activeKey === EXCLUDED_VIEW_KEY
                    ? "bg-recessed font-medium text-ink"
                    : "text-ink-muted hover:bg-recessed/55 hover:text-ink"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <ArchiveX
                    className="size-3.5 shrink-0 text-warning"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <span className="truncate text-[11.5px]">
                    Excluded rows ({formatNumber(filteredExcluded.length)})
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[10.5px] text-warning tabular-nums">
                  {formatNumber(totalExcludedRows)}
                </span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Right pane: Table Detail Inspector */}
      <div className="min-w-0">
        {activeKey === EXCLUDED_VIEW_KEY && filteredExcluded.length > 0 ? (
          renderExcludedSummary()
        ) : activeTable ? (
          renderTableInspector(activeTable, false)
        ) : (
          <div className="rounded-xl border border-hairline bg-surface px-4 py-10 text-center text-xs text-ink-muted">
            No tables or columns match{" "}
            <span className="font-mono text-ink">{query.trim()}</span>.
          </div>
        )}
      </div>
    </div>
  );
}
