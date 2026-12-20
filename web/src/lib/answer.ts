/** Single source of truth for parsing and formatting all 8 `src/sqlexec.py:to_answer()` types. */

import type { AbstainReason, ProofResponse } from "./types.ts";

const enNumberFmt = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

const enIntFmt = new Intl.NumberFormat("en-US", {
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
      formatted: "Yes" | "No";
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
    ? enIntFmt.format(value)
    : enNumberFmt.format(value);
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
  if (typeof value === "boolean") return value ? "Yes" : "No";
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
      formatted: raw ? "Yes" : "No",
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
  const rowCountText = `${fmtNum(parsed.rowCount)} ${parsed.rowCount === 1 ? "row" : "rows"}`;
  const colCountText = `${fmtNum(parsed.colCount)} ${parsed.colCount === 1 ? "column" : "columns"}`;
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
  const rLabel = parsed.rowCount === 1 ? "row" : "rows";
  const cLabel = parsed.colCount === 1 ? "col" : "cols";
  return `${fmtNum(parsed.rowCount)} ${rLabel} · ${fmtNum(parsed.colCount)} ${cLabel}`;
}

export function formatArtifactLabel(parsed: ParsedAnswer): string {
  if (parsed.kind === "table") {
    const rLabel = parsed.rowCount === 1 ? "row" : "rows";
    const cLabel = parsed.colCount === 1 ? "col" : "cols";
    return `Result table · ${fmtNum(parsed.rowCount)} ${rLabel} × ${fmtNum(parsed.colCount)} ${cLabel}`;
  }
  if (parsed.kind === "list") {
    if (parsed.totalItems === 0) return "Empty list";
    const itemLabel = parsed.totalItems === 1 ? "item" : "items";
    return `List · ${fmtNum(parsed.totalItems)} ${itemLabel}`;
  }
  if (
    parsed.kind === "number" ||
    parsed.kind === "percent" ||
    parsed.kind === "date" ||
    parsed.kind === "boolean"
  ) {
    return `SQL Proof: ${parsed.formatted}`;
  }
  if (parsed.kind === "string" && parsed.formatted.length <= 28) {
    return `SQL Proof: ${parsed.formatted}`;
  }
  return "SQL Proof";
}

export function formatVoteAnswerSummary(
  raw: unknown,
  typeHint?: string | null,
): string {
  const parsed = parseAnswer(raw, typeHint);
  if (parsed.kind === "table") {
    const rLabel = parsed.rowCount === 1 ? "row" : "rows";
    const cLabel = parsed.colCount === 1 ? "col" : "cols";
    return `${fmtNum(parsed.rowCount)} ${rLabel} × ${fmtNum(parsed.colCount)} ${cLabel}`;
  }
  if (parsed.kind === "list") {
    return parsed.totalItems === 0
      ? "Empty list (0 items)"
      : `List (${fmtNum(parsed.totalItems)} ${parsed.totalItems === 1 ? "item" : "items"})`;
  }
  if (parsed.kind === "string") {
    return parsed.formatted.length > 60
      ? `${parsed.formatted.slice(0, 57)}…`
      : parsed.formatted;
  }
  return parsed.formatted;
}

export interface ConsensusSummary {
  validVotes: number;
  topVotes: number;
  totalSamples: number;
  abstainReason: AbstainReason | null;
  timelineFragment: string;
  heroVotesLabel: string;
  bannerTitle: string;
  bannerDetail: string;
  chatNotice: string;
  altProofsHeading: string;
}

function isEmptyVoteAnswer(raw: unknown, typeHint?: string | null): boolean {
  if (raw === null || raw === undefined) return true;
  if (typeof raw === "number") return raw === 0;
  if (Array.isArray(raw)) {
    if (raw.length === 0) return true;
    return raw.every((x) => typeof x === "number" && x === 0);
  }
  if (isSqlTableDict(raw)) {
    return raw.rows.length === 0;
  }
  return typeHint === "unanswerable";
}

function resolveAbstainReason(
  resp: Pick<
    ProofResponse,
    "status" | "abstain_reason" | "vote_groups" | "confidence" | "trap_warnings"
  >,
): AbstainReason | null {
  if (resp.status !== "abstain") return null;
  if (
    resp.abstain_reason === "conflicting" ||
    resp.abstain_reason === "empty_result" ||
    resp.abstain_reason === "insufficient_samples" ||
    resp.abstain_reason === "timeout"
  ) {
    return resp.abstain_reason;
  }
  // Backward-compatible inference for older history.jsonl entries.
  const groups = resp.vote_groups ?? [];
  const hasTimeout = (resp.trap_warnings ?? []).some(
    (w) => w.code === "LLM_TIMEOUT",
  );
  if (groups.length >= 2) return "conflicting";
  if (groups.length === 1) {
    if (
      isEmptyVoteAnswer(groups[0].answer, groups[0].type) &&
      resp.confidence >= 0.5
    ) {
      return "empty_result";
    }
    return hasTimeout ? "timeout" : "insufficient_samples";
  }
  return hasTimeout ? "timeout" : "insufficient_samples";
}

export function describeConsensus(
  resp: Pick<
    ProofResponse,
    | "status"
    | "abstain_reason"
    | "total_samples"
    | "confidence"
    | "vote_groups"
    | "alternative_proofs"
    | "trap_warnings"
  >,
): ConsensusSummary {
  const groups = resp.vote_groups ?? [];
  const validVotes = groups.reduce((sum, g) => sum + g.count, 0);
  const topVotes = groups[0]?.count ?? 0;
  const inferredDenom =
    resp.confidence > 0 && topVotes > 0
      ? Math.max(validVotes, Math.round(topVotes / resp.confidence))
      : validVotes;
  const totalSamples =
    typeof resp.total_samples === "number" && resp.total_samples > 0
      ? Math.max(validVotes, resp.total_samples)
      : inferredDenom;

  const abstainReason = resolveAbstainReason(resp);
  const pct = `${fmtNum(Math.round(resp.confidence * 100))}%`;
  const altCount = resp.alternative_proofs?.length ?? 0;
  const altProofsHeading =
    altCount <= 1
      ? "Reference SQL run (1)"
      : `Competing & reference SQL runs (${fmtNum(altCount)})`;

  if (resp.status === "answered") {
    return {
      validVotes,
      topVotes,
      totalSamples,
      abstainReason: null,
      timelineFragment:
        totalSamples > 0 ? `${topVotes}/${totalSamples} consensus` : "",
      heroVotesLabel:
        totalSamples > 0 ? `${topVotes}/${totalSamples} votes (${pct})` : "",
      bannerTitle: "",
      bannerDetail: "",
      chatNotice: "",
      altProofsHeading,
    };
  }

  if (resp.status === "abstain") {
    if (abstainReason === "empty_result") {
      return {
        validVotes,
        topVotes,
        totalSamples,
        abstainReason,
        timelineFragment:
          totalSamples > 0
            ? `${topVotes}/${totalSamples} empty`
            : "empty result",
        heroVotesLabel:
          totalSamples > 0
            ? `${topVotes}/${totalSamples} empty`
            : "Empty result",
        bannerTitle: "No matching data found",
        bannerDetail:
          "All SQL streams returned empty results — no records matched the filter values or date range.",
        chatNotice:
          "All SQL streams returned empty results — no records matched the filter values or date range.",
        altProofsHeading:
          altCount <= 1
            ? "Reference SQL run (1)"
            : `Reference SQL runs (${fmtNum(altCount)})`,
      };
    }

    if (abstainReason === "timeout") {
      return {
        validVotes,
        topVotes,
        totalSamples,
        abstainReason,
        timelineFragment:
          totalSamples > 0
            ? `${validVotes}/${totalSamples} completed (timeout)`
            : "timed out",
        heroVotesLabel:
          totalSamples > 0
            ? `${validVotes}/${totalSamples} completed`
            : "Timed out",
        bannerTitle: "Insufficient runs due to timeout",
        bannerDetail:
          "Some parallel model calls timed out before reaching consensus.",
        chatNotice:
          "Some model calls timed out — open the proof card to inspect the SQL runs that completed.",
        altProofsHeading:
          altCount <= 1
            ? "Reference SQL run (1)"
            : `Reference SQL runs (${fmtNum(altCount)})`,
      };
    }

    if (abstainReason === "insufficient_samples") {
      return {
        validVotes,
        topVotes,
        totalSamples,
        abstainReason,
        timelineFragment:
          totalSamples > 0
            ? `${validVotes}/${totalSamples} succeeded`
            : "insufficient valid runs",
        heroVotesLabel:
          totalSamples > 0
            ? `${validVotes}/${totalSamples} valid runs (${pct})`
            : "Insufficient valid runs",
        bannerTitle: "Insufficient valid runs",
        bannerDetail:
          totalSamples > 0
            ? `Only ${validVotes}/${totalSamples} SQL runs executed cleanly — inspect the run below to verify.`
            : "Not enough SQL runs succeeded to confirm consensus.",
        chatNotice:
          totalSamples > 0
            ? `Only ${validVotes}/${totalSamples} SQL runs succeeded — open the proof card to verify the query.`
            : "Not enough SQL runs succeeded — open the proof card to inspect.",
        altProofsHeading:
          altCount <= 1
            ? "Reference SQL run (1)"
            : `Reference SQL runs (${fmtNum(altCount)})`,
      };
    }

    // conflicting (>= 2 distinct result groups)
    return {
      validVotes,
      topVotes,
      totalSamples,
      abstainReason: "conflicting",
      timelineFragment:
        totalSamples > 0
          ? `${topVotes}/${totalSamples} votes (no consensus)`
          : `${fmtNum(groups.length)} conflicting results`,
      heroVotesLabel:
        totalSamples > 0
          ? `${topVotes}/${totalSamples} votes (${pct})`
          : `${fmtNum(groups.length)} groups`,
      bannerTitle: "No consensus reached",
      bannerDetail: `Found ${fmtNum(groups.length)} conflicting result groups — SheetProof refused to guess.`,
      chatNotice: `Found ${fmtNum(groups.length)} conflicting result groups — open the proof card to compare side by side.`,
      altProofsHeading,
    };
  }

  return {
    validVotes,
    topVotes,
    totalSamples,
    abstainReason: null,
    timelineFragment:
      totalSamples > 0
        ? `${topVotes}/${totalSamples} votes`
        : groups.length > 0
          ? `${fmtNum(groups.length)} result groups`
          : "",
    heroVotesLabel:
      totalSamples > 0 ? `${topVotes}/${totalSamples} votes (${pct})` : "",
    bannerTitle: "",
    bannerDetail: "",
    chatNotice: "",
    altProofsHeading,
  };
}

export function formatVoteGroupRole(
  resp: Pick<
    ProofResponse,
    "status" | "abstain_reason" | "vote_groups" | "confidence" | "trap_warnings"
  >,
  idx: number,
): string {
  if (resp.status === "answered") {
    return idx === 0 ? "Primary result" : "Alternative";
  }
  const reason = resolveAbstainReason(resp);
  if (reason === "empty_result") return "Empty result";
  if (reason === "insufficient_samples" || reason === "timeout") {
    return (resp.vote_groups?.length ?? 0) === 1
      ? "Only valid run"
      : `Candidate #${idx + 1}`;
  }
  if (reason === "conflicting") return `Candidate #${idx + 1}`;
  return idx === 0 ? "Primary result" : "Alternative";
}
