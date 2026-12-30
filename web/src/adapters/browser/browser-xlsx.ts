import type { StoredRawFile } from "./idb-store.ts";

export class XlsxIngestError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "XlsxIngestError";
  }
}

export const MAX_BROWSER_XLSX_BYTES = 15 * 1024 * 1024;
export const MAX_BROWSER_XLSX_SHEETS = 12;
export const MAX_BROWSER_XLSX_ROWS = 100_000;

export interface ParsedXlsxSheet {
  sheet: string;
  data: unknown[][];
}

function isRowEmpty(row: unknown[]): boolean {
  return row.every((cell) => {
    if (cell === null || cell === undefined) return true;
    if (typeof cell === "string") return cell.trim().length === 0;
    return false;
  });
}

function isNonEmptyStringCell(cell: unknown): boolean {
  return typeof cell === "string" && cell.trim().length > 0;
}

/**
 * Finds the most likely header row among the first 10 non-empty rows, skipping
 * title/date banner rows common in Vietnamese retail Excel exports.
 */
export function detectHeaderRowIndex(rows: unknown[][]): number {
  let scannedNonEmpty = 0;
  let firstNonEmpty = -1;
  let bestIdx = -1;
  let bestStringCount = 0;

  for (let i = 0; i < rows.length && scannedNonEmpty < 10; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row) || isRowEmpty(row)) continue;
    if (firstNonEmpty < 0) firstNonEmpty = i;
    scannedNonEmpty += 1;

    const strCount = row.reduce<number>(
      (acc, cell) => acc + (isNonEmptyStringCell(cell) ? 1 : 0),
      0,
    );
    if (strCount >= 2 && strCount > bestStringCount) {
      bestStringCount = strCount;
      bestIdx = i;
    }
  }

  if (bestIdx >= 0) return bestIdx;
  return Math.max(firstNonEmpty, 0);
}

export function normalizeHeaders(rawRow: unknown[]): string[] {
  const seen = new Map<string, number>();
  return rawRow.map((cell, idx) => {
    const raw =
      cell === null || cell === undefined
        ? ""
        : formatXlsxCell(cell).replace(/\s+/g, " ").trim();
    const base = raw || `col_${idx + 1}`;
    const key = base.toLowerCase();
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
}

export function formatXlsxCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, "0");
    const d = String(value.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  return String(value);
}

export function escapeCsvField(value: string): string {
  if (
    value.includes('"') ||
    value.includes(",") ||
    value.includes("\n") ||
    value.includes("\r")
  ) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

export function sheetRowsToCsvBytes(rows: unknown[][]): {
  bytes: Uint8Array;
  dataRowCount: number;
  sourceRowOffset: number;
} | null {
  const nonEmptyExists = rows.some((r) => Array.isArray(r) && !isRowEmpty(r));
  if (!nonEmptyExists) return null;

  const headerIdx = detectHeaderRowIndex(rows);
  const rawHeader = rows[headerIdx] ?? [];
  let maxWidth = rawHeader.length;
  for (let i = headerIdx + 1; i < rows.length; i += 1) {
    const r = rows[i];
    if (Array.isArray(r) && r.length > maxWidth) {
      maxWidth = r.length;
    }
  }
  if (maxWidth === 0) return null;

  const paddedHeader = Array.from({ length: maxWidth }, (_, idx) =>
    idx < rawHeader.length ? rawHeader[idx] : "",
  );
  const headers = normalizeHeaders(paddedHeader);
  const lines: string[] = [headers.map(escapeCsvField).join(",")];

  let dataRowCount = 0;
  for (let i = headerIdx + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row) || isRowEmpty(row)) continue;
    const cells = Array.from({ length: maxWidth }, (_, colIdx) =>
      escapeCsvField(formatXlsxCell(row[colIdx])),
    );
    lines.push(cells.join(","));
    dataRowCount += 1;
  }

  return {
    bytes: new TextEncoder().encode(lines.join("\n")),
    dataRowCount,
    // 1-based Excel row index of the first row immediately following the header
    sourceRowOffset: headerIdx + 2,
  };
}

export function convertParsedSheetsToRawFiles(
  fileName: string,
  sheets: ParsedXlsxSheet[],
  usedTableNames: Set<string>,
  slugifyTableName: (name: string, used: Set<string>) => string,
): StoredRawFile[] {
  if (sheets.length > MAX_BROWSER_XLSX_SHEETS) {
    throw new XlsxIngestError(
      `'${fileName}' has ${sheets.length} sheets (Browser Wasm limit is ${MAX_BROWSER_XLSX_SHEETS}). Switch to Server mode for multi-sheet workbooks this large.`,
    );
  }

  const dot = fileName.lastIndexOf(".");
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;

  const nonEmpty: Array<{
    sheet: string;
    csv: { bytes: Uint8Array; dataRowCount: number; sourceRowOffset: number };
  }> = [];
  let totalRows = 0;

  for (const s of sheets) {
    const csv = sheetRowsToCsvBytes(s.data ?? []);
    if (!csv) continue;
    totalRows += csv.dataRowCount;
    if (totalRows > MAX_BROWSER_XLSX_ROWS) {
      throw new XlsxIngestError(
        `'${fileName}' exceeds the Browser Wasm limit of ${MAX_BROWSER_XLSX_ROWS.toLocaleString("en-US")} rows. Export to Parquet/CSV or switch to Server mode.`,
      );
    }
    nonEmpty.push({ sheet: s.sheet || "Sheet1", csv });
  }

  if (nonEmpty.length === 0) {
    throw new XlsxIngestError(`'${fileName}' contains no readable data rows.`);
  }

  const isMulti = nonEmpty.length > 1;
  return nonEmpty.map(({ sheet, csv }) => {
    const tableSeed = isMulti ? `${stem}_${sheet}.xlsx` : fileName;
    return {
      name: fileName,
      ext: ".csv",
      tableName: slugifyTableName(tableSeed, usedTableNames),
      bytes: csv.bytes,
      sheetName: sheet,
      sourceRowOffset: csv.sourceRowOffset,
    };
  });
}

/**
 * Dynamically loads `read-excel-file/browser` ONLY when a user uploads `.xlsx`
 * in Browser Wasm mode so the initial `/` bundle stays minimal.
 */
export async function parseXlsxFileToRawFiles(
  file: File,
  usedTableNames: Set<string>,
  slugifyTableName: (name: string, used: Set<string>) => string,
): Promise<StoredRawFile[]> {
  if (file.size > MAX_BROWSER_XLSX_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    throw new XlsxIngestError(
      `'${file.name}' is ${mb} MB (Browser Wasm .xlsx limit is 15 MB). Convert to .csv/.parquet or switch to Server mode in Settings.`,
    );
  }

  const mod = await import("read-excel-file/browser");
  const readXlsxFile = mod.default;
  const parsedSheets = await readXlsxFile(file, { trim: true, worker: false });

  return convertParsedSheetsToRawFiles(
    file.name,
    parsedSheets.map((s) => ({
      sheet: s.sheet,
      data: s.data as unknown[][],
    })),
    usedTableNames,
    slugifyTableName,
  );
}
