"use client";

import { type SqlTokenKind, tokenizeSqlLine } from "@/lib/sql-highlight";

const TOKEN_CLASS: Record<SqlTokenKind, string> = {
  keyword: "font-medium text-[var(--cm-keyword)]",
  fn: "text-[var(--cm-fn)]",
  string: "text-[var(--cm-string)]",
  number: "text-[var(--cm-number)]",
  comment: "italic text-[var(--cm-comment)]",
  plain: "text-ink",
};

function HighlightedTokens({ line }: { line: string }) {
  const tokens = tokenizeSqlLine(line);
  if (tokens.length === 0) return " ";
  let offset = 0;
  return (
    <>
      {tokens.map((tok) => {
        const key = `${offset}:${tok.kind}`;
        offset += tok.text.length;
        return (
          <span key={key} className={TOKEN_CLASS[tok.kind]}>
            {tok.text}
          </span>
        );
      })}
    </>
  );
}

/** Zero-dependency SQL syntax highlighter bound directly to CodeMirror 6 CSS variables. */
export function SqlHighlight({
  sql,
  showLineNumbers = false,
  className = "",
}: {
  sql: string;
  showLineNumbers?: boolean;
  className?: string;
}) {
  const seen = new Map<string, number>();
  const lines = sql.split("\n").map((text, pos) => {
    const count = (seen.get(text) ?? 0) + 1;
    seen.set(text, count);
    return {
      key: count === 1 ? `ln:${text}` : `ln:${text}#${count}`,
      num: pos + 1,
      text,
    };
  });

  if (showLineNumbers) {
    return (
      <div
        className={`bg-surface py-3 font-mono text-[12.5px] leading-[1.65] text-ink ${className}`}
      >
        <table className="w-full table-fixed border-collapse">
          <tbody>
            {lines.map((line) => (
              <tr key={line.key}>
                <td className="w-10 select-none pr-3 pl-3 text-right align-top font-mono text-[11px] text-ink-subtle tabular-nums">
                  {line.num}
                </td>
                <td className="pr-4 whitespace-pre-wrap wrap-break-word font-mono">
                  <HighlightedTokens line={line.text} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <pre
      className={`overflow-x-auto font-mono text-[11.5px] leading-relaxed text-ink ${className}`}
    >
      {lines.map((line) => (
        <div key={line.key}>
          <HighlightedTokens line={line.text} />
        </div>
      ))}
    </pre>
  );
}
