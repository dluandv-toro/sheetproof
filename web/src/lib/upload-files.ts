export type UploadFileRole = "data" | "rulebook" | "calendar" | "readme";

const SERVER_TABULAR_EXTS = new Set([
  ".xlsx",
  ".csv",
  ".db",
  ".sqlite",
  ".sqlite3",
]);
const BROWSER_TABULAR_EXTS = new Set([".xlsx", ".csv", ".parquet"]);
const TABULAR_EXTS = new Set([...SERVER_TABULAR_EXTS, ...BROWSER_TABULAR_EXTS]);
const NOTE_EXTS = new Set([".md", ".txt"]);
const SUPPORTED_EXTS = new Set([...TABULAR_EXTS, ...NOTE_EXTS]);

const RULEBOOK_STEM_RE = /(?:rulebook|quy[_\s-]?tac|rules?)/i;

export function getUploadFileExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
}

/**
 * Classifies an uploaded file into its SheetProof role:
 * - `calendar*.csv` -> `calendar`
 * - `.md` / `.txt` whose stem matches rulebook/quy_tac/rules -> `rulebook`
 * - all other `.md` / `.txt` (README.md, notes.md, README.txt, etc.) -> `readme`
 * - supported tabular files -> `data`
 */
export function classifyUploadFileRole(name: string): UploadFileRole | null {
  const lower = name.toLowerCase();
  const ext = getUploadFileExt(lower);
  if (!SUPPORTED_EXTS.has(ext)) return null;
  if (ext === ".csv" && lower.startsWith("calendar")) return "calendar";
  if (NOTE_EXTS.has(ext)) {
    const stem = ext ? lower.slice(0, -ext.length) : lower;
    return RULEBOOK_STEM_RE.test(stem) ? "rulebook" : "readme";
  }
  return "data";
}

/**
 * Converts a `.txt` notes filename to `.md` so Server mode (`src/api.py`)
 * accepts README/notes files in the `files` upload field without backend edits.
 */
export function toMarkdownFilename(name: string): string {
  const ext = getUploadFileExt(name);
  if (ext === ".md") return name;
  if (ext === ".txt") {
    return `${name.slice(0, -ext.length)}.md`;
  }
  return `${name}.md`;
}
