import type { SqlLineage } from "../../lib/types.ts";

const ALLOWED_START_BASE = new Set([
  "select",
  "with",
  "values",
  "show",
  "describe",
  "desc",
  "explain",
  "summarize",
  "table",
]);

const FORBIDDEN_KEYWORDS = new Set([
  "insert",
  "update",
  "delete",
  "merge",
  "replace_into",
  "create",
  "drop",
  "alter",
  "truncate",
  "attach",
  "detach",
  "copy",
  "export",
  "import",
  "load",
  "install",
  "pragma",
  "set",
  "reset",
  "call",
  "checkpoint",
  "vacuum",
  "force",
  "use",
]);

const FORBIDDEN_FN_RE =
  /^(?:read_[a-z0-9_]+|scan_[a-z0-9_]+|[a-z0-9_]+_scan|pragma_[a-z0-9_]+|iceberg_[a-z0-9_]+|delta_[a-z0-9_]+|excel_[a-z0-9_]+|duckdb_[a-z0-9_]+|parquet_[a-z0-9_]+|sniff_csv|glob|httpfs|current_setting|getenv|system|shell)$/i;

/**
 * Strip SQL comments and mask single-quoted string literals ('...') while
 * preserving double-quoted identifiers ("Trạng thái").
 */
export function stripCommentsAndMaskStrings(sql: string): string {
  const out: string[] = [];
  let i = 0;
  const n = sql.length;

  while (i < n) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Line comment
    if (ch === "-" && next === "-") {
      while (i < n && sql[i] !== "\n") i += 1;
      out.push(" ");
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(sql[i] === "*" && sql[i + 1] === "/")) i += 1;
      i += 2;
      out.push(" ");
      continue;
    }

    // Single-quoted string literal -> mask contents as ''
    if (ch === "'") {
      i += 1;
      while (i < n) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      out.push("''");
      continue;
    }

    // Double-quoted identifier -> preserve verbatim
    if (ch === '"') {
      out.push('"');
      i += 1;
      while (i < n) {
        out.push(sql[i]);
        if (sql[i] === '"') {
          if (sql[i + 1] === '"') {
            i += 1;
            out.push(sql[i]);
            i += 1;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}

/** Mask double-quoted identifiers too when scanning strictly for SQL keywords/functions. */
function maskIdentifiers(maskedSql: string): string {
  return maskedSql.replace(/"(?:""|[^"])*"/g, " _IDENT_ ");
}

/**
 * Client-side Guard 2 read-only SQL validator for DuckDB-Wasm.
 * Returns a human-readable error message when blocked, or `null` when safe.
 */
export function validateBrowserReadonlySql(
  sql: string,
  options?: { allowFromFirst?: boolean },
): string | null {
  const raw = String(sql ?? "").trim();
  if (!raw) {
    return "Blocked empty SQL query.";
  }

  const masked = stripCommentsAndMaskStrings(raw).trim();
  if (!masked) {
    return "Blocked empty SQL query.";
  }

  // Strip a single trailing semicolon; block any remaining semicolons (multi-statement).
  const withoutTrailing = masked.replace(/;\s*$/, "").trim();
  if (!withoutTrailing) {
    return "Blocked empty SQL query.";
  }
  if (withoutTrailing.includes(";")) {
    return "Blocked multi-statement SQL (Guard 2 allows one read-only query).";
  }

  const kwView = maskIdentifiers(withoutTrailing);
  const firstMatch = kwView.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)/);
  if (!firstMatch) {
    if (/^\s*\(/.test(kwView)) {
      // Allow parenthesized SELECT / VALUES queries only if no forbidden tokens below.
    } else {
      return "Blocked non-read-only SQL statement.";
    }
  } else {
    const firstKw = firstMatch[1].toLowerCase();
    const allowFrom = Boolean(options?.allowFromFirst);
    if (
      !ALLOWED_START_BASE.has(firstKw) &&
      !(allowFrom && firstKw === "from")
    ) {
      return `Blocked disallowed statement starting with ${firstKw.toUpperCase()} (Guard 2 read-only mode).`;
    }
  }

  // Block single-quoted DuckDB replacement scans: FROM '/etc/hosts', JOIN 'secret.parquet', FROM tbl, 'file.csv'
  if (
    /\b(?:from|join)\s+''/i.test(kwView) ||
    /\bfrom\s+[^()]+,\s*''/i.test(kwView)
  ) {
    return "Blocked direct file/path scan literal in FROM/JOIN clause (Guard 2).";
  }
  // Also catch CTE / subquery pattern: , 'secret.parquet'
  if (
    /\b(?:from|join)\s+(?:_IDENT_|[A-Za-z_][A-Za-z0-9_.]*)(?:\s+(?:as\s+)?(?:_IDENT_|[A-Za-z_][A-Za-z0-9_]*))?\s*,\s*''/i.test(
      kwView,
    )
  ) {
    return "Blocked direct file/path scan literal in FROM clause (Guard 2).";
  }

  // Block SELECT ... INTO
  if (/\bselect\b[\s\S]*?\binto\b/i.test(kwView)) {
    return "Blocked SELECT ... INTO statement (Guard 2 read-only mode).";
  }

  // Block forbidden DDL/DML/session/extension keywords anywhere in unquoted SQL
  const kwTokens = kwView.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g) ?? [];
  for (const tok of kwTokens) {
    const lower = tok.toLowerCase();
    if (FORBIDDEN_KEYWORDS.has(lower)) {
      // Permit `set` only inside harmless expressions? No — fail closed like DuckDB Guard 2.
      // Exception: DuckDB `OFFSET` doesn't match `set`; `RESET` is blocked.
      return `Blocked forbidden keyword ${tok.toUpperCase()} (Guard 2 read-only mode).`;
    }
  }

  // Block forbidden table/file/system functions (even nested in CTEs or subqueries)
  const fnRe = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  for (let m = fnRe.exec(kwView); m !== null; m = fnRe.exec(kwView)) {
    const fnName = m[1];
    if (FORBIDDEN_FN_RE.test(fnName)) {
      return `Blocked forbidden function ${fnName}() (Guard 2 read-only mode).`;
    }
  }

  return null;
}

function unquoteIdent(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1).replaceAll('""', '"');
  }
  return s;
}

/**
 * Lightweight client-side SQL lineage extractor (tables & referenced columns,
 * excluding CTE aliases) for SQL Lineage chips in ProofInspector.
 */
export function extractBrowserSqlLineage(sql: string): SqlLineage {
  const cleaned = stripCommentsAndMaskStrings(String(sql ?? "")).trim();
  if (!cleaned) return { tables: [], columns: [] };

  // Collect CTE aliases defined in WITH clauses
  const cteNames = new Set<string>();
  const cteRe =
    /(?:^|,|\bwith\b(?:\s+recursive)?)\s*("(?:""|[^"])*"|[A-Za-z_][A-Za-z0-9_]*)\s+as\s*\(/gi;
  for (let m = cteRe.exec(cleaned); m !== null; m = cteRe.exec(cleaned)) {
    cteNames.add(unquoteIdent(m[1]).toLowerCase());
  }

  // Extract referenced tables after FROM / JOIN
  const tableSet = new Set<string>();
  const tables: string[] = [];
  const tblRe = /\b(?:from|join)\s+("(?:""|[^"])*"|[A-Za-z_][A-Za-z0-9_.]*)/gi;
  for (let m = tblRe.exec(cleaned); m !== null; m = tblRe.exec(cleaned)) {
    const name = unquoteIdent(m[1]);
    const lower = name.toLowerCase();
    if (!name || cteNames.has(lower) || tableSet.has(lower)) continue;
    tableSet.add(lower);
    tables.push(name);
  }

  // Extract quoted identifiers (excluding table names and CTE aliases) as column hints
  const colSet = new Set<string>();
  const columns: string[] = [];
  const quotedRe = /("(?:""|[^"])*")/g;
  for (let m = quotedRe.exec(cleaned); m !== null; m = quotedRe.exec(cleaned)) {
    const name = unquoteIdent(m[1]);
    const lower = name.toLowerCase();
    if (
      !name ||
      tableSet.has(lower) ||
      cteNames.has(lower) ||
      colSet.has(lower)
    ) {
      continue;
    }
    colSet.add(lower);
    columns.push(name);
  }

  // Also pick qualified references like t.col_name when not already captured
  const qualRe =
    /\b[A-Za-z_][A-Za-z0-9_]*\.("(?:""|[^"])*"|[A-Za-z_][A-Za-z0-9_]*)/g;
  for (let m = qualRe.exec(cleaned); m !== null; m = qualRe.exec(cleaned)) {
    const name = unquoteIdent(m[1]);
    const lower = name.toLowerCase();
    if (!name || lower === "*" || colSet.has(lower) || tableSet.has(lower)) {
      continue;
    }
    colSet.add(lower);
    columns.push(name);
  }

  return { tables, columns };
}
