export type SqlTokenKind =
  "keyword" | "fn" | "string" | "number" | "comment" | "plain";

export interface SqlToken {
  text: string;
  kind: SqlTokenKind;
}

const KEYWORDS = new Set([
  "SELECT",
  "FROM",
  "WHERE",
  "GROUP",
  "BY",
  "ORDER",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "JOIN",
  "LEFT",
  "RIGHT",
  "INNER",
  "OUTER",
  "FULL",
  "CROSS",
  "ON",
  "WITH",
  "AS",
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS",
  "NULL",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "DISTINCT",
  "UNION",
  "ALL",
  "ASC",
  "DESC",
  "CAST",
  "TRY_CAST",
  "DROP",
  "TABLE",
  "BETWEEN",
  "LIKE",
  "ILIKE",
  "TIMESTAMP",
  "DATE",
  "TIME",
  "INTERVAL",
  "TRUE",
  "FALSE",
  "EXISTS",
  "USING",
  "OVER",
  "PARTITION",
  "QUALIFY",
  "FILTER",
  "EXTRACT",
  "NULLS",
  "FIRST",
  "LAST",
]);

const FUNCTIONS = new Set([
  "COUNT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
  "COALESCE",
  "STRFTIME",
  "LOWER",
  "UPPER",
  "TRIM",
  "REPLACE",
  "STRIP_ACCENTS",
  "ROUND",
  "NULLIF",
  "DATE_TRUNC",
]);

// Order matters: comments first, then quoted strings/identifiers, then numbers, then words.
const TOKEN_RE =
  /(--[^\n]*|'(?:[^']|'')*'|"(?:[^"]|"")*"|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

/** Lightweight, zero-dependency SQL line tokenizer for read-only proof previews. */
export function tokenizeSqlLine(line: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let lastIndex = 0;

  for (const match of line.matchAll(TOKEN_RE)) {
    const start = match.index ?? 0;
    const text = match[0];
    if (start > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, start), kind: "plain" });
    }

    let kind: SqlTokenKind = "plain";
    if (text.startsWith("--")) {
      kind = "comment";
    } else if (text.startsWith("'") || text.startsWith('"')) {
      kind = "string";
    } else if (/^\d/.test(text)) {
      kind = "number";
    } else {
      const upper = text.toUpperCase();
      if (KEYWORDS.has(upper)) {
        kind = "keyword";
      } else if (FUNCTIONS.has(upper)) {
        kind = "fn";
      }
    }

    tokens.push({ text, kind });
    lastIndex = start + text.length;
  }

  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), kind: "plain" });
  }

  return tokens;
}
