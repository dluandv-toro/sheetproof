/** Single source of truth for parsing and formatting all 8 `src/sqlexec.py:to_answer()` types. */

const viNumberFmt = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 2,
});

const viIntFmt = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 0,
});

const ISO_DATE_RE = /^\d{4}-\d{2}(-\d{2})?$/;

export interface ProofTableShape {
  columns?: string[];
  rows?: unknown[][];
  total_rows_returned?: number;
}

export type ParsedAnswer =
  | {
      kind: "table";
      columns: string[];
      rows: unknown[][];
      rowCount: number;
      colCount: number;
    }
  | {
      kind: "list";
      items: string[];
      totalItems: number;
    }
  | {
      kind: "number";
      value: number;
      formatted: string;
    }
  | {
      kind: "percent";
      value: number;
      formatted: string;
    }
  | {
      kind: "boolean";
      value: boolean;
      formatted: "Có" | "Không";
    }
  | {
      kind: "date";
      value: string;
      formatted: string;
    }
  | {
      kind: "string";
      value: string;
      formatted: string;
    }
  | {
      kind: "null";
      formatted: "—";
    };

function fmtNum(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return Number.isInteger(value)
    ? viIntFmt.format(value)
    : viNumberFmt.format(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "—";
  } catch {
    return "—";
  }
}

function formatPrimitiveSafe(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return fmtNum(value);
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value.map((item) => formatPrimitiveSafe(item)).join(", ");
  }
  if (isPlainObject(value)) {
    return formatUnknownObject(value);
  }
  return "—";
}

function formatUnknownObject(obj: Record<string, unknown>): string {
  const entries = Object.entries(obj);
  if (entries.length === 0) return "—";
  const text = entries
    .map(([key, val]) => {
      const rendered = isPlainObject(val)
        ? safeJson(val)
        : formatPrimitiveSafe(val);
      return `${key}: ${rendered}`;
    })
    .join(" · ");
  return text.length > 180 ? `${text.slice(0, 177)}…` : text;
}

function isSqlTableDict(
  value: unknown,
): value is { columns: unknown[]; rows: unknown[] } {
  return (
    isPlainObject(value) &&
    Array.isArray(value.columns) &&
    Array.isArray(value.rows)
  );
}

/** Parse any backend `answer` payload strictly matching `src/sqlexec.py:to_answer()`. */
export function parseAnswer(
  raw: unknown,
  typeHint?: string | null,
  proof?: ProofTableShape | null,
): ParsedAnswer {
  const hint = typeHint?.trim().toLowerCase() ?? null;

  if (raw === null || raw === undefined || hint === "unanswerable") {
    return { kind: "null", formatted: "—" };
  }

  // Exact `sqlexec.to_answer("table", names, rows)` shape: { columns, rows }
  if (isSqlTableDict(raw)) {
    const rawColumns = raw.columns.map((c) => formatPrimitiveSafe(c));
    const rawRows = raw.rows.map((r) => (Array.isArray(r) ? r : [r]));

    const proofColumns =
      Array.isArray(proof?.columns) &&
      proof.columns.length > 0 &&
      proof.columns.length === rawColumns.length
        ? proof.columns
        : null;

    const columns = proofColumns
      ? proofColumns.map((c) => formatPrimitiveSafe(c))
      : rawColumns;

    const proofRows =
      proofColumns &&
      Array.isArray(proof?.rows) &&
      proof.rows.length > 0 &&
      proof.rows.every((r) => Array.isArray(r) && r.length === columns.length)
        ? proof.rows
        : null;

    const rows = proofRows ?? rawRows;
    const colCount =
      columns.length > 0 ? columns.length : (rows[0]?.length ?? 0);
    const baseRowCount = Math.max(rawRows.length, rows.length);
    const rowCount =
      typeof proof?.total_rows_returned === "number" &&
      proof.total_rows_returned >= baseRowCount
        ? proof.total_rows_returned
        : baseRowCount;
    return {
      kind: "table",
      columns,
      rows,
      rowCount,
      colCount,
    };
  }

  if (Array.isArray(raw)) {
    if (raw.length === 0) {
      return { kind: "list", items: [], totalItems: 0 };
    }

    const first = raw[0];
    if (Array.isArray(first)) {
      const colCount = first.length;
      if (hint === "table" || colCount > 3) {
        const columns =
          proof?.columns && proof.columns.length === colCount
            ? proof.columns.map((c) => formatPrimitiveSafe(c))
            : [];
        const rows = raw.map((r) => (Array.isArray(r) ? r : [r]));
        const rowCount =
          typeof proof?.total_rows_returned === "number" &&
          proof.total_rows_returned >= rows.length
            ? proof.total_rows_returned
            : rows.length;
        return { kind: "table", columns, rows, rowCount, colCount };
      }
      const items = raw.map((r) =>
        Array.isArray(r)
          ? r.map((v) => formatPrimitiveSafe(v)).join(" — ")
          : formatPrimitiveSafe(r),
      );
      return { kind: "list", items, totalItems: items.length };
    }

    if (isPlainObject(first)) {
      const keys = Object.keys(first);
      if (hint === "table" || keys.length > 3) {
        const columns = keys;
        const rows = raw.map((r) =>
          isPlainObject(r) ? columns.map((k) => r[k]) : [r],
        );
        const rowCount =
          typeof proof?.total_rows_returned === "number" &&
          proof.total_rows_returned >= rows.length
            ? proof.total_rows_returned
            : rows.length;
        return {
          kind: "table",
          columns,
          rows,
          rowCount,
          colCount: columns.length,
        };
      }
      const items = raw.map((r) =>
        isPlainObject(r)
          ? keys.map((k) => formatPrimitiveSafe(r[k])).join(" — ")
          : formatPrimitiveSafe(r),
      );
      return { kind: "list", items, totalItems: items.length };
    }

    const items = raw.map((item) => formatPrimitiveSafe(item));
    return { kind: "list", items, totalItems: items.length };
  }

  if (typeof raw === "boolean") {
    return {
      kind: "boolean",
      value: raw,
      formatted: raw ? "Có" : "Không",
    };
  }

  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      return { kind: "null", formatted: "—" };
    }
    const formatted = fmtNum(raw);
    if (hint === "percent") {
      return {
        kind: "percent",
        value: raw,
        formatted: `${formatted}%`,
      };
    }
    return {
      kind: "number",
      value: raw,
      formatted,
    };
  }

  if (typeof raw === "string") {
    if (hint === "date" || ISO_DATE_RE.test(raw.trim())) {
      return {
        kind: "date",
        value: raw,
        formatted: raw,
      };
    }
    return {
      kind: "string",
      value: raw,
      formatted: raw,
    };
  }

  if (isPlainObject(raw)) {
    const formatted = formatUnknownObject(raw);
    return {
      kind: "string",
      value: formatted,
      formatted,
    };
  }

  return { kind: "null", formatted: "—" };
}

export function inferAnswerTypeHint(response: {
  vote_groups?: Array<{ type?: string }>;
}): string | null {
  return response.vote_groups?.[0]?.type ?? null;
}

export function formatChatTableSummary(
  parsed: Extract<ParsedAnswer, { kind: "table" }>,
): { rowCountText: string; colCountText: string; colPreview: string } {
  const rowCountText = `${fmtNum(parsed.rowCount)} dòng`;
  const colCountText = `${fmtNum(parsed.colCount)} cột`;
  const colPreview =
    parsed.columns.length === 0
      ? ""
      : parsed.columns.length <= 3
        ? parsed.columns.join(", ")
        : `${parsed.columns.slice(0, 3).join(", ")}, …`;
  return { rowCountText, colCountText, colPreview };
}

export function formatProofTableHero(
  parsed: Extract<ParsedAnswer, { kind: "table" }>,
): string {
  return `${fmtNum(parsed.rowCount)} dòng · ${fmtNum(parsed.colCount)} cột`;
}

export function formatArtifactLabel(parsed: ParsedAnswer): string {
  if (parsed.kind === "table") {
    return `Bảng kết quả · ${fmtNum(parsed.rowCount)} dòng × ${fmtNum(parsed.colCount)} cột`;
  }
  if (parsed.kind === "list") {
    return parsed.totalItems > 0
      ? `Danh sách · ${fmtNum(parsed.totalItems)} mục`
      : "Danh sách trống";
  }
  if (
    parsed.kind === "number" ||
    parsed.kind === "percent" ||
    parsed.kind === "date" ||
    parsed.kind === "boolean"
  ) {
    return `Bằng chứng SQL: ${parsed.formatted}`;
  }
  if (parsed.kind === "string" && parsed.formatted.length <= 28) {
    return `Bằng chứng SQL: ${parsed.formatted}`;
  }
  return "Bằng chứng SQL";
}

export function formatVoteAnswerSummary(
  raw: unknown,
  typeHint?: string | null,
): string {
  const parsed = parseAnswer(raw, typeHint);
  if (parsed.kind === "table") {
    return `${fmtNum(parsed.rowCount)} dòng × ${fmtNum(parsed.colCount)} cột`;
  }
  if (parsed.kind === "list") {
    return parsed.totalItems === 0
      ? "Danh sách trống (0 mục)"
      : `Danh sách (${fmtNum(parsed.totalItems)} mục)`;
  }
  if (parsed.kind === "string") {
    return parsed.formatted.length > 60
      ? `${parsed.formatted.slice(0, 57)}…`
      : parsed.formatted;
  }
  return parsed.formatted;
}
