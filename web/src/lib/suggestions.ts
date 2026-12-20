import type { WorkspaceDetail } from "./types.ts";

export type HomeSuggestionIcon = "orders" | "trend" | "ranking" | "compare";

export interface HomeSuggestionCard {
  question: string;
  icon: HomeSuggestionIcon;
}

const NON_TX_DATE_COL_RE =
  /(^|_)(han|han_dung|het_han|hsd|nsx|sinh|san_xuat|expir\w*|phai_tra|han_thanh_toan|han_tra|han_no)(_|$)/;
const CALENDAR_TABLE_RE = /^calendar(?:_|$)/i;

function foldColKey(name: string): string {
  return String(name ?? "")
    .replaceAll("đ", "d")
    .replaceAll("Đ", "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** Return clean ISO YYYY-MM-DD date string for consistent en-US + ISO UI display. */
export function formatShortIsoDate(iso: string): string {
  const m = String(iso ?? "").match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : iso;
}

export function detectLatestIsoDate(ws: WorkspaceDetail): string {
  let bestRows = -1;
  let bestDate = "";
  let calRows = -1;
  let calDate = "";

  for (const tbl of ws.meta.tables ?? []) {
    const tname = String(tbl.name ?? "");
    if (!tname || tname.endsWith("__excluded")) continue;

    let tableLatest = "";
    for (const [colName, dtype, , samples] of tbl.columns ?? []) {
      const upper = String(dtype ?? "").toUpperCase();
      if (
        !upper.includes("DATE") &&
        !upper.includes("TIMESTAMP") &&
        !upper.includes("TIME")
      ) {
        continue;
      }
      const key = foldColKey(colName);
      if (key && NON_TX_DATE_COL_RE.test(key)) continue;

      for (const s of samples ?? []) {
        const m = String(s).match(/^(\d{4}-\d{2}-\d{2})/);
        if (m && m[1] > tableLatest) tableLatest = m[1];
      }
    }

    if (!tableLatest) continue;
    const rows = Number(tbl.rows ?? 0);
    if (CALENDAR_TABLE_RE.test(tname)) {
      if (rows >= calRows) {
        calRows = rows;
        calDate = tableLatest;
      }
    } else if (
      rows > bestRows ||
      (rows === bestRows && tableLatest > bestDate)
    ) {
      bestRows = rows;
      bestDate = tableLatest;
    }
  }

  return bestDate || calDate;
}

export function buildHomeSuggestionCards(
  ws: WorkspaceDetail,
  limit = 4,
): HomeSuggestionCard[] {
  const cards: HomeSuggestionCard[] = [];
  const seen = new Set<string>();
  const push = (question: string, icon: HomeSuggestionIcon) => {
    if (seen.has(question) || cards.length >= limit) return;
    seen.add(question);
    cards.push({ question, icon });
  };

  const firstTable = ws.meta.tables?.[0];
  const cols = firstTable?.columns ?? [];
  const statusTrap = ws.traps.find((t) => t.code === "STATUS_FINGERPRINTS");

  if (statusTrap?.column) {
    const firstCompleted = statusTrap.sample_rows?.find(
      (r) => String(r.classification ?? "").toLowerCase() === "completed",
    );
    const completedLabel = firstCompleted?.label
      ? String(firstCompleted.label)
      : null;
    if (completedLabel) {
      push(
        `How many orders have "${statusTrap.column}" = "${completedLabel}"?`,
        "orders",
      );
    } else {
      push(`Count rows grouped by "${statusTrap.column}"?`, "orders");
    }
  }

  const amtCol = cols.find(([name, dtype]) => {
    const d = String(dtype ?? "").toUpperCase();
    const n = name.toLowerCase();
    return (
      (d.includes("DOUBLE") ||
        d.includes("INT") ||
        d.includes("DECIMAL") ||
        d.includes("FLOAT")) &&
      (n.includes("tiền") ||
        n.includes("tien") ||
        n.includes("amount") ||
        n.includes("doanh") ||
        n.includes("revenue") ||
        n.includes("giá") ||
        n.includes("gia"))
    );
  });
  const dateCol = cols.find(([, dtype]) => {
    const d = String(dtype ?? "").toUpperCase();
    return d.includes("DATE") || d.includes("TIMESTAMP");
  });

  if (amtCol && dateCol) {
    push(`Total "${amtCol[0]}" by month?`, "trend");
  } else if (amtCol) {
    push(`Total "${amtCol[0]}" across all rows?`, "trend");
  }

  const catCol = cols.find(([name, dtype, distinct]) => {
    const d = String(dtype ?? "").toUpperCase();
    const n = name.toLowerCase();
    return (
      d.includes("VARCHAR") &&
      distinct !== null &&
      distinct >= 2 &&
      distinct <= 200 &&
      !n.startsWith("_") &&
      n !== statusTrap?.column?.toLowerCase()
    );
  });
  if (catCol) {
    push(`Top 5 most frequent "${catCol[0]}"?`, "ranking");
  }

  if (statusTrap?.column) {
    push(`Compare row counts by "${statusTrap.column}"?`, "compare");
  }

  if (dateCol) {
    push(`Date range of "${dateCol[0]}"?`, "trend");
  }

  if (firstTable) {
    push(`How many rows are in "${firstTable.name}"?`, "orders");
  }

  return cards.slice(0, limit);
}

export function buildSuggestedQuestions(
  ws: WorkspaceDetail,
  limit = 4,
): string[] {
  return buildHomeSuggestionCards(ws, limit).map((c) => c.question);
}
