"use client";

import { ArrowUpRight, CheckCircle2, ChevronDown, Search } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Fragment, useMemo, useState } from "react";
import { StatusClassificationBadge } from "@/components/shared/status-badge";
import { formatCellValue, formatDateSpan, formatNumber } from "@/lib/format";
import { EDITORIAL_EASE } from "@/lib/motion";
import {
  buildTrapInspectSql,
  EXCLUDED_REASON_EN,
  formatTrapCopy,
  GROUP_TITLE_EN,
  SAMPLE_HEADER_EN,
} from "@/lib/traps";
import type { TrapSeverity, TrapWarning } from "@/lib/types";

const SEVERITY_ORDER: TrapSeverity[] = ["high", "warning", "info"];

const GROUP_META: Record<
  TrapSeverity,
  { label: string; dotClass: string; textClass: string }
> = {
  high: {
    label: "Action required",
    dotClass: "bg-danger",
    textClass: "text-danger",
  },
  warning: {
    label: "Attention",
    dotClass: "bg-warning",
    textClass: "text-warning",
  },
  info: {
    label: "Info",
    dotClass: "bg-info",
    textClass: "text-info",
  },
};

const COMPACT_GROUP_LIMIT = 6;

const GROUP_SUMMARY_EN: Record<string, string> = {
  DUPLICATE_EXPORT_ROWS:
    "Exact duplicate export rows were isolated into each table's __excluded companion table with file, sheet, and row provenance preserved.",
  EXCLUDED_SUMMARY_ROWS:
    "Non-data title, subtotal, and footer rows were isolated into each table's __excluded companion table with original provenance preserved.",
};

const PROVENANCE_COLS = new Set([
  "__source_file",
  "__source_sheet",
  "__source_row",
  "__excluded_reason",
]);

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function StatusFingerprintsTable({
  rows,
  label,
}: {
  rows: Array<Record<string, unknown>>;
  label: string;
}) {
  return (
    <section
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide/tall tables
      tabIndex={0}
      aria-label={label}
      className="max-h-95 overflow-auto border-t border-subtle-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10 bg-surface-subtle">
          <tr>
            <th
              scope="col"
              className="border-b border-subtle-border px-4 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Status label
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-3 py-2 text-right text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Rows
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-3 py-2 text-right text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Orders
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-3 py-2 text-right text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Negative %
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Date span
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-4 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Classification
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rawLabel = String(row.label ?? "—");
            const classification = String(row.classification ?? "");
            const isAmbiguous =
              classification.trim().toLowerCase() === "ambiguous";
            const negShare = asNumber(row.negative_amount_share);
            const rowKey = `${rawLabel}-${String(row.date_span ?? "")}-${String(row.rows ?? "")}`;
            return (
              <tr
                key={rowKey}
                className={
                  isAmbiguous
                    ? "bg-warning-bg/35 hover:bg-warning-bg/60"
                    : "hover:bg-recessed/30"
                }
              >
                <td className="border-b border-subtle-border px-4 py-2 font-sans font-medium text-ink whitespace-nowrap">
                  {rawLabel}
                </td>
                <td className="border-b border-subtle-border px-3 py-2 text-right font-mono text-ink tabular-nums whitespace-nowrap">
                  {formatNumber(asNumber(row.rows))}
                </td>
                <td className="border-b border-subtle-border px-3 py-2 text-right font-mono text-ink tabular-nums whitespace-nowrap">
                  {formatNumber(asNumber(row.orders))}
                </td>
                <td className="border-b border-subtle-border px-3 py-2 text-right font-mono text-ink-muted tabular-nums whitespace-nowrap">
                  {negShare !== null ? `${(negShare * 100).toFixed(1)}%` : "—"}
                </td>
                <td className="border-b border-subtle-border px-3 py-2 font-mono text-ink-muted tabular-nums whitespace-nowrap">
                  {formatDateSpan(
                    typeof row.date_span === "string" ? row.date_span : null,
                  )}
                </td>
                <td className="border-b border-subtle-border px-4 py-2 whitespace-nowrap">
                  <StatusClassificationBadge classification={classification} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function ExcludedRowsTable({
  rows,
  label,
  borderlessTop = false,
}: {
  rows: Array<Record<string, unknown>>;
  label: string;
  borderlessTop?: boolean;
}) {
  const extraCols = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const row of rows) {
      for (const k of Object.keys(row)) {
        if (!PROVENANCE_COLS.has(k) && !seen.has(k)) {
          seen.add(k);
          list.push(k);
        }
      }
    }
    return list;
  }, [rows]);

  return (
    <section
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide/tall tables
      tabIndex={0}
      aria-label={label}
      className={`max-h-85 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
        borderlessTop ? "border-t-0" : "border-t border-subtle-border"
      }`}
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10 bg-surface-subtle">
          <tr>
            <th
              scope="col"
              className="border-b border-subtle-border px-4 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Source file
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Sheet
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-3 py-2 text-right text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Row
            </th>
            <th
              scope="col"
              className="border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap"
            >
              Reason
            </th>
            {extraCols.map((col) => (
              <th
                key={col}
                scope="col"
                className="border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap"
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => {
            const reason = String(row.__excluded_reason ?? "");
            const srcFile = String(row.__source_file ?? "—");
            const srcSheet = String(row.__source_sheet ?? "—");
            const srcRow = asNumber(row.__source_row);
            return (
              <tr
                key={`${srcFile}-${srcSheet}-${srcRow ?? idx}`}
                className="hover:bg-recessed/30"
              >
                <td className="border-b border-subtle-border px-4 py-2 font-mono text-ink whitespace-nowrap">
                  {srcFile}
                </td>
                <td className="border-b border-subtle-border px-3 py-2 font-mono text-ink-muted whitespace-nowrap">
                  {srcSheet || "—"}
                </td>
                <td className="border-b border-subtle-border px-3 py-2 text-right font-mono font-medium text-ink tabular-nums whitespace-nowrap">
                  {formatNumber(srcRow)}
                </td>
                <td className="border-b border-subtle-border px-3 py-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5 text-ink">
                    <span>{EXCLUDED_REASON_EN[reason] ?? reason}</span>
                    {EXCLUDED_REASON_EN[reason] && (
                      <span className="font-mono text-[11px] text-ink-muted">
                        ({reason})
                      </span>
                    )}
                  </span>
                </td>
                {extraCols.map((col) => (
                  <td
                    key={col}
                    className="max-w-60 truncate border-b border-subtle-border px-3 py-2 text-ink-muted"
                  >
                    {formatCellValue(row[col])}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function GenericSampleTable({
  rows,
  label,
}: {
  rows: Array<Record<string, unknown>>;
  label: string;
}) {
  const { columns, numericCols } = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const row of rows) {
      for (const k of Object.keys(row)) {
        if (!seen.has(k)) {
          seen.add(k);
          list.push(k);
        }
      }
    }
    const nums = new Set<string>();
    for (const col of list) {
      let hasNum = false;
      let allNum = true;
      for (const row of rows) {
        const val = row[col];
        if (val === null || val === undefined || val === "") continue;
        if (typeof val === "number" && Number.isFinite(val)) {
          hasNum = true;
        } else {
          allNum = false;
          break;
        }
      }
      if (hasNum && allNum) nums.add(col);
    }
    return { columns: list, numericCols: nums };
  }, [rows]);

  if (columns.length === 0) return null;

  return (
    <section
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide/tall tables
      tabIndex={0}
      aria-label={label}
      className="max-h-85 overflow-auto border-t border-subtle-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10 bg-surface-subtle">
          <tr>
            {columns.map((col) => {
              const isNum = numericCols.has(col);
              return (
                <th
                  key={col}
                  scope="col"
                  className={`border-b border-subtle-border px-3 py-2 text-[11px] font-medium text-ink-muted whitespace-nowrap ${
                    isNum ? "text-right" : "text-left"
                  }`}
                >
                  {SAMPLE_HEADER_EN[col] ?? col}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowKey = JSON.stringify(row);
            return (
              <tr key={rowKey} className="hover:bg-recessed/30">
                {columns.map((col) => {
                  const val = row[col];
                  const isNum = numericCols.has(col) || typeof val === "number";
                  return (
                    <td
                      key={col}
                      className={`border-b border-subtle-border px-3 py-2 whitespace-nowrap ${
                        isNum
                          ? "text-right font-mono text-ink tabular-nums"
                          : "font-sans text-ink-muted"
                      }`}
                    >
                      {formatCellValue(val)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** Flat editorial trap row with AnimatePresence disclosure (inner table cells remain completely static). */
function TrapRow({
  trap,
  onInspectSql,
}: {
  trap: TrapWarning;
  onInspectSql?: (sql: string) => void;
}) {
  const isStatusFp = trap.code === "STATUS_FINGERPRINTS";
  const isExcluded =
    trap.code === "EXCLUDED_SUMMARY_ROWS" ||
    trap.code === "DUPLICATE_EXPORT_ROWS";
  const hasSamples = trap.sample_rows && trap.sample_rows.length > 0;
  const copy = formatTrapCopy(trap);
  const inspectSql = onInspectSql ? buildTrapInspectSql(trap) : null;

  const [samplesOpen, setSamplesOpen] = useState(
    !isExcluded && trap.severity === "high",
  );

  const severityDot = GROUP_META[trap.severity]?.dotClass ?? "bg-info";

  return (
    <article className="bg-surface">
      <div className="px-4 py-3 transition-colors hover:bg-recessed/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              className={`size-1.5 shrink-0 rounded-full ${severityDot}`}
              aria-hidden="true"
            />
            <h3 className="text-sm font-medium text-ink">{copy.title}</h3>
            {trap.table && (
              <span className="truncate font-mono text-[11px] text-ink-muted">
                {trap.table}
                {trap.column ? `.${trap.column}` : ""}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {trap.affected_rows > 0 && (
              <span className="font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                {formatNumber(trap.affected_rows)}{" "}
                {trap.affected_rows === 1 ? "row" : "rows"}
              </span>
            )}
            {inspectSql && onInspectSql && (
              <button
                type="button"
                onClick={() => onInspectSql(inspectSql)}
                className="inline-flex cursor-pointer items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-brand-accent whitespace-nowrap transition-colors hover:bg-warm-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Inspect SQL</span>
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <p className="mt-1 pl-3.5 text-xs leading-relaxed text-ink-muted">
          {copy.detail}{" "}
          <code className="ml-1 font-mono text-[10.5px] text-ink-subtle">
            {trap.code}
          </code>
        </p>
      </div>

      {hasSamples && isStatusFp && (
        <StatusFingerprintsTable
          rows={trap.sample_rows}
          label={`Status label fingerprints for ${trap.column ?? ""}`}
        />
      )}

      {hasSamples && !isStatusFp && (
        <div>
          <button
            type="button"
            aria-expanded={samplesOpen}
            onClick={() => setSamplesOpen((prev) => !prev)}
            className="flex w-full cursor-pointer items-center justify-between border-t border-subtle-border bg-surface-subtle px-4 py-2 text-xs text-ink-muted transition-colors hover:bg-recessed/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span>
              {isExcluded
                ? `View ${formatNumber(trap.sample_rows.length)} excluded sample rows (with file, sheet & row provenance)`
                : `View ${formatNumber(trap.sample_rows.length)} sample evidence rows`}
            </span>
            <ChevronDown
              className={`size-3.5 shrink-0 transition-transform duration-200 ${
                samplesOpen ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>

          <AnimatePresence initial={false}>
            {samplesOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
                className="overflow-hidden"
              >
                {isExcluded ? (
                  <ExcludedRowsTable
                    rows={trap.sample_rows}
                    label={`Excluded rows sample for ${trap.table ?? ""}`}
                  />
                ) : (
                  <GenericSampleTable
                    rows={trap.sample_rows}
                    label={`Sample rows for warning ${trap.code}`}
                  />
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </article>
  );
}

/** Collapsed flat row grouping >= 2 identical trap codes across tables with AnimatePresence. */
function GroupedTrapRow({
  code,
  items,
  onInspectSql,
}: {
  code: string;
  items: TrapWarning[];
  onInspectSql?: (sql: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(
    () => new Set(),
  );

  const isCompactExcluded =
    code === "DUPLICATE_EXPORT_ROWS" || code === "EXCLUDED_SUMMARY_ROWS";
  const totalAffected = items.reduce(
    (sum, t) => sum + (t.affected_rows ?? 0),
    0,
  );
  const title =
    GROUP_TITLE_EN[code] ?? (items[0] ? formatTrapCopy(items[0]).title : code);
  const visibleItems = showAll ? items : items.slice(0, COMPACT_GROUP_LIMIT);

  function toggleSampleRow(rowKey: string) {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  }

  const groupDot = GROUP_META[items[0]?.severity ?? "warning"].dotClass;

  return (
    <div className="bg-surface">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-recessed/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span
            className={`size-1.5 shrink-0 rounded-full ${groupDot}`}
            aria-hidden="true"
          />
          <span className="text-sm font-medium text-ink">{title}</span>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            · {formatNumber(items.length)}{" "}
            {items.length === 1 ? "table" : "tables"}
          </span>
          <code className="font-mono text-[10.5px] text-ink-subtle">
            {code}
          </code>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 text-ink-muted">
          {totalAffected > 0 && (
            <span className="font-mono text-xs tabular-nums whitespace-nowrap">
              {formatNumber(totalAffected)}{" "}
              {totalAffected === 1 ? "row" : "rows"}
            </span>
          )}
          <ChevronDown
            className={`size-4 shrink-0 transition-transform duration-200 ${
              open ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        </div>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
            className="overflow-hidden"
          >
            {isCompactExcluded ? (
              <div>
                <p className="border-t border-subtle-border bg-surface-subtle/40 px-4 py-2 text-xs text-ink-muted">
                  {GROUP_SUMMARY_EN[code]}
                </p>

                <div className="overflow-x-auto border-t border-subtle-border">
                  <table className="w-full border-separate border-spacing-0 text-xs">
                    <thead className="bg-surface-subtle">
                      <tr>
                        <th
                          scope="col"
                          className="border-b border-subtle-border px-4 py-2 text-left text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
                        >
                          Source table
                        </th>
                        <th
                          scope="col"
                          className="border-b border-subtle-border px-3 py-2 text-right text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
                        >
                          Excluded
                        </th>
                        <th
                          scope="col"
                          className="border-b border-subtle-border px-4 py-2 text-right text-[10px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap"
                        >
                          Sample
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleItems.map((trap, idx) => {
                        const rowKey = `${trap.table ?? "table"}-${idx}`;
                        const hasSamples = trap.sample_rows.length > 0;
                        const rowExpanded = expandedRows.has(rowKey);
                        const inspectSql = onInspectSql
                          ? buildTrapInspectSql(trap)
                          : null;
                        return (
                          <Fragment key={rowKey}>
                            <tr className="hover:bg-recessed/25">
                              <td className="border-b border-subtle-border px-4 py-2 font-mono text-xs text-ink whitespace-nowrap">
                                {trap.table ?? "—"}
                              </td>
                              <td className="border-b border-subtle-border px-3 py-2 text-right font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                                {formatNumber(trap.affected_rows)}{" "}
                                {trap.affected_rows === 1 ? "row" : "rows"}
                              </td>
                              <td className="border-b border-subtle-border px-4 py-2 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-2">
                                  {inspectSql && onInspectSql && (
                                    <button
                                      type="button"
                                      onClick={() => onInspectSql(inspectSql)}
                                      className="inline-flex cursor-pointer items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-brand-accent transition-colors hover:bg-warm-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                      <span>Inspect SQL</span>
                                      <ArrowUpRight
                                        className="size-3"
                                        aria-hidden="true"
                                      />
                                    </button>
                                  )}
                                  {hasSamples ? (
                                    <button
                                      type="button"
                                      aria-expanded={rowExpanded}
                                      onClick={() => toggleSampleRow(rowKey)}
                                      className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-ink-muted transition-colors hover:bg-recessed/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                      <span>
                                        View{" "}
                                        {formatNumber(trap.sample_rows.length)}{" "}
                                        {trap.sample_rows.length === 1
                                          ? "row"
                                          : "rows"}
                                      </span>
                                      <ChevronDown
                                        className={`size-3 shrink-0 transition-transform duration-150 ${
                                          rowExpanded ? "rotate-180" : ""
                                        }`}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  ) : (
                                    <span className="text-ink-muted">—</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {rowExpanded && hasSamples && (
                              <tr className="bg-surface-subtle/50">
                                <td
                                  colSpan={3}
                                  className="border-b border-subtle-border p-0"
                                >
                                  <ExcludedRowsTable
                                    rows={trap.sample_rows}
                                    label={`Excluded sample rows for ${trap.table ?? ""}`}
                                    borderlessTop
                                  />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {items.length > COMPACT_GROUP_LIMIT && (
                  <button
                    type="button"
                    onClick={() => setShowAll((prev) => !prev)}
                    className="flex w-full cursor-pointer items-center justify-center border-t border-subtle-border bg-surface-subtle/60 px-4 py-2 text-xs font-medium text-ink-muted transition-colors hover:bg-recessed/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    {showAll
                      ? `Show top ${COMPACT_GROUP_LIMIT} tables`
                      : `Show all ${formatNumber(items.length)} tables`}
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-subtle-border border-t border-subtle-border bg-surface-subtle/50 pl-4">
                {(() => {
                  const seen = new Map<string, number>();
                  return items.map((trap) => {
                    const base = `${trap.code}:${trap.table ?? ""}:${trap.column ?? ""}:${trap.affected_rows}`;
                    const count = (seen.get(base) ?? 0) + 1;
                    seen.set(base, count);
                    const key = count === 1 ? base : `${base}#${count}`;
                    return (
                      <TrapRow
                        key={key}
                        trap={trap}
                        onInspectSql={onInspectSql}
                      />
                    );
                  });
                })()}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function TrapAuditPanel({
  traps,
  onInspectSql,
}: {
  traps: TrapWarning[];
  onInspectSql?: (sql: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | TrapSeverity>("all");
  const [query, setQuery] = useState("");
  const queryLower = query.trim().toLowerCase();

  const counts = useMemo(() => {
    let high = 0;
    let warning = 0;
    let info = 0;
    for (const t of traps) {
      if (t.severity === "high") high += 1;
      else if (t.severity === "warning") warning += 1;
      else info += 1;
    }
    return { all: traps.length, high, warning, info };
  }, [traps]);

  const grouped = useMemo(() => {
    const severities = filter === "all" ? SEVERITY_ORDER : [filter];
    return severities
      .map((sev) => {
        const items = traps
          .filter((t) => {
            if (t.severity !== sev) return false;
            if (!queryLower) return true;
            const copy = formatTrapCopy(t);
            return (
              t.code.toLowerCase().includes(queryLower) ||
              (t.table ?? "").toLowerCase().includes(queryLower) ||
              (t.column ?? "").toLowerCase().includes(queryLower) ||
              copy.title.toLowerCase().includes(queryLower) ||
              copy.detail.toLowerCase().includes(queryLower)
            );
          })
          .sort((a, b) => (b.affected_rows ?? 0) - (a.affected_rows ?? 0));

        const byCode = new Map<string, TrapWarning[]>();
        for (const t of items) {
          const list = byCode.get(t.code);
          if (list) list.push(t);
          else byCode.set(t.code, [t]);
        }

        const entries: Array<
          | { kind: "single"; trap: TrapWarning; sortRows: number }
          | {
              kind: "group";
              code: string;
              items: TrapWarning[];
              sortRows: number;
            }
        > = [];
        for (const [code, codeItems] of byCode.entries()) {
          if (codeItems.length >= 2 && code !== "STATUS_FINGERPRINTS") {
            const totalRows = codeItems.reduce(
              (sum, t) => sum + (t.affected_rows ?? 0),
              0,
            );
            entries.push({
              kind: "group",
              code,
              items: codeItems,
              sortRows: totalRows,
            });
          } else {
            for (const trap of codeItems) {
              entries.push({
                kind: "single",
                trap,
                sortRows: trap.affected_rows ?? 0,
              });
            }
          }
        }
        entries.sort((a, b) => {
          const aFp =
            a.kind === "single" && a.trap.code === "STATUS_FINGERPRINTS"
              ? 1
              : 0;
          const bFp =
            b.kind === "single" && b.trap.code === "STATUS_FINGERPRINTS"
              ? 1
              : 0;
          if (aFp !== bFp) return bFp - aFp;
          return b.sortRows - a.sortRows;
        });

        return {
          severity: sev,
          rawCount: items.length,
          entries,
        };
      })
      .filter((g) => g.rawCount > 0);
  }, [filter, queryLower, traps]);

  if (traps.length === 0) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-verified-border bg-verified-bg/60 px-4 py-4">
        <CheckCircle2
          className="mt-0.5 size-4 shrink-0 text-verified"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <div className="space-y-0.5">
          <h2 className="text-sm font-medium text-verified">
            No data traps detected
          </h2>
          <p className="text-xs text-ink-muted">
            No mixed summary rows, duplicate export lines, or ambiguous status
            labels were flagged in this workspace.
          </p>
        </div>
      </div>
    );
  }

  const filterItems: Array<{
    key: "all" | TrapSeverity;
    label: string;
    count: number;
    dotClass?: string;
    activeClass: string;
  }> = [
    {
      key: "all",
      label: "All",
      count: counts.all,
      activeClass: "border-hairline bg-recessed font-medium text-ink",
    },
    {
      key: "high",
      label: "Action required",
      count: counts.high,
      dotClass: "bg-danger",
      activeClass:
        "border-danger-border/80 bg-danger-bg/65 font-medium text-danger",
    },
    {
      key: "warning",
      label: "Attention",
      count: counts.warning,
      dotClass: "bg-warning",
      activeClass:
        "border-warning-border/80 bg-warning-bg/65 font-medium text-warning",
    },
    {
      key: "info",
      label: "Info",
      count: counts.info,
      dotClass: "bg-info",
      activeClass: "border-info-border/80 bg-info-bg/65 font-medium text-info",
    },
  ];

  return (
    <div className="space-y-4">
      {/* Unboxed flat toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {filterItems.map((item) => {
            const active = filter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.key)}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? item.activeClass
                    : "border-transparent text-ink-muted hover:bg-recessed/70 hover:text-ink"
                }`}
              >
                {item.dotClass && (
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${item.dotClass}`}
                    aria-hidden="true"
                  />
                )}
                <span>{item.label}</span>
                <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                  {formatNumber(item.count)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-subtle"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter traps, tables, columns…"
            aria-label="Filter traps, tables, or columns"
            className="h-8 w-full rounded-lg border border-hairline bg-surface-subtle pr-2.5 pl-8 text-xs text-ink placeholder:text-ink-subtle transition-colors focus:border-brand-accent/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ring/20"
          />
        </div>
      </div>

      {grouped.length === 0 ? (
        <div className="rounded-xl border border-hairline bg-surface px-4 py-8 text-center text-xs text-ink-muted">
          {queryLower ? (
            <>
              No warnings match{" "}
              <span className="font-mono text-ink">{query.trim()}</span>.
            </>
          ) : (
            "No warnings at this severity level."
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map((group) => {
            const meta = GROUP_META[group.severity];
            return (
              <section key={group.severity} className="space-y-2">
                <div className="flex items-center gap-2 px-0.5 text-xs font-medium text-ink">
                  <span
                    className={`size-2 shrink-0 rounded-full ${meta.dotClass}`}
                    aria-hidden="true"
                  />
                  <span>{meta.label}</span>
                  <span className="font-mono text-[11px] font-normal text-ink-muted tabular-nums">
                    {formatNumber(group.rawCount)}
                  </span>
                </div>

                <div className="divide-y divide-subtle-border overflow-hidden rounded-xl border border-hairline bg-surface">
                  {(() => {
                    const seen = new Map<string, number>();
                    return group.entries.map((entry) => {
                      if (entry.kind === "group") {
                        return (
                          <GroupedTrapRow
                            key={`group-${group.severity}-${entry.code}`}
                            code={entry.code}
                            items={entry.items}
                            onInspectSql={onInspectSql}
                          />
                        );
                      }
                      const base = `${entry.trap.code}:${entry.trap.table ?? ""}:${entry.trap.column ?? ""}:${entry.trap.affected_rows}`;
                      const count = (seen.get(base) ?? 0) + 1;
                      seen.set(base, count);
                      const key = count === 1 ? base : `${base}#${count}`;
                      return (
                        <TrapRow
                          key={key}
                          trap={entry.trap}
                          onInspectSql={onInspectSql}
                        />
                      );
                    });
                  })()}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
