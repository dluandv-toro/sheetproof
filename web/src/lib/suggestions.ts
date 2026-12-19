import type { WorkspaceDetail } from "@/lib/types";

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

export function buildSuggestedQuestions(
  ws: WorkspaceDetail,
  limit = 4,
): string[] {
  const suggestions: string[] = [];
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
      suggestions.push(
        `Có bao nhiêu đơn hàng có ${statusTrap.column} = "${completedLabel}"?`,
      );
    } else {
      suggestions.push(
        `Thống kê số dòng theo từng nhãn của cột "${statusTrap.column}".`,
      );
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
    suggestions.push(
      `Tổng "${amtCol[0]}" theo từng tháng dựa trên "${dateCol[0]}"?`,
    );
  } else if (amtCol) {
    suggestions.push(`Tổng "${amtCol[0]}" trong toàn bộ dữ liệu?`);
  }

  const catCol = cols.find(([name, dtype, distinct]) => {
    const d = String(dtype ?? "").toUpperCase();
    const n = name.toLowerCase();
    return (
      d.includes("VARCHAR") &&
      distinct !== null &&
      distinct >= 2 &&
      distinct <= 200 &&
      !n.startsWith("__") &&
      n !== statusTrap?.column?.toLowerCase()
    );
  });
  if (catCol) {
    suggestions.push(`Top 5 giá trị "${catCol[0]}" xuất hiện nhiều nhất?`);
  }

  if (statusTrap?.column && suggestions.length < limit) {
    suggestions.push(
      `So sánh số dòng theo từng nhãn của "${statusTrap.column}".`,
    );
  }

  if (dateCol && suggestions.length < limit) {
    suggestions.push(
      `Khoảng ngày từ sớm nhất đến muộn nhất theo "${dateCol[0]}"?`,
    );
  }

  if (firstTable && suggestions.length < limit) {
    suggestions.push(`Bảng ${firstTable.name} có tổng cộng bao nhiêu dòng?`);
  }

  return Array.from(new Set(suggestions)).slice(0, limit);
}
