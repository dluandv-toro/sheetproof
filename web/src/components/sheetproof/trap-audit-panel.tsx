"use client";

import { CheckCircle2, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import {
  SeverityBadge,
  StatusClassificationBadge,
} from "@/components/sheetproof/status-badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { formatCellValue, formatDateSpan, formatNumber } from "@/lib/format";
import type { TrapSeverity, TrapWarning } from "@/lib/types";

const SEVERITY_RANK: Record<TrapSeverity, number> = {
  high: 0,
  warning: 1,
  info: 2,
};

const EXCLUDED_REASON_VI: Record<string, string> = {
  total_row: "Dòng tổng cộng",
  footer_note: "Ghi chú cuối trang",
  repeated_header: "Tiêu đề lặp lại",
  shape_outlier: "Lệch cấu trúc cột",
  duplicate_export_row: "Dòng xuất trùng lặp",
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
      className="max-h-[380px] overflow-auto border-t border-hairline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10 bg-[#fafaf8]">
          <tr>
            <th className="border-r border-b border-subtle-border px-4 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap">
              Nhãn trạng thái
            </th>
            <th className="border-r border-b border-subtle-border px-3 py-2 text-right text-[11px] font-medium text-ink-muted whitespace-nowrap">
              Số dòng
            </th>
            <th className="border-r border-b border-subtle-border px-3 py-2 text-right text-[11px] font-medium text-ink-muted whitespace-nowrap">
              Số đơn
            </th>
            <th className="border-r border-b border-subtle-border px-3 py-2 text-right text-[11px] font-medium text-ink-muted whitespace-nowrap">
              Tiền âm
            </th>
            <th className="border-r border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap">
              Khoảng ngày
            </th>
            <th className="border-b border-subtle-border px-4 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap">
              Phân loại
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
                    ? "bg-[#fffbeb]/55 hover:bg-[#fffbeb]"
                    : "hover:bg-recessed/30"
                }
              >
                <td className="border-r border-b border-subtle-border px-4 py-2 font-sans font-medium text-ink whitespace-nowrap">
                  {rawLabel}
                </td>
                <td className="border-r border-b border-subtle-border px-3 py-2 text-right font-mono text-ink tabular-nums whitespace-nowrap">
                  {formatNumber(asNumber(row.rows))}
                </td>
                <td className="border-r border-b border-subtle-border px-3 py-2 text-right font-mono text-ink tabular-nums whitespace-nowrap">
                  {formatNumber(asNumber(row.orders))}
                </td>
                <td className="border-r border-b border-subtle-border px-3 py-2 text-right font-mono text-ink-muted tabular-nums whitespace-nowrap">
                  {negShare !== null ? `${(negShare * 100).toFixed(1)}%` : "—"}
                </td>
                <td className="border-r border-b border-subtle-border px-3 py-2 font-mono text-ink-muted tabular-nums whitespace-nowrap">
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
}: {
  rows: Array<Record<string, unknown>>;
  label: string;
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
      className="max-h-[340px] overflow-auto border-t border-subtle-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10 bg-[#fafaf8]">
          <tr>
            <th className="border-r border-b border-subtle-border px-4 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap">
              File nguồn
            </th>
            <th className="border-r border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap">
              Sheet
            </th>
            <th className="border-r border-b border-subtle-border px-3 py-2 text-right text-[11px] font-medium text-ink-muted whitespace-nowrap">
              Dòng
            </th>
            <th className="border-r border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap">
              Lý do tách
            </th>
            {extraCols.map((col) => (
              <th
                key={col}
                className="border-r border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap last:border-r-0"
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
                <td className="border-r border-b border-subtle-border px-4 py-2 font-mono text-ink whitespace-nowrap">
                  {srcFile}
                </td>
                <td className="border-r border-b border-subtle-border px-3 py-2 font-mono text-ink-muted whitespace-nowrap">
                  {srcSheet || "—"}
                </td>
                <td className="border-r border-b border-subtle-border px-3 py-2 text-right font-mono font-medium text-ink tabular-nums whitespace-nowrap">
                  {formatNumber(srcRow)}
                </td>
                <td className="border-r border-b border-subtle-border px-3 py-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5 text-ink">
                    <span>{EXCLUDED_REASON_VI[reason] ?? reason}</span>
                    {EXCLUDED_REASON_VI[reason] && (
                      <span className="font-mono text-[11px] text-ink-muted">
                        ({reason})
                      </span>
                    )}
                  </span>
                </td>
                {extraCols.map((col) => (
                  <td
                    key={col}
                    className="max-w-[240px] truncate border-r border-b border-subtle-border px-3 py-2 text-ink-muted last:border-r-0"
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
  const columns = useMemo(() => {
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
    return list;
  }, [rows]);

  if (columns.length === 0) return null;

  return (
    <section
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for wide/tall tables
      tabIndex={0}
      aria-label={label}
      className="max-h-[340px] overflow-auto border-t border-subtle-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10 bg-[#fafaf8]">
          <tr>
            {columns.map((col) => (
              <th
                key={col}
                className="border-r border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium text-ink-muted whitespace-nowrap last:border-r-0"
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowKey = JSON.stringify(row);
            return (
              <tr key={rowKey} className="hover:bg-recessed/30">
                {columns.map((col) => {
                  const val = row[col];
                  const isNum = typeof val === "number";
                  return (
                    <td
                      key={col}
                      className={`border-r border-b border-subtle-border px-3 py-2 whitespace-nowrap last:border-r-0 ${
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

function TrapCard({ trap }: { trap: TrapWarning }) {
  const isStatusFp = trap.code === "STATUS_FINGERPRINTS";
  const isExcluded =
    trap.code === "EXCLUDED_SUMMARY_ROWS" ||
    trap.code === "DUPLICATE_EXPORT_ROWS";
  const hasSamples = trap.sample_rows && trap.sample_rows.length > 0;

  return (
    <article className="overflow-hidden rounded-lg border border-hairline bg-surface">
      <div className="space-y-1.5 px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <SeverityBadge severity={trap.severity} />
            <span className="text-ink-muted/50">·</span>
            <code className="font-mono text-[11px] text-ink-muted">
              {trap.code}
            </code>
            {trap.table && (
              <>
                <span className="text-ink-muted/50">·</span>
                <span className="truncate font-mono text-[11px] text-ink-muted">
                  {trap.table}
                  {trap.column ? `.${trap.column}` : ""}
                </span>
              </>
            )}
          </div>

          {trap.affected_rows > 0 && (
            <span className="shrink-0 font-mono text-xs font-medium text-ink tabular-nums whitespace-nowrap">
              {formatNumber(trap.affected_rows)} dòng
            </span>
          )}
        </div>

        <h3 className="text-sm font-semibold text-ink">{trap.title}</h3>
        <p className="text-xs leading-relaxed text-ink-muted">{trap.detail}</p>
      </div>

      {hasSamples && isStatusFp && (
        <StatusFingerprintsTable
          rows={trap.sample_rows}
          label={`Bảng dấu vết nhãn trạng thái ${trap.column ?? ""}`}
        />
      )}

      {hasSamples && isExcluded && (
        <Collapsible defaultOpen={false}>
          <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between border-t border-subtle-border bg-[#fafaf8] px-4 py-2 text-xs text-ink-muted transition-colors hover:bg-recessed/50 hover:text-ink">
            <span>
              Xem {formatNumber(trap.sample_rows.length)} dòng mẫu đã tách (kèm
              vết file, sheet và dòng gốc)
            </span>
            <ChevronDown
              className="size-3.5 shrink-0 transition-transform group-data-[panel-open]:rotate-180"
              aria-hidden="true"
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ExcludedRowsTable
              rows={trap.sample_rows}
              label={`Bảng mẫu dòng đã tách của ${trap.table ?? ""}`}
            />
          </CollapsibleContent>
        </Collapsible>
      )}

      {hasSamples && !isStatusFp && !isExcluded && (
        <Collapsible defaultOpen={trap.severity === "high"}>
          <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between border-t border-subtle-border bg-[#fafaf8] px-4 py-2 text-xs text-ink-muted transition-colors hover:bg-recessed/50 hover:text-ink">
            <span>
              Xem {formatNumber(trap.sample_rows.length)} dòng mẫu bằng chứng
            </span>
            <ChevronDown
              className="size-3.5 shrink-0 transition-transform group-data-[panel-open]:rotate-180"
              aria-hidden="true"
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <GenericSampleTable
              rows={trap.sample_rows}
              label={`Bảng mẫu của cảnh báo ${trap.code}`}
            />
          </CollapsibleContent>
        </Collapsible>
      )}
    </article>
  );
}

export function TrapAuditPanel({ traps }: { traps: TrapWarning[] }) {
  const [filter, setFilter] = useState<"all" | TrapSeverity>("all");

  const sorted = useMemo(() => {
    return [...traps].sort((a, b) => {
      const rankDiff =
        (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
      if (rankDiff !== 0) return rankDiff;
      return (b.affected_rows ?? 0) - (a.affected_rows ?? 0);
    });
  }, [traps]);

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

  const filtered = useMemo(() => {
    if (filter === "all") return sorted;
    return sorted.filter((t) => t.severity === filter);
  }, [filter, sorted]);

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
            Không phát hiện bẫy dữ liệu tự động
          </h2>
          <p className="text-xs text-ink-muted">
            Bộ quét 0-LLM không thấy dòng tổng cộng lẫn dữ liệu, dòng xuất trùng
            hay nhãn trạng thái mơ hồ nào trong sổ này.
          </p>
        </div>
      </div>
    );
  }

  const filterItems: Array<{
    key: "all" | TrapSeverity;
    label: string;
    count: number;
  }> = [
    { key: "all", label: "Tất cả", count: counts.all },
    { key: "high", label: "Cần xử lý", count: counts.high },
    { key: "warning", label: "Cần lưu ý", count: counts.warning },
    { key: "info", label: "Thông tin", count: counts.info },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          {filterItems.map((item) => {
            const active = filter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.key)}
                className={`inline-flex cursor-pointer items-center gap-1.5 pb-1 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "border-b-2 border-ink font-medium text-ink"
                    : "border-b-2 border-transparent text-ink-muted hover:text-ink"
                }`}
              >
                <span>{item.label}</span>
                <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                  {formatNumber(item.count)}
                </span>
              </button>
            );
          })}
        </div>

        <span className="text-[11px] text-ink-muted">
          Quét tự động 0-LLM · ưu tiên nhãn mơ hồ
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-hairline bg-surface px-4 py-8 text-center text-xs text-ink-muted">
          Không có cảnh báo nào ở mức độ này.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((trap, idx) => (
            <TrapCard
              key={`${trap.code}-${trap.table ?? ""}-${trap.column ?? ""}-${idx}`}
              trap={trap}
            />
          ))}
        </div>
      )}
    </div>
  );
}
