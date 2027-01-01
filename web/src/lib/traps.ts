/** Deterministic frontend English renderer for all 20 backend TrapWarning codes. */

import { formatNumber } from "./format.ts";
import type { TrapWarning } from "./types.ts";

export const EXCLUDED_REASON_EN: Record<string, string> = {
  total_row: "Total row",
  footer_note: "Footer note",
  repeated_header: "Repeated header",
  shape_outlier: "Column shape mismatch",
  duplicate_export_row: "Duplicate export row",
};

export const SAMPLE_HEADER_EN: Record<string, string> = {
  product: "Item",
  product_name: "Item",
  lines: "Rows",
  total_lines: "Total rows",
  outlier_lines: "Outlier rows",
  p95_p05_ratio: "P95/P05 ratio",
  max_min_ratio: "Max/Min ratio",
  min_price: "Min price",
  max_price: "Max price",
  p05: "5th pct",
  p95: "95th pct",
  column: "Column",
  table: "Table",
  count: "Count",
  rows: "Rows",
  value: "Value",
  suggestion: "Closest match",
  line: "Line",
  error_type: "Error",
  error_message: "Reason",
  csv_line: "Raw CSV line",
};

export const GROUP_TITLE_EN: Record<string, string> = {
  EXCLUDED_SUMMARY_ROWS: "Summary & footer rows excluded",
  DUPLICATE_EXPORT_ROWS: "Duplicate export rows excluded",
  ORDER_LEVEL_REPEAT: "Order-level amount repeated across line items",
};

const NON_ASCII_RE = /[^\x20-\x7E]/;

function humanizeCode(code: string): string {
  const cleaned = String(code ?? "")
    .trim()
    .replaceAll("_", " ")
    .toLowerCase();
  if (!cleaned) return "Data quality warning";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function fmtRows(count: number | null | undefined): string {
  return formatNumber(count && count > 0 ? count : 0);
}

function rowWord(count: number | null | undefined): string {
  return count === 1 ? "row" : "rows";
}

function tableLabel(trap: TrapWarning): string {
  return trap.table ? `table "${trap.table}"` : "this workspace";
}

function excludedTarget(trap: TrapWarning): string {
  if (!trap.table) return "__excluded";
  return trap.table.endsWith("__excluded")
    ? trap.table
    : `${trap.table}__excluded`;
}

/** Double-quote a DuckDB identifier safely (escapes embedded quotes and preserves Vietnamese/spaces). */
export function quoteSqlIdent(name: string): string {
  return `"${String(name).replaceAll('"', '""')}"`;
}

/** Build a safe read-only DuckDB query for inspecting a specific TrapWarning in SQL Playground. */
export function buildTrapInspectSql(trap: TrapWarning): string | null {
  const table = trap.table?.trim();
  if (!table) return null;

  switch (trap.code) {
    case "STATUS_FINGERPRINTS": {
      const col = trap.column?.trim();
      if (!col) return null;
      return `SELECT ${quoteSqlIdent(col)}, COUNT(*) AS rows\nFROM ${quoteSqlIdent(table)}\nGROUP BY 1\nORDER BY 2 DESC;`;
    }
    case "EXCLUDED_SUMMARY_ROWS":
    case "DUPLICATE_EXPORT_ROWS": {
      const excl = table.endsWith("__excluded") ? table : `${table}__excluded`;
      return `SELECT *\nFROM ${quoteSqlIdent(excl)}\nLIMIT 50;`;
    }
    case "MIXED_UNIT_PRICE_SPREAD":
      return `SELECT *\nFROM ${quoteSqlIdent(table)}\nLIMIT 50;`;
    default:
      return null;
  }
}

/** Map all 20 backend TrapWarning codes to clean English title/detail strings without editing src/traps.py. */
export function formatTrapCopy(trap: TrapWarning): {
  title: string;
  detail: string;
} {
  const rows = trap.affected_rows ?? 0;
  const rowsText = fmtRows(rows);
  const rw = rowWord(rows);
  const tbl = tableLabel(trap);
  const col = trap.column ?? "";
  const samples = trap.sample_rows ?? [];

  switch (trap.code) {
    case "EXCLUDED_SUMMARY_ROWS":
      return {
        title:
          rows > 0
            ? `${rowsText} non-transaction ${rw} excluded`
            : "Summary & footer rows excluded",
        detail: `Separated ${rowsText} non-transaction ${rw} (totals, repeated headers, footers, or malformed shapes) non-destructively into "${excludedTarget(trap)}" with original file, sheet, and row provenance intact.`,
      };

    case "DUPLICATE_EXPORT_ROWS":
      return {
        title:
          rows > 0
            ? `${rowsText} duplicate ${rw} excluded`
            : "Duplicate export rows detected",
        detail: `Found ${rowsText} exact duplicate ${rw} in ${tbl}. Duplicates were isolated in "${excludedTarget(trap)}" when ingested to prevent double-counting revenue or quantities.`,
      };

    case "MALFORMED_CSV_ROWS":
      return {
        title:
          rows > 0
            ? `${rowsText} malformed CSV ${rw} skipped`
            : "Malformed CSV rows skipped during import",
        detail: `DuckDB rejected ${rowsText} malformed ${rw} while importing ${tbl}. Review the sample lines below — totals may be incomplete until the source CSV is fixed.`,
      };

    case "CONTINUATION_BLANK_FILL":
      return {
        title:
          rows > 0
            ? `Forward-filled ${rowsText} continuation ${rw}`
            : "Continuation rows forward-filled",
        detail: `In ${tbl}, ${rowsText} merged-order line ${rw} had blank order-level cells (order ID, date, or customer) and inherited values from the leading row.`,
      };

    case "ORDER_LEVEL_REPEAT":
      return {
        title: col
          ? `Order-level column "${col}" repeats on line items`
          : "Order-level amount repeats on line items",
        detail: `Column ${col ? `"${col}"` : "in this table"} stores one value per order repeated across child line items (${rowsText} ${rw} in multi-line orders). Avoid calling SUM() directly across line items.`,
      };

    case "NON_ITEM_ADJUST_LINES":
      return {
        title:
          rows > 0
            ? `${rowsText} adjustment / fee ${rw} detected`
            : "Non-item adjustment lines detected",
        detail: `Table ${trap.table ? `"${trap.table}"` : "data"} contains ${rowsText} non-product ${rw} (vouchers, discounts, shipping fees, loyalty points, or missing quantity/unit price). Separate these per your rulebook when computing sales.`,
      };

    case "MIXED_UNIT_PRICE_SPREAD": {
      const itemCount = samples.length;
      const firstProduct = samples[0]?.product
        ? String(samples[0].product)
        : null;
      return {
        title:
          itemCount > 0
            ? `Unit price spread >3× on ${formatNumber(itemCount)} ${itemCount === 1 ? "item" : "items"}`
            : "Mixed unit prices detected (>3× spread)",
        detail: `In ${tbl}${firstProduct ? ` (e.g., "${firstProduct}")` : ""}, amount/quantity at the 95th percentile exceeds 3× the 5th percentile across ${rowsText} ${rw}. Normalize to a base unit before summing quantities.`,
      };
    }

    case "INLINE_ADDON_OR_COMBO":
      return {
        title:
          rows > 0
            ? `${rowsText} inline add-on / combo ${rw} detected`
            : "Inline add-ons or combos detected",
        detail: `Column ${col ? `"${col}" ` : ""}in ${tbl} contains ${rowsText} ${rw} joining priced add-ons "(...)" or bundled items with " + ".`,
      };

    case "STATUS_FINGERPRINTS": {
      const ambiguousLabels = samples
        .filter(
          (r) => String(r.classification ?? "").toLowerCase() === "ambiguous",
        )
        .map((r) => String(r.label ?? "").trim())
        .filter(Boolean);
      const count = ambiguousLabels.length;
      const preview = ambiguousLabels
        .slice(0, 5)
        .map((l) => `"${l}"`)
        .join(", ");
      return {
        title:
          count > 0
            ? `Inconsistent status labels (${formatNumber(count)} need review)`
            : "Status labels require rulebook review",
        detail: `Status column ${col ? `"${col}" ` : ""}in ${tbl} contains labels requiring verification against your rulebook${preview ? `: ${preview}` : ""}. Original source values are preserved untouched.`,
      };
    }

    case "VIEW_MISSING_ORDER_TIME":
      return {
        title: "Order timestamps lost time-of-day",
        detail: `Canonical column "order_ts" in ${tbl} dropped hour/minute precision even though source tables contain timestamps (${rowsText} ${rw}).`,
      };

    case "VIEW_STATUS_MISMATCH":
      return {
        title: "Cancelled/returned order count mismatch in view",
        detail: `Canonical view ${tbl} differs from raw order status counts (${rowsText} affected ${rw}). Verify status mapping before trusting net sales.`,
      };

    case "VIEW_WALKIN_LEAK":
      return {
        title: "Walk-in label leaked into named customers",
        detail: `Generic walk-in / anonymous customer labels remain non-NULL in ${tbl} (${rowsText} ${rw}). Filter them out when ranking top customers.`,
      };

    case "VIEW_MISSING_DIMENSION":
      return {
        title: col
          ? `Dimension "${col}" is empty in canonical view`
          : "Dimension column is empty in canonical view",
        detail: `Column ${col ? `"${col}"` : "dimension"} is NULL across ${tbl} even though source data populates ${rowsText} ${rw}.`,
      };

    case "VIEW_FUTURE_DATE_ROWS":
      return {
        title:
          rows > 0
            ? `${rowsText} ${rw} exceed the as-of date`
            : "Rows exceed the as-of date",
        detail: `Canonical view ${tbl} contains ${rowsText} ${rw} dated past the configured as-of cutoff.`,
      };

    case "VIEW_UNIT_PRICE_SPREAD": {
      const firstProd = samples[0]?.product_name
        ? String(samples[0].product_name)
        : null;
      return {
        title: "Unit price spread ≥2.5× persists in view",
        detail: `After view normalization, ${rowsText} item ${rw}${firstProd ? ` (e.g., "${firstProd}")` : ""} still vary by ≥2.5× versus median unit price.`,
      };
    }

    case "VIEW_NEGATIVE_OR_ZERO_ITEMS":
      return {
        title:
          rows > 0
            ? `${rowsText} negative or zero-amount item ${rw}`
            : "Negative or zero-amount item rows in view",
        detail: `Valid item rows in ${tbl} include ${rowsText} ${rw} with negative quantities/amounts or zero/NULL values.`,
      };

    case "MISSING_FILTER_VALUES":
      return {
        title: "SQL filter contains values absent from data",
        detail:
          "One or more equality literals in the generated SQL matched zero rows in this workspace. Review closest suggested values in the table banner.",
      };

    case "LLM_TIMEOUT":
      return {
        title: "Model timeout reached on part of this run",
        detail:
          "Some parallel LLM calls exceeded the active budget timeout. Retry in Deep mode or inspect the completed SQL runs.",
      };

    case "ANSWER_DECIMAL_VND":
      return {
        title: "Decimal value returned",
        detail:
          "The query produced a fractional number. Verify rounding conventions (e.g., whole VND or average decimals) in your rulebook.",
      };

    case "ANSWER_ZERO_VALUE":
      return {
        title: "Query returned zero",
        detail:
          "Double-check whether the filter literals and date window match actual records in the workspace.",
      };

    case "ANSWER_EMPTY_RESULT":
      return {
        title: "Query returned an empty result",
        detail:
          "No rows matched the query filters or date window. Verify status spellings and the selected as-of date.",
      };

    default: {
      const safeDetail =
        trap.detail && !NON_ASCII_RE.test(trap.detail)
          ? trap.detail
          : `Data quality signal flagged on ${tbl}.`;
      return {
        title: humanizeCode(trap.code),
        detail: safeDetail,
      };
    }
  }
}
