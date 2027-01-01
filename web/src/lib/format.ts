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
    .replaceAll("..", " → ");
}

export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Compact relative timestamp (e.g. "now", "2m", "11h", "2d", "1mo", "1y"). */
export function formatRelativeTimeShort(
  iso: string | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return "now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 2_592_000) return `${Math.floor(diffSec / 86_400)}d`;
  if (diffSec < 31_536_000) return `${Math.floor(diffSec / 2_592_000)}mo`;
  return `${Math.floor(diffSec / 31_536_000)}y`;
}

/** Strips raw markdown fence leaks from Guard 2 HTTP 400 error details. */
export function formatGuard2Detail(detail: string | null | undefined): string {
  const trimmed = (detail ?? "").trim();
  if (!trimmed) {
    return "Only a single read-only SELECT query is allowed inside the sandbox.";
  }
  if (/need one read-only SELECT query/i.test(trimmed)) {
    return "Only a single read-only SELECT query is allowed (writes, DDL, and file-reading operations are blocked).";
  }
  return trimmed
    .replaceAll(/```\s*sql\s*```/gi, "SQL")
    .replaceAll("```", "")
    .trim();
}
