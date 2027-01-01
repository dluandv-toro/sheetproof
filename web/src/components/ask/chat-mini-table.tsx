"use client";

import { useMemo } from "react";
import { formatCellValue, formatNumber } from "@/lib/format";

const MAX_ROWS = 8;
const ISO_DATE_RE = /^\d{4}-\d{2}(-\d{2})?/;

type InferredColType = "number" | "date" | "text";

function inferColumnTypes(
  columns: string[],
  rows: unknown[][],
): InferredColType[] {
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
}

/** Borderless inline mini-table rendered inside chat responses (static cells, zero cell animation). */
export function ChatMiniTable({
  columns,
  rows,
  rowCount,
  onOpenProof,
}: {
  columns: string[];
  rows: unknown[][];
  rowCount: number;
  onOpenProof?: () => void;
}) {
  const visibleRows = useMemo(
    () =>
      rows.slice(0, MAX_ROWS).map((cells, idx) => ({
        key: `r_${idx}_${cells.length}`,
        cells,
      })),
    [rows],
  );
  const colDefs = useMemo(() => {
    const seen = new Map<string, number>();
    return columns.map((name, pos) => {
      const count = (seen.get(name) ?? 0) + 1;
      seen.set(name, count);
      return {
        key: count === 1 ? name : `${name}#${count}`,
        name,
        pos,
      };
    });
  }, [columns]);
  const colTypes = useMemo(
    () =>
      inferColumnTypes(
        columns,
        visibleRows.map((r) => r.cells),
      ),
    [columns, visibleRows],
  );

  if (columns.length === 0) return null;

  const isTruncated = rowCount > visibleRows.length;

  return (
    <div className="overflow-hidden rounded-lg border border-hairline bg-surface">
      <section
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide tables
        tabIndex={0}
        aria-label="Compact result table"
        className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              {colDefs.map((col) => {
                const isNum = colTypes[col.pos] === "number";
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`border-b border-subtle-border bg-surface-subtle px-3 py-2 text-[11px] font-medium whitespace-nowrap text-ink-muted ${
                      isNum ? "text-right" : "text-left"
                    }`}
                  >
                    {col.name}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-3 py-4 text-center text-xs text-ink-muted"
                >
                  0 rows returned.
                </td>
              </tr>
            ) : (
              visibleRows.map((row, rowIdx) => (
                <tr key={row.key} className="hover:bg-recessed/30">
                  {colDefs.map((col) => {
                    const kind = colTypes[col.pos] ?? "text";
                    const isNum = kind === "number";
                    const isDate = kind === "date";
                    const isLastRow = rowIdx === visibleRows.length - 1;
                    return (
                      <td
                        key={`${row.key}:${col.key}`}
                        className={`px-3 py-1.5 whitespace-nowrap ${
                          isLastRow ? "" : "border-b border-subtle-border"
                        } ${
                          isNum
                            ? "text-right font-mono text-ink tabular-nums"
                            : isDate
                              ? "font-mono text-ink-muted tabular-nums"
                              : "font-sans text-ink"
                        }`}
                      >
                        {formatCellValue(row.cells[col.pos])}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      {isTruncated && (
        <div className="border-t border-subtle-border bg-surface-subtle px-3 py-1.5 text-[11px] text-ink-muted tabular-nums">
          {onOpenProof ? (
            <button
              type="button"
              onClick={onOpenProof}
              className="cursor-pointer text-left text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Showing {formatNumber(visibleRows.length)} of{" "}
              {formatNumber(rowCount)} rows — open SQL Proof for the full table
            </button>
          ) : (
            <span>
              Showing {formatNumber(visibleRows.length)} of{" "}
              {formatNumber(rowCount)} rows — open SQL Proof for the full table
            </span>
          )}
        </div>
      )}
    </div>
  );
}
