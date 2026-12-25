import type { ConversationMessage } from "../../lib/types.ts";

export interface BrowserHistoryTurn {
  question: string;
  resolvedQuestion?: string | null;
  sql?: string | null;
  answerSummary?: string | null;
}

const SYSTEM_REWRITE =
  "You rewrite follow-up retail spreadsheet questions into ONE standalone question.\n" +
  "Rules:\n" +
  "- Return ONLY the rewritten standalone question (same language as the user: Vietnamese or English).\n" +
  "- Preserve exact entity names, status labels, column names, and date windows from prior turns.\n" +
  "- Do NOT write SQL, explanations, quotes, or answers.\n" +
  "- If the current question is already standalone, return it verbatim.";

const FOLLOWUP_PREFIXES = [
  "the con ",
  "vay con ",
  "con ",
  "so voi ",
  "so sanh voi ",
  "tuong tu ",
  "tuong tu,",
  "tuong tu.",
  "tuong tu?",
  "giong vay",
  "nhu vay",
  "nhu tren",
  "nhu the",
  "ngoai ra",
  "chi tinh ",
  "chi lay ",
  "loc theo ",
  "tach theo ",
  "chia theo ",
  "nhom theo ",
  "gop theo ",
  "bo ",
  "tru ",
  "loai tru ",
  "sap xep ",
  "xep hang ",
  "chi tiet hon",
  "cu the hon",
  "xem chi tiet",
  "tai sao",
  "vi sao",
  "tiep theo",
  "what about ",
  "how about ",
  "and ",
  "also ",
  "compare with ",
  "versus ",
  "vs ",
  "same for ",
  "group by ",
  "breakdown by ",
  "only ",
  "excluding ",
];

const SHORT_PREFIXES = ["vay ", "the "];
const FRAGMENT_PREFIXES = [
  "trong thang ",
  "trong tuan ",
  "trong quy ",
  "trong nam ",
  "cho thang ",
  "cho nam ",
  "o thang ",
];

// Matches src/context.py: intentionally excludes bare "vua roi" so standalone
// questions like "ai mua nhiều nhất tháng vừa rồi?" are NOT rewritten.
const ANAPHORIC_PHRASES = [
  "cua no",
  "cua ho",
  "mon do",
  "mon nay",
  "hang do",
  "hang nay",
  "san pham do",
  "san pham nay",
  "khach do",
  "khach nay",
  "khach hang do",
  "khach hang nay",
  "nhan vien do",
  "chi nhanh do",
  "cua hang do",
  "don do",
  "don hang do",
  "nhom do",
  "nhom tren",
  "loai do",
  "kenh do",
  "muc do",
  "danh sach do",
  "danh sach tren",
  "ket qua tren",
  "ket qua vua roi",
  "bang tren",
  "bang do",
  "bang vua roi",
  "so lieu do",
  "so lieu vua roi",
  "con so do",
  "o tren",
  "cau vua roi",
  "luot vua roi",
  "cau truoc",
  "lan truoc",
  "trong so do",
  "dung dau",
  "mon dau tien",
  "thu hai",
  "thu 2",
  "top tren",
  "that one",
  "those ",
  " above",
  " previous",
];

const TAIL_CUES = ["thi sao", "ra sao"];
const EXACT_SHORT = new Set(["con", "tuong tu", "tiep", "chi tiet", "them"]);

function foldVi(text: string): string {
  return String(text ?? "")
    .replaceAll("đ", "d")
    .replaceAll("Đ", "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function splitWords(folded: string): string[] {
  return folded.split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
}

function hasPhrase(folded: string, phrase: string): boolean {
  const p = phrase.trim();
  if (!p) return false;
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `(?:^|[^\\p{L}\\p{N}_])${escaped}(?:$|[^\\p{L}\\p{N}_])`,
    "u",
  ).test(folded);
}

export function sameQuestionText(a: string, b: string): boolean {
  const norm = (s: string) =>
    String(s ?? "")
      .normalize("NFC")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/^[\s?!.,;:…"'`“”‘’]+|[\s?!.,;:…"'`“”‘’]+$/g, "");
  return norm(a) === norm(b);
}

export function looksBrowserFollowup(question: string): boolean {
  const raw = String(question ?? "").trim();
  if (!raw) return false;
  const folded = foldVi(raw);
  if (!folded) return false;
  const words = splitWords(folded);
  if (words.length === 0) return false;
  const joined = words.join(" ");

  if (EXACT_SHORT.has(joined)) return true;

  for (const pref of FOLLOWUP_PREFIXES) {
    const p = pref.trim();
    if (folded.startsWith(pref) || joined === p || joined.startsWith(`${p} `)) {
      return true;
    }
  }

  if (words.length <= 10) {
    for (const pref of SHORT_PREFIXES) {
      if (folded.startsWith(pref)) return true;
    }
    for (const tail of TAIL_CUES) {
      if (joined === tail || joined.endsWith(` ${tail}`)) return true;
    }
  }

  if (words.length <= 5) {
    for (const pref of FRAGMENT_PREFIXES) {
      if (folded.startsWith(pref)) return true;
    }
  }

  for (const phrase of ANAPHORIC_PHRASES) {
    if (hasPhrase(folded, phrase)) return true;
  }

  return words.length <= 3;
}

function summarizeAnswer(answer: unknown, status?: string): string {
  if (answer === null || answer === undefined) {
    return status === "abstain" ? "abstained" : "none";
  }
  if (Array.isArray(answer)) {
    return answer.length === 0
      ? "empty list"
      : `${answer.length} items (${answer
          .slice(0, 3)
          .map((v) => String(v ?? "").slice(0, 30))
          .join(", ")})`;
  }
  if (typeof answer === "object") {
    const rec = answer as { columns?: unknown[]; rows?: unknown[][] };
    if (Array.isArray(rec.columns) && Array.isArray(rec.rows)) {
      return `table ${rec.rows.length}x${rec.columns.length}`;
    }
    return "object";
  }
  return String(answer).slice(0, 60);
}

export function summarizeBrowserHistory(
  messages: ConversationMessage[],
  maxTurns = 3,
): BrowserHistoryTurn[] {
  const turns: BrowserHistoryTurn[] = [];
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (msg.role !== "user") continue;
    const next = messages[i + 1];
    const proof = next?.role === "assistant" ? next.proof : null;
    if (proof && proof.status === "unanswerable" && !proof.winning_proof?.sql) {
      continue;
    }
    turns.push({
      question: msg.content,
      resolvedQuestion:
        msg.resolved_question ?? proof?.resolved_question ?? null,
      sql: proof?.winning_proof?.sql?.slice(0, 320) ?? null,
      answerSummary: proof ? summarizeAnswer(proof.answer, proof.status) : null,
    });
  }
  return turns.slice(-maxTurns);
}

export function buildBrowserRewriteMessages(
  question: string,
  history: BrowserHistoryTurn[],
): Array<{ role: "system" | "user"; content: string }> {
  const lines = history.slice(-3).map((t, idx) => {
    const q = (t.resolvedQuestion || t.question).trim();
    const parts = [`Turn ${idx + 1}: ${q}`];
    if (t.sql) parts.push(`SQL: ${t.sql}`);
    if (t.answerSummary) parts.push(`Answer: ${t.answerSummary}`);
    return parts.join("\n");
  });
  return [
    { role: "system", content: SYSTEM_REWRITE },
    {
      role: "user",
      content: `History:\n${lines.join("\n\n")}\n\nFollow-up question: ${question}`,
    },
  ];
}

export function cleanRewrittenQuestion(raw: string): string | null {
  let text = String(raw ?? "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  text = text.replace(
    /^(?:câu hỏi(?: độc lập| viết lại| đã diễn giải)?|cau hoi(?: doc lap| viet lai)?|rewritten(?: question)?|question)\s*:\s*/i,
    "",
  );
  text = text.replace(/\s+/g, " ").trim();
  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")))
  ) {
    text = text.slice(1, -1).trim();
  }
  if (!text || text.length > 400) return null;
  if (
    /^\s*(?:SELECT|WITH|INSERT|UPDATE|DELETE|DROP|CREATE|PRAGMA)\s+/i.test(text)
  ) {
    return null;
  }
  if (/\bSELECT\b[\s\S]+\bFROM\b/i.test(text)) return null;
  return text;
}
