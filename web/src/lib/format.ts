/** Consistent en-US locale formatting helpers for numbers, currency, durations, and dates. */

const enNumberFmt = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

const enIntFmt = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return Number.isInteger(value)
    ? enIntFmt.format(value)
    : enNumberFmt.format(value);
}

export function formatVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${enIntFmt.format(Math.round(value))} ₫`;
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${ms.toFixed(ms < 100 ? 1 : 0)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatConfidence(
  confidence: number | null | undefined,
): string {
  if (
    confidence === null ||
    confidence === undefined ||
    !Number.isFinite(confidence)
  ) {
    return "—";
  }
  return `${Math.round(confidence * 100)}%`;
}

export function formatDateSpan(span: string | null | undefined): string {
  if (!span) return "—";
  return span
    .replace(/[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?/g, "")
    .replace("..", " → ");
}

export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
