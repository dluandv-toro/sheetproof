import type { StoredRawFile } from "./idb-store.ts";

export const BROWSER_TABULAR_EXTS = new Set([".xlsx", ".csv", ".parquet"]);
export const BROWSER_NOTE_EXTS = new Set([".md", ".txt"]);
export const SERVER_ONLY_EXTS = new Set([".xls", ".db", ".sqlite", ".sqlite3"]);

export class BrowserUploadError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "BrowserUploadError";
    this.status = status;
  }
}

export interface PreparedBrowserUpload {
  files: StoredRawFile[];
  readme: string;
  rulebook: string;
  rulebookSha256: string | null;
}

function getExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
}

export async function computeSha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Splits uploaded browser workspace files into tabular DuckDB-Wasm inputs,
 * README/notes markdown text (stored in `meta.readme`, never loaded as a table),
 * optional `calendar.csv`, and verbatim `rulebook` + SHA-256 digest.
 */
export async function prepareBrowserUpload({
  uploadedFiles,
  calendarFile,
  rulebookFile,
  rulebookText,
  parseXlsx,
  slugifyTableName,
}: {
  uploadedFiles: File[];
  calendarFile?: File | null;
  rulebookFile?: File | null;
  rulebookText?: string;
  parseXlsx: (
    file: File,
    usedTableNames: Set<string>,
    slugify: (name: string, used: Set<string>) => string,
  ) => Promise<StoredRawFile[]>;
  slugifyTableName: (name: string, used: Set<string>) => string;
}): Promise<PreparedBrowserUpload> {
  const hasValidCalendar =
    calendarFile instanceof File && Boolean(calendarFile.name);
  if (hasValidCalendar && getExt(calendarFile.name) !== ".csv") {
    throw new BrowserUploadError(
      400,
      "Unsupported calendar extension; allowed: .csv",
    );
  }

  let calendarBytes: Uint8Array | null = null;
  if (hasValidCalendar && calendarFile.size > 0) {
    const raw = new Uint8Array(await calendarFile.arrayBuffer());
    const decoded = new TextDecoder().decode(raw).trim();
    if (decoded.length > 0) {
      calendarBytes = raw;
    }
  }

  const usedNames = new Set<string>(calendarBytes ? ["calendar"] : []);
  const rawFiles: StoredRawFile[] = [];
  const noteEntries: Array<{ name: string; content: string }> = [];

  for (const file of uploadedFiles) {
    const ext = getExt(file.name);
    if (BROWSER_NOTE_EXTS.has(ext)) {
      const content = (await file.text()).trim();
      if (content.length > 0) {
        noteEntries.push({ name: file.name, content });
      }
      continue;
    }
    if (SERVER_ONLY_EXTS.has(ext)) {
      throw new BrowserUploadError(
        400,
        `Browser Wasm mode supports .xlsx, .csv, and .parquet files. Switch to Server mode in Settings to ingest '${file.name}'.`,
      );
    }
    if (!BROWSER_TABULAR_EXTS.has(ext)) {
      throw new BrowserUploadError(
        400,
        `Unsupported file format: '${file.name}'.`,
      );
    }
    if (ext === ".xlsx") {
      const sheetFiles = await parseXlsx(file, usedNames, slugifyTableName);
      rawFiles.push(...sheetFiles);
      continue;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    rawFiles.push({
      name: file.name,
      ext,
      tableName: slugifyTableName(file.name, usedNames),
      bytes,
    });
  }

  if (rawFiles.length === 0) {
    throw new BrowserUploadError(
      400,
      "Please choose at least one .xlsx, .csv, or .parquet data file.",
    );
  }

  if (calendarBytes && calendarFile) {
    rawFiles.push({
      name: calendarFile.name,
      ext: ".csv",
      tableName: "calendar",
      bytes: calendarBytes,
    });
  }

  const readme =
    noteEntries.length === 0
      ? ""
      : noteEntries.length === 1
        ? noteEntries[0].content
        : noteEntries.map((n) => `## ${n.name}\n\n${n.content}`).join("\n\n");

  let rulebook = String(rulebookText ?? "");
  if (rulebookFile instanceof File && rulebookFile.name) {
    const rbExt = getExt(rulebookFile.name);
    if (!BROWSER_NOTE_EXTS.has(rbExt)) {
      throw new BrowserUploadError(
        400,
        `Unsupported rulebook extension '${rbExt}'; allowed: .md, .txt`,
      );
    }
    rulebook = await rulebookFile.text();
  }
  const hasRulebook = Boolean(rulebook.trim());
  const rulebookSha256 = hasRulebook ? await computeSha256Hex(rulebook) : null;

  return {
    files: rawFiles,
    readme,
    rulebook: hasRulebook ? rulebook : "",
    rulebookSha256,
  };
}
