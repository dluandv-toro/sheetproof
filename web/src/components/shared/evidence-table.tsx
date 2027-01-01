"use client";

import {
  type ColumnDef,
  createSortedRowModel,
  rowSortingFeature,
  type SortingState,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Check,
  Copy,
  Download,
  Hash,
  Type,
} from "lucide-react";
import { useMemo, useState } from "react";
import { downloadCsv } from "@/lib/csv";
import { formatCellValue, formatDurationMs, formatNumber } from "@/lib/format";
import type { MissingFilterValue } from "@/lib/types";

type RowRecord = { __rowKey: string; __idx: number } & Record<string, unknown>;
type InferredColType = "number" | "date" | "text";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
    text: sortFn_text,
    datetime: sortFn_datetime,
  },
});

function TypeIcon({ kind }: { kind: InferredColType }) {
  if (kind === "number") {
    return (
      <Hash
        className="size-3 shrink-0 text-ink-subtle"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    );
  }
  if (kind === "date") {
    return (
      <Calendar
        className="size-3 shrink-0 text-ink-subtle"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    );
  }
  return (
    <Type
      className="size-3 shrink-0 text-ink-subtle"
      strokeWidth={1.75}
      aria-hidden="true"
    />
  );
}

/** Static-cell evidence table built on TanStack Table v9 (zero per-cell animation). */
export function EvidenceTable({
  columns,
  rows,
  totalRowsReturned,
  elapsedMs,
  ariaLabel,
  missingFilterValues,
  flush = false,
  fillHeight = false,
}: {
  columns: string[];
  rows: unknown[][];
  totalRowsReturned: number;
  elapsedMs?: number;
  ariaLabel: string;
  missingFilterValues?: MissingFilterValue[];
  flush?: boolean;
  fillHeight?: boolean;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [copiedTsv, setCopiedTsv] = useState(false);

  const colTypes = useMemo<InferredColType[]>(() => {
    return columns.map((_, colIdx) => {
      let hasNum = false;
      let allNum = true;
      let hasDate = false;
      let allDate = true;
      for (const r of rows) {
        const val = r[colIdx];
        if (val === null || val === undefined || val === "") continue;
        if (typeof val === "number" && Number.isFinite(val)) {
          hasNum = true;
          allDate = false;
        } else if (typeof val === "string" && ISO_DATE_RE.test(val)) {
          hasDate = true;
          allNum = false;
        } else {
          allNum = false;
          allDate = false;
          break;
        }
      }
      if (hasNum && allNum) return "number";
      if (hasDate && allDate) return "date";
      return "text";
    });
  }, [columns, rows]);

  const data = useMemo<RowRecord[]>(() => {
    return rows.map((r, rowIdx) => {
      const rec: RowRecord = {
        __rowKey: `r_${rowIdx}_${columns.length}`,
        __idx: rowIdx,
      };
      for (let i = 0; i < columns.length; i += 1) {
        rec[`c_${i}`] = r[i];
      }
      return rec;
    });
  }, [columns, rows]);

  const columnDefs = useMemo<Array<ColumnDef<typeof features, RowRecord>>>(
    () =>
      columns.map((colName, idx) => ({
        id: `c_${idx}`,
        accessorFn: (row) => row[`c_${idx}`],
        header: () => colName,
        cell: (ctx) => {
          const val = ctx.getValue();
          if (val === null || val === undefined) {
            return (
              <span className="font-mono text-[11px] italic text-ink-subtle">
                NULL
              </span>
            );
          }
          return formatCellValue(val);
        },
        sortingFn: colTypes[idx] === "number" ? "basic" : "alphanumeric",
      })),
    [colTypes, columns],
  );

  const table = useTable({
    features,
    columns: columnDefs,
    data,
    state: { sorting },
    onSortingChange: setSorting,
  });

  async function handleCopyTsv() {
    const header = columns.join("\t");
    const body = rows
      .map((r) =>
        columns
          .map((_, i) => {
            const v = r[i];
            return v === null || v === undefined ? "" : String(v);
          })
          .join("\t"),
      )
      .join("\n");
    try {
      await navigator.clipboard.writeText(`${header}\n${body}`);
      setCopiedTsv(true);
      setTimeout(() => setCopiedTsv(false), 1600);
    } catch {
      setCopiedTsv(false);
    }
  }

  const hasMissingFilters =
    Array.isArray(missingFilterValues) && missingFilterValues.length > 0;

  return (
    <div
      className={
        fillHeight
          ? "flex h-full min-h-0 flex-col overflow-hidden bg-surface"
          : flush
            ? "overflow-hidden bg-surface"
            : "overflow-hidden rounded-lg border border-hairline bg-surface"
      }
    >
      {hasMissingFilters && (
        <div className="flex items-start gap-2 border-b border-warning-border bg-warning-bg/75 px-3.5 py-2 text-xs text-warning">
          <AlertTriangle
            className="mt-0.5 size-3.5 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-0.5 text-ink">
            <span className="font-medium text-warning">
              Filter values not found in data:
            </span>{" "}
            {missingFilterValues.map((item, i) => (
              <span
                key={`${item.column ?? ""}-${item.value ?? ""}-${item.suggestion ?? ""}`}
              >
                {i > 0 ? " · " : ""}
                {item.column ? (
                  <code className="font-mono text-[11px] text-ink-muted">
                    {item.column}
                  </code>
                ) : null}{" "}
                <code className="font-mono text-[11px] font-semibold text-warning">
                  {String(item.value ?? "")}
                </code>
                {item.suggestion ? (
                  <span className="text-ink-muted">
                    {" "}
                    (closest match{" "}
                    <code className="font-mono text-[11px] text-verified">
                      {item.suggestion}
                    </code>
                    )
                  </span>
                ) : null}
              </span>
            ))}
          </div>
        </div>
      )}

      {columns.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-ink-muted">
          No columns returned.
        </p>
      ) : (
        <>
          <section
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide/tall tables
            tabIndex={0}
            aria-label={ariaLabel}
            className={`scroll-shadow-y overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
              fillHeight ? "min-h-0 flex-1" : "max-h-95"
            }`}
          >
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead className="sticky top-0 z-10 bg-surface-subtle">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    <th
                      scope="col"
                      aria-label="Row index"
                      className="w-10 border-b border-subtle-border bg-surface-subtle px-2 py-2.5 text-center font-mono text-[11px] font-normal text-ink-subtle"
                    />
                    {hg.headers.map((header) => {
                      const colIdx = Number(header.column.id.replace("c_", ""));
                      const kind = colTypes[colIdx] ?? "text";
                      const isNum = kind === "number";
                      const sorted = header.column.getIsSorted();
                      const ariaSort =
                        sorted === "asc"
                          ? "ascending"
                          : sorted === "desc"
                            ? "descending"
                            : "none";
                      return (
                        <th
                          key={header.id}
                          scope="col"
                          aria-sort={ariaSort}
                          className={`border-b border-subtle-border px-3.5 py-2.5 text-[11px] font-medium tracking-wide text-ink-muted whitespace-nowrap ${
                            isNum ? "text-right" : "text-left"
                          }`}
                        >
                          {header.isPlaceholder ? null : (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className={`inline-flex cursor-pointer items-center gap-1.5 rounded px-0.5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                isNum ? "flex-row-reverse" : ""
                              }`}
                            >
                              <TypeIcon kind={kind} />
                              <span>
                                <table.FlexRender header={header} />
                              </span>
                              {sorted === "asc" ? (
                                <ArrowUp
                                  className="size-3 shrink-0 text-verified"
                                  aria-hidden="true"
                                />
                              ) : sorted === "desc" ? (
                                <ArrowDown
                                  className="size-3 shrink-0 text-verified"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ArrowUpDown
                                  className="size-2.5 shrink-0 text-ink-subtle"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length + 1}
                      className="px-4 py-6 text-center text-xs text-ink-muted"
                    >
                      Query succeeded — 0 rows returned.
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.original.__rowKey}
                      className="hover:bg-recessed/35"
                    >
                      <td className="border-b border-subtle-border bg-surface-subtle/60 px-2 py-2 text-center font-mono text-[11px] text-ink-subtle tabular-nums">
                        {row.original.__idx}
                      </td>
                      {row.getAllCells().map((cell) => {
                        const colIdx = Number(cell.column.id.replace("c_", ""));
                        const kind = colTypes[colIdx] ?? "text";
                        const isNum = kind === "number";
                        const isDate = kind === "date";
                        return (
                          <td
                            key={cell.id}
                            className={`border-b border-subtle-border px-3.5 py-2 text-xs whitespace-nowrap ${
                              isNum
                                ? "text-right font-mono text-ink tabular-nums"
                                : isDate
                                  ? "font-mono text-ink-muted tabular-nums"
                                  : "font-sans text-ink"
                            }`}
                          >
                            <table.FlexRender cell={cell} />
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-subtle-border bg-surface-subtle px-3 py-1.5 text-[11px] text-ink-muted tabular-nums">
            <div className="flex items-center gap-2">
              {elapsedMs !== undefined && (
                <span className="font-mono">{formatDurationMs(elapsedMs)}</span>
              )}
              {rows.length < totalRowsReturned && (
                <span>
                  Showing {formatNumber(rows.length)} of{" "}
                  {formatNumber(totalRowsReturned)} rows
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="font-mono">
                {formatNumber(totalRowsReturned)}{" "}
                {totalRowsReturned === 1 ? "row" : "rows"}
              </span>
              {rows.length > 0 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyTsv()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {copiedTsv ? (
                      <>
                        <Check
                          className="size-3 text-verified"
                          aria-hidden="true"
                        />
                        Copied TSV
                      </>
                    ) : (
                      <>
                        <Copy className="size-3" aria-hidden="true" />
                        Copy TSV
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv("sheetproof-results.csv", columns, rows)
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Download className="size-3" aria-hidden="true" />
                    Export CSV
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
