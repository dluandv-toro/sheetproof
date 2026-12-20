/** Safe UTF-8 BOM CSV serializer & downloader with RFC 4180 escaping and formula-injection guard. */

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const NEEDS_QUOTE_RE = /[",\r\n]/;

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    // Keep genuine negative numbers numeric (do not prefix with apostrophe).
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }

  let str: string;
  if (typeof value === "string") {
    str = value;
  } else {
    try {
      str = JSON.stringify(value) ?? "";
    } catch {
      str = "";
    }
  }

  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (NEEDS_QUOTE_RE.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function serializeCsv(columns: string[], rows: unknown[][]): string {
  const lines: string[] = [columns.map((c) => escapeCsvCell(c)).join(",")];
  for (const row of rows) {
    lines.push(columns.map((_, idx) => escapeCsvCell(row[idx])).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCsv(
  filename: string,
  columns: string[],
  rows: unknown[][],
): void {
  const csv = serializeCsv(columns, rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
