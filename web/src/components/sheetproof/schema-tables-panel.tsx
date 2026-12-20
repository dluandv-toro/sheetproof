"use client";

import { AlertTriangle, Archive, ChevronDown, Database } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { formatNumber } from "@/lib/format";
import type { ColumnProfileTuple, WorkspaceMeta } from "@/lib/types";

function ColumnRowsTable({
  columns,
  ariaLabel,
  muted = false,
}: {
  columns: ColumnProfileTuple[];
  ariaLabel: string;
  muted?: boolean;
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
            <th className="border-b border-subtle-border px-4 py-2.5 text-left text-[11px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
              Tên cột
            </th>
            <th className="border-b border-subtle-border px-4 py-2.5 text-left text-[11px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
              Kiểu dữ liệu
            </th>
            <th className="border-b border-subtle-border px-4 py-2.5 text-right text-[11px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
              Phân biệt
            </th>
            <th className="border-b border-subtle-border px-4 py-2.5 text-left text-[11px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
              Mẫu giá trị
            </th>
          </tr>
        </thead>
        <tbody>
          {columns.map(([colName, dtype, distinct, samples]) => (
            <tr key={colName} className="hover:bg-recessed/25">
              <td
                className={`border-b border-subtle-border px-4 py-2.5 font-mono text-xs whitespace-nowrap ${
                  muted ? "text-ink-muted" : "font-medium text-ink"
                }`}
              >
                {colName}
              </td>
              <td className="border-b border-subtle-border px-4 py-2.5 font-mono text-xs text-ink-muted whitespace-nowrap">
                {dtype}
              </td>
              <td className="border-b border-subtle-border px-4 py-2.5 text-right font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                {distinct !== null ? formatNumber(distinct) : "—"}
              </td>
              <td className="max-w-[380px] truncate border-b border-subtle-border px-4 py-2.5 font-mono text-[11px] text-ink-muted/90">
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

export function SchemaTablesPanel({ meta }: { meta: WorkspaceMeta }) {
  const tables = meta.tables ?? [];
  const excludedEntries = Object.entries(meta.excluded_tables ?? {});

  return (
    <div className="space-y-7">
      {/* Main tables — Metabase + dbt Docs clean style, no nested vertical scroll */}
      <section className="space-y-3">
        <h2 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
          Bảng dữ liệu chính ({formatNumber(tables.length)})
        </h2>

        {tables.map((tbl) => {
          const userCols = (tbl.columns ?? []).filter(
            ([colName]) => !colName.startsWith("_"),
          );
          const systemCols = (tbl.columns ?? []).filter(([colName]) =>
            colName.startsWith("_"),
          );

          return (
            <article
              key={tbl.name}
              className="overflow-hidden rounded-lg border border-hairline bg-surface"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-subtle-border px-4 py-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <Database
                      className="size-3.5 shrink-0 text-verified"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <h3 className="truncate font-mono text-sm font-semibold text-ink">
                      {tbl.name}
                    </h3>
                  </div>
                  <p className="truncate font-mono text-[11px] text-ink-muted">
                    Nguồn: {tbl.source}
                  </p>
                </div>

                <span className="shrink-0 font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                  {formatNumber(tbl.rows)} dòng ·{" "}
                  {formatNumber(userCols.length)} cột
                  {systemCols.length > 0
                    ? ` (+${formatNumber(systemCols.length)} hệ thống)`
                    : ""}
                </span>
              </div>

              {tbl.order_level && tbl.order_level.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 border-b border-subtle-border bg-warning-bg/50 px-4 py-2 text-xs text-warning">
                  <AlertTriangle
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="font-medium">
                    Cột cấp đơn lặp lại trên từng dòng hàng:
                  </span>
                  <span className="font-mono text-[11px] text-ink">
                    {tbl.order_level.join(", ")}
                  </span>
                </div>
              )}

              <ColumnRowsTable
                columns={userCols}
                ariaLabel={`Cấu trúc cột của bảng ${tbl.name}`}
              />

              {systemCols.length > 0 && (
                <Collapsible defaultOpen={false}>
                  <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between bg-surface-subtle px-4 py-2.5 text-xs text-ink-muted transition-colors hover:bg-recessed/50 hover:text-ink">
                    <span>
                      Xem {formatNumber(systemCols.length)} cột hệ thống
                    </span>
                    <ChevronDown
                      className="size-3.5 shrink-0 transition-transform group-data-[panel-open]:rotate-180"
                      aria-hidden="true"
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="border-t border-subtle-border">
                    <ColumnRowsTable
                      columns={systemCols}
                      ariaLabel={`Các cột hệ thống của bảng ${tbl.name}`}
                      muted
                    />
                  </CollapsibleContent>
                </Collapsible>
              )}
            </article>
          );
        })}
      </section>

      {/* Excluded rows — friendly heading */}
      {excludedEntries.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
            Dòng đã loại bỏ ({formatNumber(excludedEntries.length)})
          </h2>
          <div className="divide-y divide-subtle-border overflow-hidden rounded-lg border border-hairline bg-surface">
            {excludedEntries.map(([exclName, info]) => {
              const reasonEntries = Object.entries(info.reasons ?? {});
              return (
                <div key={exclName} className="space-y-1 px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Archive
                        className="size-3.5 shrink-0 text-warning"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span className="truncate font-mono font-semibold text-ink">
                        {exclName}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-warning tabular-nums whitespace-nowrap">
                      {formatNumber(info.rows)} dòng
                    </span>
                  </div>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ink-muted">
                    <span>
                      Từ{" "}
                      <code className="font-mono text-ink">
                        {info.source_table}
                      </code>
                    </span>
                    {reasonEntries.map(([reason, cnt]) => (
                      <span key={reason} className="font-mono text-[11px]">
                        · {reason}: {formatNumber(cnt)}
                      </span>
                    ))}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
