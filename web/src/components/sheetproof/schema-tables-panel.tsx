"use client";

import {
  AlertTriangle,
  ArchiveX,
  Calendar,
  ChevronDown,
  Table2,
} from "lucide-react";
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
import type { ColumnProfileTuple, WorkspaceMeta } from "@/lib/types";

const UNION_SOURCE_RE = /^UNION of \d+ tables?:\s*(.+)$/i;

const EXCLUDED_REASON_VI: Record<string, string> = {
  total_row: "Dòng tổng cộng",
  footer_note: "Ghi chú cuối trang",
  repeated_header: "Tiêu đề lặp lại",
  shape_outlier: "Lệch cấu trúc cột",
  duplicate_export_row: "Trùng lặp",
};

function parseUnionSources(source: string): string[] | null {
  const match = UNION_SOURCE_RE.exec(source.trim());
  if (!match) return null;
  const parts = match[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length >= 2 ? parts : null;
}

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
  const totalExcludedRows = excludedEntries.reduce(
    (sum, [, info]) => sum + (info.rows ?? 0),
    0,
  );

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
          const unionSources = parseUnionSources(tbl.source ?? "");
          const isCalendar = tbl.name === "calendar";

          return (
            <article
              key={tbl.name}
              className="overflow-hidden rounded-lg border border-hairline bg-surface"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-subtle-border px-4 py-3">
                <div className="min-w-0 space-y-0.5">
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
                          Tổng hợp từ {formatNumber(unionSources.length)} nguồn
                        </span>
                        <ChevronDown className="size-3" aria-hidden="true" />
                      </PopoverTrigger>
                      <PopoverContent
                        side="bottom"
                        align="start"
                        className="w-72 p-0"
                      >
                        <div className="border-b border-subtle-border px-3 py-2 text-[11px] font-medium text-ink">
                          {formatNumber(unionSources.length)} nguồn hợp nhất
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
                      Nguồn: {tbl.source}
                    </p>
                  )}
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

      {/* Excluded rows — single collapsed summary table with explicit Vietnamese reason labels */}
      {excludedEntries.length > 0 && (
        <section className="space-y-3">
          <Collapsible
            defaultOpen={false}
            className="overflow-hidden rounded-lg border border-hairline bg-surface"
          >
            <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-recessed/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <div className="flex min-w-0 items-center gap-2">
                <ArchiveX
                  className="size-4 shrink-0 text-warning"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-ink">
                  Dòng đã loại bỏ
                </span>
                <span className="font-mono text-xs text-ink-muted tabular-nums">
                  · {formatNumber(excludedEntries.length)} bảng ·{" "}
                  {formatNumber(totalExcludedRows)} dòng
                </span>
              </div>
              <ChevronDown
                className="size-4 shrink-0 text-ink-muted transition-transform group-data-[panel-open]:rotate-180"
                aria-hidden="true"
              />
            </CollapsibleTrigger>

            <CollapsibleContent className="border-t border-subtle-border">
              <section
                // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide summary table
                tabIndex={0}
                aria-label="Bảng tổng hợp các dòng đã loại bỏ"
                className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <table className="w-full border-separate border-spacing-0 text-xs">
                  <thead className="bg-surface-subtle">
                    <tr>
                      <th className="border-b border-subtle-border px-4 py-2.5 text-left text-[11px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
                        Bảng
                      </th>
                      <th className="border-b border-subtle-border px-3 py-2.5 text-right text-[11px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
                        Trùng lặp
                      </th>
                      <th className="border-b border-subtle-border px-3 py-2.5 text-left text-[11px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
                        Lý do khác
                      </th>
                      <th className="border-b border-subtle-border px-4 py-2.5 text-right text-[11px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
                        Tổng
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {excludedEntries.map(([exclName, info]) => {
                      const reasons = info.reasons ?? {};
                      const dupCount = Number(
                        reasons.duplicate_export_row ?? 0,
                      );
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
                                  <span
                                    key={reason}
                                    className="whitespace-nowrap"
                                  >
                                    {EXCLUDED_REASON_VI[reason] ?? reason}:{" "}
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
            </CollapsibleContent>
          </Collapsible>
        </section>
      )}
    </div>
  );
}
