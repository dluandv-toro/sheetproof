"use client";

import { CheckCircle2, ChevronDown, Database, Filter } from "lucide-react";
import { useMemo, useState } from "react";
import {
  SeverityBadge,
  StatusClassificationBadge,
} from "@/components/sheetproof/status-badge";
import { Badge } from "@/components/ui/badge";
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
      className="max-h-[380px] overflow-auto rounded-md border border-hairline bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10 bg-recessed">
          <tr>
            <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap">
              Nhãn trạng thái
            </th>
            <th className="border-b border-hairline px-3 py-2 text-right text-xs font-semibold text-ink whitespace-nowrap">
              Số dòng
            </th>
            <th className="border-b border-hairline px-3 py-2 text-right text-xs font-semibold text-ink whitespace-nowrap">
              Số đơn
            </th>
            <th className="border-b border-hairline px-3 py-2 text-right text-xs font-semibold text-ink whitespace-nowrap">
              Tiền âm
            </th>
            <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap">
              Khoảng ngày
            </th>
            <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap">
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
                    ? "bg-warning-bg/65 hover:bg-warning-bg"
                    : "hover:bg-recessed/35"
                }
              >
                <td className="border-b border-hairline/70 px-3 py-2 font-mono text-xs font-medium text-ink whitespace-nowrap">
                  {rawLabel}
                </td>
                <td className="border-b border-hairline/70 px-3 py-2 text-right font-mono text-xs text-ink tabular-nums whitespace-nowrap">
                  {formatNumber(asNumber(row.rows))}
                </td>
                <td className="border-b border-hairline/70 px-3 py-2 text-right font-mono text-xs text-ink tabular-nums whitespace-nowrap">
                  {formatNumber(asNumber(row.orders))}
                </td>
                <td className="border-b border-hairline/70 px-3 py-2 text-right font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                  {negShare !== null ? `${(negShare * 100).toFixed(1)}%` : "—"}
                </td>
                <td className="border-b border-hairline/70 px-3 py-2 font-mono text-xs text-ink-muted tabular-nums whitespace-nowrap">
                  {formatDateSpan(
                    typeof row.date_span === "string" ? row.date_span : null,
                  )}
                </td>
                <td className="border-b border-hairline/70 px-3 py-2 whitespace-nowrap">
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
      className="max-h-[380px] overflow-auto rounded-md border border-hairline bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10 bg-recessed">
          <tr>
            <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap">
              File nguồn
            </th>
            <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap">
              Sheet
            </th>
            <th className="border-b border-hairline px-3 py-2 text-right text-xs font-semibold text-ink whitespace-nowrap">
              Dòng
            </th>
            <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap">
              Lý do tách
            </th>
            {extraCols.map((col) => (
              <th
                key={col}
                className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap"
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
                className="hover:bg-recessed/35"
              >
                <td className="border-b border-hairline/70 px-3 py-2 font-mono text-xs text-ink whitespace-nowrap">
                  {srcFile}
                </td>
                <td className="border-b border-hairline/70 px-3 py-2 font-mono text-xs text-ink-muted whitespace-nowrap">
                  {srcSheet || "—"}
                </td>
                <td className="border-b border-hairline/70 px-3 py-2 text-right font-mono text-xs font-medium text-ink tabular-nums whitespace-nowrap">
                  {formatNumber(srcRow)}
                </td>
                <td className="border-b border-hairline/70 px-3 py-2 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1.5 text-xs text-ink">
                    <span>{EXCLUDED_REASON_VI[reason] ?? reason}</span>
                    {EXCLUDED_REASON_VI[reason] && (
                      <code className="rounded bg-recessed px-1 py-0.5 font-mono text-[11px] text-ink-muted">
                        {reason}
                      </code>
                    )}
                  </span>
                </td>
                {extraCols.map((col) => (
                  <td
                    key={col}
                    className="max-w-[240px] truncate border-b border-hairline/70 px-3 py-2 font-mono text-xs text-ink-muted"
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
      className="max-h-[380px] overflow-auto rounded-md border border-hairline bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10 bg-recessed">
          <tr>
            {columns.map((col) => (
              <th
                key={col}
                className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink whitespace-nowrap"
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
              <tr key={rowKey} className="hover:bg-recessed/35">
                {columns.map((col) => {
                  const val = row[col];
                  const isNum = typeof val === "number";
                  return (
                    <td
                      key={col}
                      className={`border-b border-hairline/70 px-3 py-2 font-mono text-xs whitespace-nowrap ${
                        isNum
                          ? "text-right text-ink tabular-nums"
                          : "text-ink-muted"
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
    <article className="rounded-lg border border-hairline bg-surface p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SeverityBadge severity={trap.severity} />
          <code className="rounded bg-recessed px-1.5 py-0.5 font-mono text-xs font-medium text-ink">
            {trap.code}
          </code>
          {trap.table && (
            <Badge
              variant="outline"
              className="max-w-[260px] gap-1 border-hairline bg-canvas text-ink-muted"
            >
              <Database
                className="size-3 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="truncate font-mono text-[11px]">
                {trap.table}
              </span>
            </Badge>
          )}
          {trap.column && (
            <Badge
              variant="outline"
              className="max-w-[200px] border-hairline bg-canvas font-mono text-[11px] text-ink-muted"
            >
              <span className="truncate">{trap.column}</span>
            </Badge>
          )}
        </div>

        {trap.affected_rows > 0 && (
          <span className="shrink-0 font-mono text-xs font-semibold text-ink tabular-nums whitespace-nowrap">
            {formatNumber(trap.affected_rows)} dòng
          </span>
        )}
      </div>

      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-ink">{trap.title}</h3>
        <p className="text-sm leading-relaxed text-ink-muted">{trap.detail}</p>
      </div>

      {hasSamples && isStatusFp && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-ink-muted">
            Đối chiếu hành vi theo từng nhãn trạng thái (hàng tô vàng là nhãn mơ
            hồ cần kiểm tra rulebook):
          </p>
          <StatusFingerprintsTable
            rows={trap.sample_rows}
            label={`Bảng dấu vết nhãn trạng thái ${trap.column ?? ""}`}
          />
        </div>
      )}

      {hasSamples && isExcluded && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-ink-muted">
            Mẫu dòng đã tách phi phá hủy (kèm vết file, sheet và số dòng gốc):
          </p>
          <ExcludedRowsTable
            rows={trap.sample_rows}
            label={`Bảng mẫu dòng đã tách của ${trap.table ?? ""}`}
          />
        </div>
      )}

      {hasSamples && !isStatusFp && !isExcluded && (
        <Collapsible defaultOpen={trap.severity === "high"}>
          <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink hover:text-verified">
            <ChevronDown
              className="size-3.5 transition-transform group-data-[panel-open]:rotate-180"
              aria-hidden="true"
            />
            Xem {trap.sample_rows.length} dòng mẫu bằng chứng
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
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
      <div className="flex items-start gap-3 rounded-lg border border-verified-border bg-verified-bg px-4 py-5">
        <CheckCircle2
          className="mt-0.5 size-5 shrink-0 text-verified"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-verified">
            Không phát hiện bẫy dữ liệu tự động
          </h2>
          <p className="text-sm text-ink-muted">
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
          <Filter className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Xếp theo mức độ nghiêm trọng (0 LLM)</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {filterItems.map((item) => {
            const active = filter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.key)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-hairline bg-surface text-ink-muted hover:bg-recessed hover:text-ink"
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`font-mono tabular-nums ${
                    active ? "text-primary-foreground/85" : "text-ink-muted"
                  }`}
                >
                  {formatNumber(item.count)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-hairline bg-surface px-4 py-8 text-center text-sm text-ink-muted">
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
