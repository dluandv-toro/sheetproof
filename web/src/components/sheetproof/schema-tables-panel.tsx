"use client";

import { AlertTriangle, Archive, Database } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatNumber } from "@/lib/format";
import type { WorkspaceMeta } from "@/lib/types";

export function SchemaTablesPanel({ meta }: { meta: WorkspaceMeta }) {
  const tables = meta.tables ?? [];
  const excludedEntries = Object.entries(meta.excluded_tables ?? {});

  return (
    <div className="space-y-6">
      {/* Main tables */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">
            Bảng dữ liệu chính ({formatNumber(tables.length)})
          </h2>
        </div>

        {tables.map((tbl) => (
          <article
            key={tbl.name}
            className="overflow-hidden rounded-lg border border-hairline bg-surface"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline bg-recessed/35 px-4 py-3">
              <div className="min-w-0 space-y-1">
                <div className="flex min-w-0 items-center gap-2">
                  <Database
                    className="size-4 shrink-0 text-verified"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <h3 className="truncate font-mono text-sm font-semibold text-ink">
                    {tbl.name}
                  </h3>
                </div>
                <p className="truncate font-mono text-xs text-ink-muted">
                  Nguồn: {tbl.source}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Badge
                  variant="outline"
                  className="border-hairline bg-surface font-mono text-xs text-ink tabular-nums whitespace-nowrap"
                >
                  {formatNumber(tbl.rows)} dòng
                </Badge>
                <Badge
                  variant="outline"
                  className="border-hairline bg-surface font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap"
                >
                  {formatNumber(tbl.columns.length)} cột
                </Badge>
              </div>
            </div>

            {tbl.order_level && tbl.order_level.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-hairline bg-warning-bg/60 px-4 py-2 text-xs text-warning">
                <AlertTriangle
                  className="size-3.5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="font-medium">
                  Cột cấp đơn lặp trên dòng hàng:
                </span>
                {tbl.order_level.map((col) => (
                  <code
                    key={col}
                    className="rounded border border-warning-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink"
                  >
                    {col}
                  </code>
                ))}
              </div>
            )}

            <section
              // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide/tall schema tables
              tabIndex={0}
              aria-label={`Cấu trúc cột của bảng ${tbl.name}`}
              className="max-h-[400px] overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead className="sticky top-0 z-10 bg-recessed">
                  <tr>
                    <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap">
                      Tên cột
                    </th>
                    <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap">
                      Kiểu dữ liệu
                    </th>
                    <th className="border-b border-hairline px-3 py-2 text-right text-xs font-semibold text-ink whitespace-nowrap">
                      Phân biệt
                    </th>
                    <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap">
                      Mẫu giá trị
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tbl.columns.map(([colName, dtype, distinct, samples]) => (
                    <tr key={colName} className="hover:bg-recessed/30">
                      <td className="border-b border-hairline/70 px-3 py-2 font-mono text-xs font-medium text-ink whitespace-nowrap">
                        {colName}
                      </td>
                      <td className="border-b border-hairline/70 px-3 py-2 whitespace-nowrap">
                        <code className="rounded bg-recessed px-1.5 py-0.5 font-mono text-[11px] text-ink-muted">
                          {dtype}
                        </code>
                      </td>
                      <td className="border-b border-hairline/70 px-3 py-2 text-right font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                        {distinct !== null ? formatNumber(distinct) : "—"}
                      </td>
                      <td className="max-w-[360px] truncate border-b border-hairline/70 px-3 py-2 font-mono text-xs text-ink-muted">
                        {Array.isArray(samples) && samples.length > 0
                          ? samples.slice(0, 4).join(" • ")
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </article>
        ))}
      </section>

      {/* Excluded tables */}
      {excludedEntries.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-ink">
            Bảng dòng đã tách phi phá hủy (
            {formatNumber(excludedEntries.length)})
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            {excludedEntries.map(([exclName, info]) => (
              <div
                key={exclName}
                className="rounded-lg border border-warning-border bg-warning-bg/35 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Archive
                      className="size-4 shrink-0 text-warning"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="truncate font-mono text-xs font-semibold text-ink">
                      {exclName}
                    </span>
                  </div>
                  <Badge
                    variant="outline"
                    className="border-warning-border bg-surface font-mono text-xs text-warning tabular-nums whitespace-nowrap"
                  >
                    {formatNumber(info.rows)} dòng
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted">
                  Tách từ bảng gốc{" "}
                  <code className="font-mono text-ink">
                    {info.source_table}
                  </code>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(info.reasons ?? {}).map(([reason, cnt]) => (
                    <Badge
                      key={reason}
                      variant="outline"
                      className="border-hairline bg-surface font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap"
                    >
                      {reason}: {formatNumber(cnt)}
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
