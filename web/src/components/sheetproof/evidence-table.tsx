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
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useMemo, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatCellValue, formatDurationMs, formatNumber } from "@/lib/format";
import type { MissingFilterValue } from "@/lib/types";

type RowRecord = { __rowKey: string } & Record<string, unknown>;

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

export function EvidenceTable({
  columns,
  rows,
  totalRowsReturned,
  elapsedMs,
  ariaLabel,
  missingFilterValues,
}: {
  columns: string[];
  rows: unknown[][];
  totalRowsReturned: number;
  elapsedMs?: number;
  ariaLabel: string;
  missingFilterValues?: MissingFilterValue[];
}) {
  const [sorting, setSorting] = useState<SortingState>([]);

  const numericCols = useMemo(() => {
    const flags = new Set<number>();
    columns.forEach((_, colIdx) => {
      let hasNum = false;
      for (const r of rows) {
        const val = r[colIdx];
        if (val === null || val === undefined || val === "") continue;
        if (typeof val === "number" && Number.isFinite(val)) {
          hasNum = true;
        } else {
          return;
        }
      }
      if (hasNum) flags.add(colIdx);
    });
    return flags;
  }, [columns, rows]);

  const data = useMemo<RowRecord[]>(() => {
    return rows.map((r, rowIdx) => {
      const rec: RowRecord = {
        __rowKey: `r_${rowIdx}_${columns.length}`,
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
        cell: (ctx) => formatCellValue(ctx.getValue()),
        sortingFn: numericCols.has(idx) ? "basic" : "alphanumeric",
      })),
    [columns, numericCols],
  );

  const table = useTable({
    features,
    columns: columnDefs,
    data,
    state: { sorting },
    onSortingChange: setSorting,
  });

  const hasMissingFilters =
    Array.isArray(missingFilterValues) && missingFilterValues.length > 0;

  return (
    <div className="space-y-2.5">
      {hasMissingFilters && (
        <Alert className="border-warning-border bg-warning-bg text-warning">
          <AlertTriangle
            className="size-4 shrink-0"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <AlertTitle>Giá trị lọc không khớp dữ liệu</AlertTitle>
          <AlertDescription className="text-ink">
            <ul className="mt-1 space-y-1 text-xs">
              {missingFilterValues.map((item) => {
                const key = `${item.column ?? ""}-${item.value ?? ""}-${item.suggestion ?? ""}`;
                return (
                  <li key={key} className="flex flex-wrap items-center gap-1.5">
                    {item.column && (
                      <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink-muted">
                        {item.column}
                      </code>
                    )}
                    <span>
                      không có{" "}
                      <code className="rounded border border-warning-border bg-surface px-1 py-0.5 font-mono text-[11px] font-semibold text-warning">
                        {String(item.value ?? "")}
                      </code>
                    </span>
                    {item.suggestion && (
                      <span className="text-ink-muted">
                        (gợi ý gần đúng:{" "}
                        <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-verified">
                          {item.suggestion}
                        </code>
                        )
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {columns.length === 0 ? (
        <div className="rounded-md border border-hairline bg-surface px-4 py-6 text-center text-xs text-ink-muted">
          Không có cột dữ liệu trả về.
        </div>
      ) : (
        <div className="space-y-1.5">
          <section
            // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide/tall tables
            tabIndex={0}
            aria-label={ariaLabel}
            className="scroll-shadow-y max-h-[400px] overflow-auto rounded-md border border-hairline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead className="sticky top-0 z-10 bg-recessed">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((header) => {
                      const colIdx = Number(header.column.id.replace("c_", ""));
                      const isNum = numericCols.has(colIdx);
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
                          aria-sort={ariaSort}
                          className={`border-b border-hairline px-3 py-2 text-xs font-semibold text-ink whitespace-nowrap ${
                            isNum ? "text-right" : "text-left"
                          }`}
                        >
                          {header.isPlaceholder ? null : (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className={`inline-flex cursor-pointer items-center gap-1 rounded px-0.5 hover:text-verified focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                isNum ? "flex-row-reverse" : ""
                              }`}
                            >
                              <table.FlexRender header={header} />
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
                                  className="size-3 shrink-0 text-ink-muted/60"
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
                      colSpan={columns.length}
                      className="px-4 py-6 text-center text-xs text-ink-muted"
                    >
                      Truy vấn thành công — 0 dòng kết quả.
                    </td>
                  </tr>
                ) : (
                  table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.original.__rowKey}
                      className="hover:bg-recessed/35"
                    >
                      {row.getAllCells().map((cell) => {
                        const colIdx = Number(cell.column.id.replace("c_", ""));
                        const isNum = numericCols.has(colIdx);
                        return (
                          <td
                            key={cell.id}
                            className={`border-b border-hairline/70 px-3 py-2 font-mono text-xs whitespace-nowrap ${
                              isNum
                                ? "text-right text-ink tabular-nums"
                                : "text-ink-muted"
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

          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] text-ink-muted tabular-nums">
            <span>
              Hiển thị {formatNumber(rows.length)} /{" "}
              {formatNumber(totalRowsReturned)} dòng
            </span>
            {elapsedMs !== undefined && (
              <span className="font-mono">{formatDurationMs(elapsedMs)}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
