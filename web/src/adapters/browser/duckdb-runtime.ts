import * as duckdb from "@duckdb/duckdb-wasm";
import ehWorkerUrl from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import ehWasmUrl from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import type { SqlExecutionProof } from "@/lib/types";
import type { DuckDbLoadStage, DuckDbStageCallback } from "../browser-stages";
import {
  type CsvRejectInfo,
  isolateAndScanWorkspace,
  type MinimalQueryRunner,
  quoteIdent,
} from "./browser-traps";
import { idbGetWorkspace, type StoredRawFile } from "./idb-store";
import {
  extractBrowserSqlLineage,
  validateBrowserReadonlySql,
} from "./sql-guard";

export type BrowserStorageMode = "opfs" | "memory-idb";
export type { DuckDbLoadStage, DuckDbStageCallback };

const OPFS_PREFIX = "sheetproof_ws_";
let storageMode: BrowserStorageMode = "memory-idb";
let duckdbInstanceReady = false;
let duckdbInstancePromise: Promise<{
  db: duckdb.AsyncDuckDB;
  mode: BrowserStorageMode;
}> | null = null;
let openWorkspaceFile: string | null = null;
let opQueue: Promise<unknown> = Promise.resolve();

function withDbLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = opQueue.then(fn, fn);
  opQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function legacyOpfsFileName(workspaceId: string): string {
  const safe = workspaceId.replace(/[^A-Za-z0-9._-]/g, "_");
  return `${OPFS_PREFIX}${safe}.duckdb`;
}

export function newVersionedOpfsFileName(workspaceId: string): string {
  const safe = workspaceId.replace(/[^A-Za-z0-9._-]/g, "_");
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${OPFS_PREFIX}${safe}_${stamp}_${rand}.duckdb`;
}

async function removeOpfsEntryAndWal(fileName: string): Promise<void> {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.storage &&
      typeof navigator.storage.getDirectory === "function"
    ) {
      const dir = await navigator.storage.getDirectory();
      await dir.removeEntry(fileName).catch(() => undefined);
      await dir.removeEntry(`${fileName}.wal`).catch(() => undefined);
    }
  } catch {
    // Ignore OPFS cleanup errors
  }
}

async function detectOpfsSupport(): Promise<boolean> {
  try {
    if (
      typeof navigator === "undefined" ||
      !navigator.storage ||
      typeof navigator.storage.getDirectory !== "function"
    ) {
      return false;
    }
    const dir = await navigator.storage.getDirectory();
    const probeName = "__sheetproof_probe.tmp";
    const handle = await dir.getFileHandle(probeName, { create: true });
    // Verify SyncAccessHandle exists on workers by probing handle presence
    if (!handle) return false;
    await dir.removeEntry(probeName).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

async function getDuckDb(): Promise<{
  db: duckdb.AsyncDuckDB;
  mode: BrowserStorageMode;
}> {
  if (duckdbInstancePromise) return duckdbInstancePromise;
  duckdbInstancePromise = (async () => {
    const logger = new duckdb.VoidLogger();
    // Single-threaded EH bundle — NO COOP/COEP headers required so Google Fonts
    // and cross-origin BYOK LLM fetch() calls work cleanly.
    const worker = new Worker(ehWorkerUrl);
    const db = new duckdb.AsyncDuckDB(logger, worker);
    await db.instantiate(ehWasmUrl);
    const hasOpfs = await detectOpfsSupport();
    storageMode = hasOpfs ? "opfs" : "memory-idb";
    duckdbInstanceReady = true;
    return { db, mode: storageMode };
  })();
  return duckdbInstancePromise;
}

export function isDuckDbWasmLoaded(): boolean {
  return duckdbInstanceReady;
}

export async function getBrowserStorageMode(): Promise<BrowserStorageMode> {
  if (duckdbInstancePromise) {
    const { mode } = await duckdbInstancePromise;
    return mode;
  }
  const hasOpfs = await detectOpfsSupport();
  storageMode = hasOpfs ? "opfs" : "memory-idb";
  return storageMode;
}

function toJsonSafeScalar(value: unknown, typeHint = ""): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") {
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : value.toString();
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "boolean") return value;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? null
      : value.toISOString().slice(0, 10);
  }
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) {
    return new TextDecoder().decode(value);
  }
  if (typeof value === "object") {
    const upper = typeHint.toUpperCase();
    // Handle Arrow Decimal / Int128-like objects exposing toString or valueOf
    if (
      typeof (value as { toJSON?: () => unknown }).toJSON === "function" &&
      !upper.includes("STRUCT") &&
      !upper.includes("MAP")
    ) {
      const jsonVal = (value as { toJSON: () => unknown }).toJSON();
      if (jsonVal !== value) return toJsonSafeScalar(jsonVal, typeHint);
    }
    if (upper.includes("DECIMAL") && typeof value.toString === "function") {
      const n = Number(value.toString());
      return Number.isFinite(n) ? n : value.toString();
    }
    if (
      typeof (value as { toArray?: () => unknown[] }).toArray === "function"
    ) {
      return (value as { toArray: () => unknown[] })
        .toArray()
        .map((item) => toJsonSafeScalar(item));
    }
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function arrowTableToRows(
  table: {
    schema: { fields: Array<{ name: string; type: unknown }> };
    numRows: number;
    getChildAt(index: number): { get(row: number): unknown } | null;
  },
  maxRows?: number,
): {
  columns: string[];
  rows: unknown[][];
  totalRows: number;
} {
  const fields = table.schema.fields ?? [];
  const columns = fields.map((f) => f.name);
  const typeHints = fields.map((f) => String(f.type ?? ""));
  const totalRows = table.numRows;
  const limit =
    typeof maxRows === "number" && maxRows > 0
      ? Math.min(totalRows, maxRows)
      : totalRows;
  const colVectors = fields.map((_, i) => table.getChildAt(i));
  const rows: unknown[][] = [];

  for (let r = 0; r < limit; r += 1) {
    const row: unknown[] = new Array(columns.length);
    for (let c = 0; c < columns.length; c += 1) {
      const raw = colVectors[c]?.get(r) ?? null;
      const hint = typeHints[c] ?? "";
      // DuckDB-Wasm Arrow Date32/Date64 often returns epoch ms number
      if (typeof raw === "number" && /^DATE\b/i.test(hint)) {
        const d = new Date(raw);
        row[c] = Number.isNaN(d.getTime()) ? raw : d.toISOString().slice(0, 10);
      } else if (typeof raw === "bigint" && /^DATE\b/i.test(hint)) {
        const d = new Date(Number(raw));
        row[c] = Number.isNaN(d.getTime())
          ? String(raw)
          : d.toISOString().slice(0, 10);
      } else {
        row[c] = toJsonSafeScalar(raw, hint);
      }
    }
    rows.push(row);
  }
  return { columns, rows, totalRows };
}

function makeRunner(conn: duckdb.AsyncDuckDBConnection): MinimalQueryRunner {
  return {
    async queryRows(sql: string) {
      const res = await conn.query(sql);
      const { columns, rows } = arrowTableToRows(res);
      return { columns, rows };
    },
    async exec(sql: string) {
      await conn.query(sql);
    },
  };
}

async function openWorkspaceDbFileUnlocked(
  db: duckdb.AsyncDuckDB,
  mode: BrowserStorageMode,
  fileName: string,
  forceNew = false,
): Promise<{ usedOpfs: boolean }> {
  if (!forceNew && openWorkspaceFile === fileName) {
    return { usedOpfs: mode === "opfs" };
  }
  if (mode === "opfs") {
    try {
      const root = await navigator.storage.getDirectory();
      if (forceNew) {
        // Release the previously open handle without deleting the old workspace DB file.
        await db.open({ path: ":memory:" }).catch(() => undefined);
        await db.dropFiles().catch(() => undefined);
      } else {
        // Remove empty 0-byte OPFS files left behind by interrupted opens.
        try {
          const existing = await root.getFileHandle(fileName, {
            create: false,
          });
          const file = await existing.getFile();
          if (file.size === 0) {
            await root.removeEntry(fileName).catch(() => undefined);
          }
        } catch {
          // File does not exist yet — DuckDB-Wasm will initialize it on open.
        }
      }
      await db.open({
        path: `opfs://${fileName}`,
        accessMode: duckdb.DuckDBAccessMode.READ_WRITE,
        opfs: { fileHandling: "auto" },
      });
      openWorkspaceFile = fileName;
      return { usedOpfs: true };
    } catch {
      await db.dropFiles().catch(() => undefined);
      await db.reset().catch(() => undefined);
      storageMode = "memory-idb";
    }
  }
  await db.open({ path: ":memory:" });
  openWorkspaceFile = fileName;
  return { usedOpfs: false };
}

async function readCsvRejects(
  conn: duckdb.AsyncDuckDBConnection,
): Promise<CsvRejectInfo | null> {
  try {
    const countRes = await conn.query(
      "SELECT COUNT(DISTINCT line) AS cnt FROM reject_errors",
    );
    const cnt = Number(arrowTableToRows(countRes).rows[0]?.[0] ?? 0);
    if (!Number.isFinite(cnt) || cnt <= 0) return null;
    const sampleRes = await conn.query(
      "SELECT line, error_type, error_message, csv_line FROM reject_errors ORDER BY line LIMIT 5",
    );
    const { columns, rows } = arrowTableToRows(sampleRes);
    const sampleRows = rows.map((r) => {
      const obj: Record<string, unknown> = {};
      columns.forEach((col, i) => {
        obj[col] = r[i];
      });
      return obj;
    });
    return { rejectedCount: cnt, sampleRows };
  } catch {
    return null;
  } finally {
    await conn
      .query("DROP TABLE IF EXISTS reject_errors")
      .catch(() => undefined);
    await conn
      .query("DROP TABLE IF EXISTS reject_scans")
      .catch(() => undefined);
  }
}

async function loadRawFilesIntoConn(
  db: duckdb.AsyncDuckDB,
  conn: duckdb.AsyncDuckDBConnection,
  files: StoredRawFile[],
): Promise<{
  tableNames: string[];
  sourceFileMap: Record<string, string>;
  csvRejectsByTable: Record<string, CsvRejectInfo>;
}> {
  const tableNames: string[] = [];
  const sourceFileMap: Record<string, string> = {};
  const csvRejectsByTable: Record<string, CsvRejectInfo> = {};

  for (const file of files) {
    const virtualName = `__sp_upload_${file.tableName}.${file.ext.replace(/^\./, "")}`;
    const qt = quoteIdent(file.tableName);
    const stagedName = `__sp_load_${file.tableName.replace(/[^a-zA-Z0-9_]/g, "_")}`;
    const qStaged = quoteIdent(stagedName);
    const srcLit = file.name.replaceAll("'", "''");
    const vLit = virtualName.replaceAll("'", "''");

    await db.registerFileBuffer(virtualName, new Uint8Array(file.bytes));
    try {
      if (file.ext === ".parquet") {
        await conn.query(
          `CREATE OR REPLACE TEMP TABLE ${qStaged} AS SELECT * FROM read_parquet('${vLit}')`,
        );
      } else {
        await conn
          .query("DROP TABLE IF EXISTS reject_errors")
          .catch(() => undefined);
        await conn
          .query("DROP TABLE IF EXISTS reject_scans")
          .catch(() => undefined);
        try {
          await conn.query(
            `CREATE OR REPLACE TEMP TABLE ${qStaged} AS SELECT * FROM read_csv_auto('${vLit}', header=true, ignore_errors=true, store_rejects=true)`,
          );
          const rejects = await readCsvRejects(conn);
          if (rejects) {
            csvRejectsByTable[file.tableName] = rejects;
          }
        } catch {
          await conn.query(
            `CREATE OR REPLACE TEMP TABLE ${qStaged} AS SELECT * FROM read_csv_auto('${vLit}', header=true, ignore_errors=false)`,
          );
        }
      }
      const sheetLit = (file.sheetName ?? file.tableName).replaceAll("'", "''");
      const rowOffset = Math.max(1, Math.trunc(file.sourceRowOffset ?? 1));
      await conn.query(`
        CREATE OR REPLACE TABLE ${qt} AS
        SELECT
          *,
          '${srcLit}' AS "__source_file",
          '${sheetLit}' AS "__source_sheet",
          (ROW_NUMBER() OVER () + ${rowOffset - 1}) AS "__source_row"
        FROM ${qStaged}
      `);
      await conn.query(`DROP TABLE IF EXISTS ${qStaged}`);
      tableNames.push(file.tableName);
      sourceFileMap[file.tableName] = file.name;
    } finally {
      await db.dropFile(virtualName).catch(() => undefined);
    }
  }

  return { tableNames, sourceFileMap, csvRejectsByTable };
}

async function hasExistingTables(
  conn: duckdb.AsyncDuckDBConnection,
  expectedNames: string[],
): Promise<boolean> {
  if (expectedNames.length === 0) return false;
  try {
    const res = await conn.query("SHOW TABLES");
    const existing = new Set(
      arrowTableToRows(res).rows.map((r) => String(r[0] ?? "")),
    );
    return expectedNames.every((name) => existing.has(name));
  } catch {
    return false;
  }
}

export async function ingestWorkspaceFilesInDuckDb(
  workspaceId: string,
  files: StoredRawFile[],
  onStage?: DuckDbStageCallback,
): Promise<{
  tables: Awaited<ReturnType<typeof isolateAndScanWorkspace>>["tables"];
  excludedTables: Awaited<
    ReturnType<typeof isolateAndScanWorkspace>
  >["excludedTables"];
  traps: Awaited<ReturnType<typeof isolateAndScanWorkspace>>["traps"];
  usedOpfs: boolean;
  opfsFileName?: string;
}> {
  return withDbLock(async () => {
    if (!duckdbInstanceReady) {
      onStage?.("engine");
    }
    const { db, mode } = await getDuckDb();
    // Write to a fresh versioned OPFS file so a failed overwrite never destroys the previous workspace DB.
    const targetFile = newVersionedOpfsFileName(workspaceId);
    const { usedOpfs } = await openWorkspaceDbFileUnlocked(
      db,
      mode,
      targetFile,
      true,
    );
    const conn = await db.connect();
    try {
      onStage?.("data");
      const { tableNames, sourceFileMap, csvRejectsByTable } =
        await loadRawFilesIntoConn(db, conn, files);
      onStage?.("traps");
      const scanned = await isolateAndScanWorkspace(
        makeRunner(conn),
        tableNames,
        sourceFileMap,
        csvRejectsByTable,
      );
      if (usedOpfs) {
        await conn.query("CHECKPOINT").catch(() => undefined);
        await conn.query("FORCE CHECKPOINT").catch(() => undefined);
        await db.flushFiles().catch(() => undefined);
      }
      return {
        ...scanned,
        usedOpfs,
        opfsFileName: usedOpfs ? targetFile : undefined,
      };
    } catch (err) {
      await conn.close().catch(() => undefined);
      if (usedOpfs) {
        await db.open({ path: ":memory:" }).catch(() => undefined);
        openWorkspaceFile = null;
        await removeOpfsEntryAndWal(targetFile);
      }
      throw err;
    } finally {
      await conn.close().catch(() => undefined);
    }
  });
}

async function ensureWorkspaceHydratedUnlocked(
  db: duckdb.AsyncDuckDB,
  mode: BrowserStorageMode,
  workspaceId: string,
): Promise<duckdb.AsyncDuckDBConnection> {
  const record = await idbGetWorkspace(workspaceId);
  const targetFile = record?.opfsFileName ?? legacyOpfsFileName(workspaceId);
  const { usedOpfs } = await openWorkspaceDbFileUnlocked(
    db,
    mode,
    targetFile,
    false,
  );
  const conn = await db.connect();
  const expectedNames = (record?.meta.tables ?? []).map((t) => t.name);
  const alreadyPresent = await hasExistingTables(conn, expectedNames);
  if (!alreadyPresent && record?.rawFiles && record.rawFiles.length > 0) {
    const { tableNames, sourceFileMap, csvRejectsByTable } =
      await loadRawFilesIntoConn(db, conn, record.rawFiles);
    await isolateAndScanWorkspace(
      makeRunner(conn),
      tableNames,
      sourceFileMap,
      csvRejectsByTable,
    );
    if (usedOpfs) {
      await conn.query("CHECKPOINT").catch(() => undefined);
      await conn.query("FORCE CHECKPOINT").catch(() => undefined);
      await db.flushFiles().catch(() => undefined);
    }
  }
  return conn;
}

export async function executeWorkspaceReadonlySql(
  workspaceId: string,
  sql: string,
  options?: {
    maxRows?: number;
    timeoutMs?: number;
    allowFromFirst?: boolean;
  },
): Promise<{
  blocked: boolean;
  detail?: string;
  proof: SqlExecutionProof;
}> {
  const t0 = performance.now();
  const maxRows = options?.maxRows ?? 2000;
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const guardError = validateBrowserReadonlySql(sql, {
    allowFromFirst: options?.allowFromFirst ?? false,
  });
  const lineage = extractBrowserSqlLineage(sql);

  if (guardError) {
    return {
      blocked: true,
      detail: guardError,
      proof: {
        sql,
        columns: [],
        rows: [],
        total_rows_returned: 0,
        elapsed_ms: Math.round((performance.now() - t0) * 100) / 100,
        error: guardError,
        missing_filter_values: [],
        sample_index: null,
        lineage,
      },
    };
  }

  return withDbLock(async () => {
    const { db, mode } = await getDuckDb();
    let conn: duckdb.AsyncDuckDBConnection | null = null;
    try {
      conn = await ensureWorkspaceHydratedUnlocked(db, mode, workspaceId);
      // Best-effort harden external access if supported in DuckDB-Wasm build
      await conn
        .query("SET enable_external_access = false")
        .catch(() => undefined);

      let timeoutId: number | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(
            new Error(
              `Query timed out after ${Math.round(timeoutMs / 1000)}s.`,
            ),
          );
        }, timeoutMs);
      });

      const table = await Promise.race([
        conn.query(sql),
        timeoutPromise,
      ]).finally(() => {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      });

      const { columns, rows, totalRows } = arrowTableToRows(table, maxRows);
      return {
        blocked: false,
        proof: {
          sql,
          columns,
          rows,
          total_rows_returned: totalRows,
          elapsed_ms: Math.round((performance.now() - t0) * 100) / 100,
          error: null,
          missing_filter_values: [],
          sample_index: null,
          lineage,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        blocked: false,
        proof: {
          sql,
          columns: [],
          rows: [],
          total_rows_returned: 0,
          elapsed_ms: Math.round((performance.now() - t0) * 100) / 100,
          error: msg,
          missing_filter_values: [],
          sample_index: null,
          lineage,
        },
      };
    } finally {
      if (conn) await conn.close().catch(() => undefined);
    }
  });
}

export async function deleteOpfsFileByName(fileName: string): Promise<void> {
  return withDbLock(async () => {
    if (openWorkspaceFile === fileName && duckdbInstancePromise) {
      try {
        const { db } = await duckdbInstancePromise;
        await db.open({ path: ":memory:" });
      } catch {
        // Ignore close/reopen errors during cleanup
      }
      openWorkspaceFile = null;
    }
    await removeOpfsEntryAndWal(fileName);
  });
}

export async function deleteWorkspaceDuckDbFile(
  workspaceId: string,
): Promise<void> {
  const record = await idbGetWorkspace(workspaceId);
  const candidates = new Set<string>([legacyOpfsFileName(workspaceId)]);
  if (record?.opfsFileName) candidates.add(record.opfsFileName);
  for (const fname of candidates) {
    await deleteOpfsFileByName(fname);
  }
}
