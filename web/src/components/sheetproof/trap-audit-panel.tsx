"use client";

import { CheckCircle2, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { StatusClassificationBadge } from "@/components/sheetproof/status-badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { formatCellValue, formatDateSpan, formatNumber } from "@/lib/format";
import type { TrapSeverity, TrapWarning } from "@/lib/types";

const SEVERITY_ORDER: TrapSeverity[] = ["high", "warning", "info"];

const GROUP_META: Record<
  TrapSeverity,
  { label: string; dotClass: string; textClass: string }
> = {
  high: {
    label: "Cần xử lý",
    dotClass: "bg-danger",
    textClass: "text-danger",
  },
  warning: {
    label: "Cần lưu ý",
    dotClass: "bg-warning",
    textClass: "text-warning",
  },
  info: {
    label: "Thông tin",
    dotClass: "bg-info",
    textClass: "text-info",
  },
};

const EXCLUDED_REASON_VI: Record<string, string> = {
  total_row: "Dòng tổng cộng",
  footer_note: "Ghi chú cuối trang",
  repeated_header: "Tiêu đề lặp lại",
  shape_outlier: "Lệch cấu trúc cột",
  duplicate_export_row: "Dòng xuất trùng lặp",
};

const SAMPLE_HEADER_VI: Record<string, string> = {
  product: "Mặt hàng",
  lines: "Số dòng",
  p95_p05_ratio: "Tỷ lệ lệch",
  min_price: "Giá thấp nhất",
  max_price: "Giá cao nhất",
  p05: "Phân vị 5%",
  p95: "Phân vị 95%",
  column: "Cột",
  table: "Bảng",
  count: "Số lượng",
  rows: "Số dòng",
};

const GROUP_TITLE_VI: Record<string, string> = {
  EXCLUDED_SUMMARY_ROWS: "Các dòng ghi chú / tổng cộng đã loại bỏ",
  DUPLICATE_EXPORT_ROWS: "Các dòng trùng lặp đã loại bỏ",
  ORDER_LEVEL_REPEAT: "Cột cấp đơn lặp lại trên từng dòng hàng",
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

function friendlyTrapTitle(trap: TrapWarning): string {
  if (trap.code === "STATUS_FINGERPRINTS") {
    const ambiguousCount = (trap.sample_rows ?? []).filter(
      (r) => String(r.classification ?? "").toLowerCase() === "ambiguous",
    ).length;
    return ambiguousCount > 0
      ? `Trạng thái không đồng nhất (${formatNumber(ambiguousCount)} nhãn cần đối chiếu)`
      : "Trạng thái không đồng nhất";
  }
  if (trap.code === "EXCLUDED_SUMMARY_ROWS") {
    return trap.affected_rows > 0
      ? `${formatNumber(trap.affected_rows)} dòng ghi chú đã loại bỏ`
      : "Các dòng ghi chú đã loại bỏ";
  }
  if (trap.code === "DUPLICATE_EXPORT_ROWS") {
    return trap.affected_rows > 0
      ? `${formatNumber(trap.affected_rows)} dòng trùng lặp đã loại bỏ`
      : "Các dòng trùng lặp đã loại bỏ";
  }
  if (trap.code === "ORDER_LEVEL_REPEAT") {
    return "Cột cấp đơn lặp lại trên từng dòng hàng";
  }
  return trap.title;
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
      className="max-h-[380px] overflow-auto border-t border-subtle-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10 bg-surface-subtle">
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
                    ? "bg-warning-bg/60 hover:bg-warning-bg"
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
        <thead className="sticky top-0 z-10 bg-surface-subtle">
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
      className="max-h-[340px] overflow-auto border-t border-subtle-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10 bg-surface-subtle">
          <tr>
            {columns.map((col) => {
              const isNum = numericCols.has(col);
              return (
                <th
                  key={col}
                  className={`border-r border-b border-subtle-border px-3 py-2 text-[11px] font-medium text-ink-muted whitespace-nowrap last:border-r-0 ${
                    isNum ? "text-right" : "text-left"
                  }`}
                >
                  {SAMPLE_HEADER_VI[col] ?? col}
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

/** Linear-style flat trap row inside a grouped severity surface. */
function TrapRow({ trap }: { trap: TrapWarning }) {
  const isStatusFp = trap.code === "STATUS_FINGERPRINTS";
  const isExcluded =
    trap.code === "EXCLUDED_SUMMARY_ROWS" ||
    trap.code === "DUPLICATE_EXPORT_ROWS";
  const hasSamples = trap.sample_rows && trap.sample_rows.length > 0;
  const meta = GROUP_META[trap.severity] ?? GROUP_META.info;

  return (
    <article className="bg-surface">
      <div className="px-4 py-3 transition-colors hover:bg-recessed/25">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              className={`size-2 shrink-0 rounded-full ${meta.dotClass}`}
              aria-hidden="true"
            />
            <h3 className="text-sm font-medium text-ink">
              {friendlyTrapTitle(trap)}
            </h3>
            <code className="font-mono text-[10px] text-ink-muted/55">
              {trap.code}
            </code>
            {trap.table && (
              <span className="truncate font-mono text-[11px] text-ink-muted">
                · {trap.table}
                {trap.column ? `.${trap.column}` : ""}
              </span>
            )}
          </div>

          {trap.affected_rows > 0 && (
            <span className="shrink-0 font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
              {formatNumber(trap.affected_rows)} dòng
            </span>
          )}
        </div>

        <p className="mt-1 pl-4 text-xs leading-relaxed text-ink-muted">
          {trap.detail}
        </p>
      </div>

      {hasSamples && isStatusFp && (
        <StatusFingerprintsTable
          rows={trap.sample_rows}
          label={`Bảng dấu vết nhãn trạng thái ${trap.column ?? ""}`}
        />
      )}

      {hasSamples && isExcluded && (
        <Collapsible defaultOpen={false}>
          <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between border-t border-subtle-border bg-surface-subtle px-4 py-2 text-xs text-ink-muted transition-colors hover:bg-recessed/50 hover:text-ink">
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
          <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between border-t border-subtle-border bg-surface-subtle px-4 py-2 text-xs text-ink-muted transition-colors hover:bg-recessed/50 hover:text-ink">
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

/** Collapsed flat row grouping >= 2 identical trap codes across tables. */
function GroupedTrapRow({
  code,
  severity,
  items,
}: {
  code: string;
  severity: TrapSeverity;
  items: TrapWarning[];
}) {
  const meta = GROUP_META[severity] ?? GROUP_META.info;
  const totalAffected = items.reduce(
    (sum, t) => sum + (t.affected_rows ?? 0),
    0,
  );
  const title = GROUP_TITLE_VI[code] ?? items[0]?.title ?? code;

  return (
    <Collapsible defaultOpen={false} className="bg-surface">
      <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-recessed/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span
            className={`size-2 shrink-0 rounded-full ${meta.dotClass}`}
            aria-hidden="true"
          />
          <span className="text-sm font-medium text-ink">{title}</span>
          <code className="font-mono text-[10px] text-ink-muted/55">
            {code}
          </code>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            · {formatNumber(items.length)} bảng
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 text-ink-muted">
          {totalAffected > 0 && (
            <span className="font-mono text-xs tabular-nums whitespace-nowrap">
              {formatNumber(totalAffected)} dòng
            </span>
          )}
          <ChevronDown
            className="size-4 shrink-0 transition-transform group-data-[panel-open]:rotate-180"
            aria-hidden="true"
          />
        </div>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div className="divide-y divide-subtle-border border-t border-subtle-border bg-surface-subtle/50 pl-4">
          {items.map((trap, idx) => (
            <TrapRow
              key={`${trap.code}-${trap.table ?? ""}-${trap.column ?? ""}-${idx}`}
              trap={trap}
            />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function TrapAuditPanel({ traps }: { traps: TrapWarning[] }) {
  const [filter, setFilter] = useState<"all" | TrapSeverity>("all");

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
          .filter((t) => t.severity === sev)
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
  }, [filter, traps]);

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
            Không phát hiện bẫy dữ liệu
          </h2>
          <p className="text-xs text-ink-muted">
            Không thấy dòng tổng cộng lẫn dữ liệu, dòng trùng lặp hay nhãn trạng
            thái bất thường nào trong sổ này.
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
    <div className="space-y-4">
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
      </div>

      {grouped.length === 0 ? (
        <div className="rounded-lg border border-hairline bg-surface px-4 py-8 text-center text-xs text-ink-muted">
          Không có cảnh báo nào ở mức độ này.
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map((group) => {
            const meta = GROUP_META[group.severity];
            return (
              <section key={group.severity} className="space-y-2">
                <div className="flex items-center gap-2 px-1 text-xs font-medium text-ink">
                  <span
                    className={`size-2 shrink-0 rounded-full ${meta.dotClass}`}
                    aria-hidden="true"
                  />
                  <span>{meta.label}</span>
                  <span className="font-mono text-[11px] font-normal text-ink-muted tabular-nums">
                    {formatNumber(group.rawCount)}
                  </span>
                </div>

                <div className="divide-y divide-subtle-border overflow-hidden rounded-lg border border-hairline bg-surface">
                  {group.entries.map((entry, idx) =>
                    entry.kind === "group" ? (
                      <GroupedTrapRow
                        key={`group-${group.severity}-${entry.code}`}
                        code={entry.code}
                        severity={group.severity}
                        items={entry.items}
                      />
                    ) : (
                      <TrapRow
                        key={`${entry.trap.code}-${entry.trap.table ?? ""}-${entry.trap.column ?? ""}-${idx}`}
                        trap={entry.trap}
                      />
                    ),
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
