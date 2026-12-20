import type { WorkspaceDetail } from "@/lib/types";

export type HomeSuggestionIcon = "orders" | "trend" | "ranking" | "compare";

export interface HomeSuggestionCard {
  question: string;
  icon: HomeSuggestionIcon;
}

export function detectLatestIsoDate(ws: WorkspaceDetail): string {
  let latest = "";
  for (const tbl of ws.meta.tables ?? []) {
    for (const [, dtype, , samples] of tbl.columns ?? []) {
      const upper = String(dtype ?? "").toUpperCase();
      if (
        !upper.includes("DATE") &&
        !upper.includes("TIMESTAMP") &&
        !upper.includes("TIME")
      ) {
        continue;
      }
      for (const s of samples ?? []) {
        const m = String(s).match(/^(\d{4}-\d{2}-\d{2})/);
        if (m && m[1] > latest) latest = m[1];
      }
    }
  }
  return latest;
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
        `Có bao nhiêu đơn hàng ${statusTrap.column} = "${completedLabel}"?`,
        "orders",
      );
    } else {
      push(`Thống kê số dòng theo "${statusTrap.column}"?`, "orders");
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
    push(`Tổng "${amtCol[0]}" theo từng tháng?`, "trend");
  } else if (amtCol) {
    push(`Tổng "${amtCol[0]}" toàn bộ dữ liệu?`, "trend");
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
    push(`Top 5 "${catCol[0]}" xuất hiện nhiều nhất?`, "ranking");
  }

  if (statusTrap?.column) {
    push(`So sánh số dòng theo từng "${statusTrap.column}"?`, "compare");
  }

  if (dateCol) {
    push(`Khoảng ngày dữ liệu theo "${dateCol[0]}"?`, "trend");
  }

  if (firstTable) {
    push(`Bảng ${firstTable.name} có bao nhiêu dòng?`, "orders");
  }

  return cards.slice(0, limit);
}

export function buildSuggestedQuestions(
  ws: WorkspaceDetail,
  limit = 4,
): string[] {
  return buildHomeSuggestionCards(ws, limit).map((c) => c.question);
}
