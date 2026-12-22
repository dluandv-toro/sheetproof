import {
  describeConsensus,
  inferAnswerTypeHint,
  parseAnswer,
} from "./answer.ts";
import { formatCellValue, formatDurationMs, formatNumber } from "./format.ts";
import { formatTrapCopy } from "./traps.ts";
import type {
  ConversationMessage,
  ConversationSummary,
  ProofResponse,
} from "./types.ts";

const MAX_LIST_ITEMS = 50;
const MAX_TABLE_ROWS = 50;

function stripDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

function slugify(value: string, maxLen: number): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/g, "");
}

function escapeMdCell(value: unknown): string {
  return formatCellValue(value).replaceAll("|", "\\|").replace(/\r?\n/g, " ");
}

export function buildMarkdownExportFilename(
  workspaceId: string,
  title?: string | null,
): string {
  const wsSlug = slugify(workspaceId, 24) || "workspace";
  const titleSlug = slugify(title ?? "", 48) || "thread";
  return `${wsSlug}-${titleSlug}.md`;
}

interface ExportTurn {
  question: string;
  mode: string;
  asOfDate: string | null;
  proof: ProofResponse | null;
}

function pairMessages(messages: ConversationMessage[]): ExportTurn[] {
  const turns: ExportTurn[] = [];
  let pendingUser: ConversationMessage | null = null;
  for (const m of messages) {
    if (m.role === "user") {
      pendingUser = m;
      continue;
    }
    const proof = m.proof ?? null;
    turns.push({
      question: pendingUser?.content || proof?.question || "",
      mode: m.mode || pendingUser?.mode || proof?.mode || "fast",
      asOfDate:
        m.as_of_date ?? pendingUser?.as_of_date ?? proof?.as_of_date ?? null,
      proof,
    });
    pendingUser = null;
  }
  if (pendingUser) {
    turns.push({
      question: pendingUser.content,
      mode: pendingUser.mode || "fast",
      asOfDate: pendingUser.as_of_date ?? null,
      proof: null,
    });
  }
  return turns;
}

function formatAnswerSection(proof: ProofResponse): string[] {
  const parsed = parseAnswer(
    proof.answer,
    inferAnswerTypeHint(proof),
    proof.winning_proof,
  );
  if (parsed.kind === "null") {
    return [
      proof.status === "unanswerable"
        ? "Insufficient data in this workspace to answer."
        : "—",
    ];
  }
  if (
    parsed.kind === "number" ||
    parsed.kind === "percent" ||
    parsed.kind === "boolean" ||
    parsed.kind === "date"
  ) {
    return [`**${parsed.formatted}**`];
  }
  if (parsed.kind === "string") {
    return [parsed.formatted];
  }
  if (parsed.kind === "list") {
    if (parsed.totalItems === 0) return ["_Empty list (0 items)._"];
    const visible = parsed.items.slice(0, MAX_LIST_ITEMS);
    const lines = visible.map((item, idx) => `${idx + 1}. ${item}`);
    const remaining = parsed.totalItems - visible.length;
    if (remaining > 0) {
      lines.push(
        "",
        `_Truncated: showing ${formatNumber(visible.length)} of ${formatNumber(parsed.totalItems)} items._`,
      );
    }
    return lines;
  }

  // Table
  if (parsed.columns.length === 0) {
    return ["_Empty result table._"];
  }
  const header = `| ${parsed.columns.map(escapeMdCell).join(" | ")} |`;
  const divider = `| ${parsed.columns.map(() => "---").join(" | ")} |`;
  const visibleRows = parsed.rows.slice(0, MAX_TABLE_ROWS);
  const body = visibleRows.map(
    (row) =>
      `| ${parsed.columns.map((_, idx) => escapeMdCell(row[idx])).join(" | ")} |`,
  );
  const lines = [header, divider, ...body];
  const remaining = parsed.rowCount - visibleRows.length;
  if (remaining > 0) {
    lines.push(
      "",
      `_Showing ${formatNumber(visibleRows.length)} of ${formatNumber(parsed.rowCount)} rows._`,
    );
  }
  return lines;
}

export function formatConversationMarkdown({
  workspaceId,
  workspaceLabel,
  conversation,
  messages,
  exportedAt = new Date().toISOString(),
}: {
  workspaceId: string;
  workspaceLabel?: string | null;
  conversation: ConversationSummary;
  messages: ConversationMessage[];
  exportedAt?: string;
}): string {
  const title =
    conversation.title?.trim() ||
    (conversation.is_default ? "Default thread" : "Untitled thread");
  const wsDisplay =
    workspaceLabel?.trim() && workspaceLabel !== workspaceId
      ? `${workspaceLabel.trim()} (\`${workspaceId}\`)`
      : `\`${workspaceId}\``;

  const lines: string[] = [
    `# ${title}`,
    "",
    `- **Workspace**: ${wsDisplay}`,
    `- **Thread ID**: \`${conversation.id}\``,
    `- **Exported**: ${exportedAt}`,
    "",
  ];

  const turns = pairMessages(messages);
  if (turns.length === 0) {
    lines.push("_No messages in this thread._");
    return `${lines.join("\n")}\n`;
  }

  turns.forEach((turn, idx) => {
    lines.push("---", "", `## Turn ${idx + 1}: ${turn.question}`, "");

    const proof = turn.proof;
    if (!proof) {
      lines.push("_No assistant proof recorded for this turn._", "");
      return;
    }

    if (
      proof.resolved_question &&
      proof.resolved_question.trim() !== turn.question.trim()
    ) {
      lines.push(
        `> Interpreted in context: *${proof.resolved_question.trim()}*`,
        "",
      );
    }

    const consensus = describeConsensus(proof);
    const metaParts: string[] = [
      `Status: **${proof.status}**`,
      `Mode: ${turn.mode === "thorough" ? "Deep" : "Fast"}`,
    ];
    if (consensus.timelineFragment) {
      metaParts.push(`Consensus: ${consensus.timelineFragment}`);
    }
    metaParts.push(
      `Elapsed: ${formatDurationMs(proof.elapsed_ms)}`,
      `LLM calls: ${formatNumber(proof.llm_calls_used)}`,
    );
    if (turn.asOfDate) {
      metaParts.push(`As of: ${turn.asOfDate}`);
    }
    lines.push(metaParts.join(" · "), "");

    if (proof.status === "abstain") {
      lines.push(`> **${consensus.bannerTitle}**: ${consensus.chatNotice}`, "");
    }

    lines.push(...formatAnswerSection(proof), "");

    const win = proof.winning_proof;
    if (win && win.sql.trim().length > 0) {
      lines.push(
        "### SQL Proof",
        "",
        "```sql",
        win.sql.trim(),
        "```",
        "",
        `Executed in ${formatDurationMs(win.elapsed_ms)} · ${formatNumber(win.total_rows_returned)} ${win.total_rows_returned === 1 ? "row" : "rows"}`,
      );
      const tables = win.lineage?.tables ?? [];
      const columns = win.lineage?.columns ?? [];
      if (tables.length > 0 || columns.length > 0) {
        const lineageParts: string[] = [];
        if (tables.length > 0) {
          lineageParts.push(
            `tables: ${tables.map((t) => `\`${t}\``).join(", ")}`,
          );
        }
        if (columns.length > 0) {
          lineageParts.push(
            `columns: ${columns.map((c) => `\`${c}\``).join(", ")}`,
          );
        }
        lines.push(`Lineage — ${lineageParts.join(" · ")}`);
      }
      lines.push("");
    }

    if (proof.applied_rules.length > 0) {
      lines.push("### Applied Rules", "");
      for (const rule of proof.applied_rules) {
        lines.push(`- ${rule}`);
      }
      lines.push("");
    }

    const queryWarnings = proof.trap_warnings.filter(
      (w) => w.scope === "query" || w.scope === "answer",
    );
    if (queryWarnings.length > 0) {
      lines.push("### Data Notes", "");
      for (const warning of queryWarnings) {
        lines.push(`- ${formatTrapCopy(warning).title}`);
      }
      lines.push("");
    }

    if (proof.status === "abstain" && proof.alternative_proofs.length > 0) {
      lines.push("### Candidate SQL Proofs", "");
      proof.alternative_proofs.forEach((alt, altIdx) => {
        if (!alt.sql.trim()) return;
        lines.push(
          `**Candidate #${altIdx + 1}** (${formatDurationMs(alt.elapsed_ms)} · ${formatNumber(alt.total_rows_returned)} rows)`,
          "",
          "```sql",
          alt.sql.trim(),
          "```",
          "",
        );
      });
    }
  });

  return `${lines.join("\n").trimEnd()}\n`;
}

export function downloadMarkdownFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
