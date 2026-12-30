import type {
  AskStreamEvent,
  InferenceMode,
  ProofResponse,
  SqlExecutionProof,
  TrapWarning,
  VoteGroup,
  WorkspaceMeta,
} from "../../lib/types.ts";
import {
  type BrowserHistoryTurn,
  buildBrowserRewriteMessages,
  cleanRewrittenQuestion,
  looksBrowserFollowup,
  sameQuestionText,
} from "./browser-context.ts";
import {
  extractBrowserSqlLineage,
  validateBrowserReadonlySql,
} from "./sql-guard.ts";

export interface BrowserBudget {
  wave1Samples: number;
  wave2Samples: number;
  maxRepairs: number;
  callTimeoutMs: number;
  totalTimeoutMs: number;
}

export function getBrowserBudget(mode: InferenceMode): BrowserBudget {
  if (mode === "thorough") {
    return {
      wave1Samples: 4,
      wave2Samples: 2,
      maxRepairs: 1,
      callTimeoutMs: 45_000,
      totalTimeoutMs: 150_000,
    };
  }
  return {
    wave1Samples: 2,
    wave2Samples: 2,
    maxRepairs: 1,
    callTimeoutMs: 30_000,
    totalTimeoutMs: 90_000,
  };
}

export function extractSqlAndType(text: string): {
  answerType: string | null;
  sql: string | null;
} {
  const raw = String(text ?? "");
  const typeMatch = raw.match(/TYPE\s*:\s*([a-zA-Z_]+)/i);
  const answerType = typeMatch ? typeMatch[1].toLowerCase() : null;
  const fenceMatch = raw.match(/```(?:sql)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]?.trim()) {
    return { answerType, sql: fenceMatch[1].trim() };
  }
  const selectMatch = raw.match(/\b((?:WITH|SELECT)\b[\s\S]*)/i);
  return {
    answerType,
    sql: selectMatch?.[1]?.trim().replace(/;+\s*$/, "") || null,
  };
}

export function normalizeAnswerValue(
  proof: SqlExecutionProof,
  declaredType: string | null,
): { type: string; value: unknown; key: string } {
  const { columns, rows } = proof;
  if (rows.length === 0) {
    if (declaredType === "table") {
      return {
        type: "table",
        value: { columns, rows: [] },
        key: `table:${columns.join(",")}:0`,
      };
    }
    return { type: declaredType || "list", value: [], key: "empty" };
  }

  if (rows.length === 1 && columns.length === 1) {
    const val = rows[0][0];
    if (val === null || val === undefined) {
      return { type: "null", value: null, key: "null" };
    }
    if (typeof val === "number") {
      const t = declaredType === "percent" ? "percent" : "number";
      const rounded = Math.round(val * 100) / 100;
      return { type: t, value: rounded, key: `${t}:${rounded}` };
    }
    if (typeof val === "boolean") {
      return { type: "boolean", value: val, key: `bool:${val}` };
    }
    const str = String(val).trim();
    const t = declaredType || "string";
    return { type: t, value: str, key: `${t}:${str.toLowerCase()}` };
  }

  if (columns.length === 1) {
    const list = rows.map((r) => r[0]);
    return {
      type: "list",
      value: list,
      key: `list:${JSON.stringify(list)}`,
    };
  }

  return {
    type: "table",
    value: { columns, rows },
    key: `table:${JSON.stringify(rows.slice(0, 20))}:${rows.length}`,
  };
}

function foldForHint(text: string): string {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("đ", "d")
    .replaceAll("Đ", "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lightweight 0-LLM hint generator matching question terms against schema sample
 * values, STATUS_FINGERPRINTS labels, and isolated __excluded tables.
 */
export function buildBrowserQuestionHints(
  question: string,
  meta: WorkspaceMeta,
  traps: TrapWarning[],
): string[] {
  const foldedQ = foldForHint(question);
  if (!foldedQ) return [];

  const hints: string[] = [];
  const matchedLabels = new Set<string>();
  const addMatch = (table: string, col: string, value: string) => {
    const key = `${table}|${col}|${value.toLowerCase()}`;
    if (matchedLabels.has(key) || matchedLabels.size >= 8) return;
    matchedLabels.add(key);
    hints.push(`Exact value in "${table}"."${col}": '${value}'`);
  };

  let sawVietnameseDiacritics = false;
  for (const trap of traps) {
    if (trap.code !== "STATUS_FINGERPRINTS" || !trap.table || !trap.column) {
      continue;
    }
    for (const row of trap.sample_rows ?? []) {
      const val = String(row.status ?? row.value ?? row.label ?? "").trim();
      if (val.length < 2) continue;
      const foldedVal = foldForHint(val);
      if (foldedVal.length >= 2 && foldedQ.includes(foldedVal)) {
        addMatch(trap.table, trap.column, val);
        if (foldedVal !== val.toLowerCase()) sawVietnameseDiacritics = true;
      }
    }
  }

  for (const tbl of meta.tables ?? []) {
    for (const [col, , , samples] of tbl.columns ?? []) {
      if (col.startsWith("_") || !Array.isArray(samples)) continue;
      for (const raw of samples) {
        const val = String(raw ?? "").trim();
        if (val.length < 2) continue;
        const foldedVal = foldForHint(val);
        if (foldedVal.length >= 2 && foldedQ.includes(foldedVal)) {
          addMatch(tbl.name, col, val);
          if (foldedVal !== val.toLowerCase()) sawVietnameseDiacritics = true;
        }
      }
    }
  }

  if (sawVietnameseDiacritics) {
    hints.push(
      "For accent-insensitive Vietnamese matching in DuckDB, use replace(strip_accents(lower(col)), 'đ', 'd').",
    );
  }

  const excludedCount = Object.keys(meta.excluded_tables ?? {}).length;
  if (excludedCount > 0) {
    hints.push(
      "Summary/footer/repeated-header rows are already isolated into <table>__excluded; query the main tables directly.",
    );
  }

  return hints;
}

export function buildBrowserSystemPrompt(
  meta: WorkspaceMeta,
  traps: TrapWarning[],
  rulebook: string,
  asOfDate: string | null,
  question = "",
): string {
  const schemaLines: string[] = [];
  for (const tbl of meta.tables ?? []) {
    const cols = (tbl.columns ?? [])
      .filter(([name]) => !name.startsWith("_"))
      .map(([name, dtype, , samples]) => {
        const samp = samples?.length
          ? ` e.g. ${samples
              .slice(0, 3)
              .map((s) => `'${s}'`)
              .join(", ")}`
          : "";
        return `  - "${name}" (${dtype})${samp}`;
      });
    schemaLines.push(
      `Table "${tbl.name}" (${tbl.rows} rows):\n${cols.join("\n")}`,
    );
  }

  const trapLines = traps.slice(0, 8).map((t) => {
    const colInfo = t.column ? `.${t.column}` : "";
    return `- [${t.severity}] ${t.code} (${t.table ?? "workspace"}${colInfo}): ${t.detail}`;
  });

  const parts = [
    "You are SheetProof, a careful DuckDB SQL analyst for retail spreadsheets (English and Vietnamese).",
    "Return EXACTLY one line `TYPE: <number|percent|string|date|boolean|list|table>` followed by ONE fenced ```sql code block containing a single read-only DuckDB SELECT/WITH query.",
    'Always double-quote Vietnamese/spaced table and column names (e.g. "Trạng thái", "Thành tiền"). Never write DDL/DML or file scans.',
    `Schema:\n${schemaLines.join("\n\n")}`,
  ];
  if (asOfDate) {
    parts.push(`As-of date context: ${asOfDate}`);
  }
  if (trapLines.length > 0) {
    parts.push(
      `Detected data traps (MUST account for):\n${trapLines.join("\n")}`,
    );
  }
  const questionHints = buildBrowserQuestionHints(question, meta, traps);
  if (questionHints.length > 0) {
    parts.push(`Matched value hints:\n- ${questionHints.join("\n- ")}`);
  }
  if (meta.readme?.trim()) {
    parts.push(
      `Workspace notes (README):\n${meta.readme.trim().slice(0, 4000)}`,
    );
  }
  if (rulebook.trim()) {
    parts.push(`Business rulebook:\n${rulebook.trim().slice(0, 2500)}`);
  }
  return parts.join("\n\n");
}

interface SampleOutcome {
  wave: number;
  sampleIndex: number;
  repaired: boolean;
  ok: boolean;
  elapsedMs: number;
  error: string | null;
  answerType: string | null;
  answerValue: unknown;
  answerKey: string | null;
  proof: SqlExecutionProof | null;
}

export function tallyVotes(samples: SampleOutcome[]): {
  voteGroups: VoteGroup[];
  leading: VoteGroup | null;
  confidence: number;
  validSamples: number;
} {
  const byKey = new Map<
    string,
    { key: string; type: string; answer: unknown; indices: number[] }
  >();
  let validSamples = 0;

  for (const s of samples) {
    if (!s.ok || !s.answerKey) continue;
    validSamples += 1;
    const existing = byKey.get(s.answerKey);
    if (existing) {
      existing.indices.push(s.sampleIndex);
    } else {
      byKey.set(s.answerKey, {
        key: s.answerKey,
        type: s.answerType || "string",
        answer: s.answerValue,
        indices: [s.sampleIndex],
      });
    }
  }

  const groups: VoteGroup[] = Array.from(byKey.values())
    .map((g) => ({
      key: g.key,
      type: g.type,
      answer: g.answer,
      count: g.indices.length,
      sample_indices: g.indices,
    }))
    .sort((a, b) => b.count - a.count);

  const total = Math.max(1, samples.length);
  const leading = groups[0] ?? null;
  return {
    voteGroups: groups,
    leading,
    confidence: leading
      ? Math.round((leading.count / total) * 10000) / 10000
      : 0,
    validSamples,
  };
}

export function isGeminiOpenAiBaseUrl(baseUrl: string): boolean {
  try {
    return (
      new URL(baseUrl).hostname.toLowerCase() ===
      "generativelanguage.googleapis.com"
    );
  } catch {
    return false;
  }
}

export function buildOpenAiChatPayload(
  model: string,
  baseUrl: string,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  seed?: number,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model,
    messages,
    temperature: 0.25,
  };
  if (!isGeminiOpenAiBaseUrl(baseUrl) && typeof seed === "number") {
    payload.seed = seed;
  }
  return payload;
}

export async function runBrowserAskStream({
  question,
  questionId,
  mode,
  asOfDate,
  meta,
  traps,
  rulebook,
  llmConfig,
  execSql,
  history,
  fetchImpl = fetch,
  signal,
  onEvent,
}: {
  question: string;
  questionId: string;
  mode: InferenceMode;
  asOfDate: string | null;
  meta: WorkspaceMeta;
  traps: TrapWarning[];
  rulebook: string;
  llmConfig: { baseUrl: string; model: string; apiKey: string };
  execSql: (sql: string) => Promise<{
    blocked: boolean;
    proof: SqlExecutionProof;
  }>;
  history?: BrowserHistoryTurn[];
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onEvent?: (event: AskStreamEvent) => void;
}): Promise<ProofResponse | null> {
  const tStart = performance.now();
  const budget = getBrowserBudget(mode);
  const deadline = tStart + budget.totalTimeoutMs;
  const baseUrl = llmConfig.baseUrl.trim().replace(/\/+$/, "");

  if (!baseUrl || !llmConfig.model.trim() || !llmConfig.apiKey.trim()) {
    onEvent?.({
      event: "error",
      data: {
        code: "byok_not_configured",
        detail:
          "Add your API key in Settings → BYOK LLM to ask questions in Browser Wasm mode. Data Traps and SQL Playground work without a key.",
        status_code: 400,
      },
    });
    return null;
  }

  let systemPrompt = "";
  let llmCallsUsed = 0;
  const allOutcomes: SampleOutcome[] = [];
  const sampleProofs: SqlExecutionProof[] = [];

  async function callLlm(
    messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
    seed: number,
  ): Promise<string> {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const remaining = deadline - performance.now();
    if (remaining <= 500) {
      throw new Error("Total verification timeout reached (Guard 1).");
    }
    llmCallsUsed += 1;
    const callAc = new AbortController();
    const timeoutId = globalThis.setTimeout(
      () => callAc.abort(),
      Math.min(budget.callTimeoutMs, remaining),
    );
    const onParentAbort = () => callAc.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });

    try {
      const resp = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${llmConfig.apiKey.trim()}`,
        },
        body: JSON.stringify(
          buildOpenAiChatPayload(
            llmConfig.model.trim(),
            baseUrl,
            messages,
            seed,
          ),
        ),
        signal: callAc.signal,
      });
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => "");
        throw new Error(
          `LLM HTTP ${resp.status}: ${bodyText.slice(0, 180) || resp.statusText}`,
        );
      }
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content ?? "";
      if (!content.trim()) {
        throw new Error("LLM returned an empty response.");
      }
      return content;
    } finally {
      globalThis.clearTimeout(timeoutId);
      signal?.removeEventListener("abort", onParentAbort);
    }
  }

  async function runOneSample(
    wave: number,
    sampleIndex: number,
  ): Promise<SampleOutcome> {
    const sStart = performance.now();
    const baseMessages: Array<{
      role: "system" | "user" | "assistant";
      content: string;
    }> = [
      { role: "system", content: systemPrompt },
      { role: "user", content: effectiveQuestion },
    ];
    let repaired = false;

    try {
      const raw = await callLlm(baseMessages, 100 + sampleIndex);
      let { answerType, sql } = extractSqlAndType(raw);
      if (!sql) {
        throw new Error("No SQL code block found in model output.");
      }

      let guardErr = validateBrowserReadonlySql(sql, { allowFromFirst: false });
      let execRes = guardErr
        ? {
            blocked: true,
            proof: {
              sql,
              columns: [],
              rows: [],
              total_rows_returned: 0,
              elapsed_ms: 0,
              error: guardErr,
              missing_filter_values: [],
              sample_index: sampleIndex,
              lineage: extractBrowserSqlLineage(sql),
            },
          }
        : await execSql(sql);

      if (execRes.proof.error && budget.maxRepairs > 0 && !signal?.aborted) {
        repaired = true;
        const fixRaw = await callLlm(
          [
            ...baseMessages,
            { role: "assistant", content: raw },
            {
              role: "user",
              content: `The query failed with: ${execRes.proof.error}\nFix it and return TYPE: ... and one read-only DuckDB SQL block.`,
            },
          ],
          200 + sampleIndex,
        );
        const fixed = extractSqlAndType(fixRaw);
        if (fixed.sql) {
          answerType = fixed.answerType ?? answerType;
          sql = fixed.sql;
          guardErr = validateBrowserReadonlySql(sql, { allowFromFirst: false });
          if (!guardErr) {
            execRes = await execSql(sql);
          } else {
            execRes.proof.error = guardErr;
          }
        }
      }

      const proofWithIdx: SqlExecutionProof = {
        ...execRes.proof,
        sample_index: sampleIndex,
        lineage: execRes.proof.lineage ?? extractBrowserSqlLineage(sql),
      };
      sampleProofs.push(proofWithIdx);

      if (proofWithIdx.error) {
        const failOut: SampleOutcome = {
          wave,
          sampleIndex,
          repaired,
          ok: false,
          elapsedMs: Math.round((performance.now() - sStart) * 100) / 100,
          error: proofWithIdx.error,
          answerType,
          answerValue: null,
          answerKey: null,
          proof: proofWithIdx,
        };
        onEvent?.({
          event: "sample_done",
          data: {
            wave,
            sample_index: sampleIndex,
            repaired,
            ok: false,
            elapsed_ms: failOut.elapsedMs,
            error: failOut.error,
            answer_type: answerType,
            answer_preview: null,
            sql_preview: sql.slice(0, 140),
          },
        });
        return failOut;
      }

      const normalized = normalizeAnswerValue(proofWithIdx, answerType);
      const okOut: SampleOutcome = {
        wave,
        sampleIndex,
        repaired,
        ok: true,
        elapsedMs: Math.round((performance.now() - sStart) * 100) / 100,
        error: null,
        answerType: normalized.type,
        answerValue: normalized.value,
        answerKey: normalized.key,
        proof: proofWithIdx,
      };
      onEvent?.({
        event: "sample_done",
        data: {
          wave,
          sample_index: sampleIndex,
          repaired,
          ok: true,
          elapsed_ms: okOut.elapsedMs,
          error: null,
          answer_type: okOut.answerType,
          answer_preview: okOut.answerValue,
          sql_preview: sql.slice(0, 140),
        },
      });
      return okOut;
    } catch (err) {
      if (signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      const errOut: SampleOutcome = {
        wave,
        sampleIndex,
        repaired,
        ok: false,
        elapsedMs: Math.round((performance.now() - sStart) * 100) / 100,
        error: msg,
        answerType: null,
        answerValue: null,
        answerKey: null,
        proof: null,
      };
      onEvent?.({
        event: "sample_done",
        data: {
          wave,
          sample_index: sampleIndex,
          repaired,
          ok: false,
          elapsed_ms: errOut.elapsedMs,
          error: msg,
          answer_type: null,
          answer_preview: null,
          sql_preview: "",
        },
      });
      return errOut;
    }
  }

  // Multi-turn standalone rewrite (0-LLM gate + Guard 1 budget counted)
  let effectiveQuestion = question;
  let resolvedQuestion: string | null = null;
  if (
    history &&
    history.length > 0 &&
    looksBrowserFollowup(question) &&
    performance.now() < deadline - 1000
  ) {
    try {
      const rewrittenRaw = await callLlm(
        buildBrowserRewriteMessages(question, history),
        10,
      );
      const cleaned = cleanRewrittenQuestion(rewrittenRaw);
      if (cleaned && !sameQuestionText(cleaned, question)) {
        effectiveQuestion = cleaned;
        resolvedQuestion = cleaned;
      }
      onEvent?.({
        event: "rewrite",
        data: {
          original_question: question,
          resolved_question: resolvedQuestion,
          rewritten: Boolean(resolvedQuestion),
          llm_calls_used: llmCallsUsed,
        },
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      onEvent?.({
        event: "rewrite",
        data: {
          original_question: question,
          resolved_question: null,
          rewritten: false,
          llm_calls_used: llmCallsUsed,
        },
      });
    }
  }

  systemPrompt = buildBrowserSystemPrompt(
    meta,
    traps,
    rulebook,
    asOfDate,
    effectiveQuestion,
  );

  // Wave 1
  onEvent?.({
    event: "wave_start",
    data: {
      wave: 1,
      target_samples: budget.wave1Samples,
      thinking: false,
      llm_calls_used: llmCallsUsed,
    },
  });
  for (let i = 0; i < budget.wave1Samples; i += 1) {
    allOutcomes.push(await runOneSample(1, i));
  }
  let tally = tallyVotes(allOutcomes);
  const w1EarlyStop =
    tally.validSamples >= budget.wave1Samples && tally.voteGroups.length === 1;
  onEvent?.({
    event: "vote_update",
    data: {
      wave: 1,
      early_stop: w1EarlyStop,
      total_samples: allOutcomes.length,
      valid_samples: tally.validSamples,
      confidence: tally.confidence,
      leading_type: tally.leading?.type ?? null,
      leading_answer: tally.leading?.answer ?? null,
      vote_groups: tally.voteGroups,
    },
  });

  // Wave 2 on split / insufficient samples
  if (!w1EarlyStop && performance.now() < deadline - 1000) {
    onEvent?.({
      event: "wave_start",
      data: {
        wave: 2,
        target_samples: budget.wave2Samples,
        thinking: true,
        llm_calls_used: llmCallsUsed,
      },
    });
    for (let i = 0; i < budget.wave2Samples; i += 1) {
      allOutcomes.push(await runOneSample(2, budget.wave1Samples + i));
    }
    tally = tallyVotes(allOutcomes);
    onEvent?.({
      event: "vote_update",
      data: {
        wave: 2,
        early_stop: false,
        total_samples: allOutcomes.length,
        valid_samples: tally.validSamples,
        confidence: tally.confidence,
        leading_type: tally.leading?.type ?? null,
        leading_answer: tally.leading?.answer ?? null,
        vote_groups: tally.voteGroups,
      },
    });
  }

  let status: ProofResponse["status"] = "answered";
  let abstainReason: ProofResponse["abstain_reason"] = null;
  let answer: unknown = tally.leading?.answer ?? null;
  let winningProof: SqlExecutionProof | null = null;

  if (!tally.leading || tally.validSamples === 0) {
    status = "abstain";
    abstainReason = "insufficient_samples";
    answer = null;
  } else if (tally.leading.key === "empty") {
    status = "abstain";
    abstainReason = "empty_result";
    answer = [];
  } else if (tally.voteGroups.length > 1 && tally.confidence < 0.6) {
    status = "abstain";
    abstainReason = "conflicting";
  } else if (tally.validSamples < 2) {
    status = "abstain";
    abstainReason = "insufficient_samples";
  }

  const winningIdx = tally.leading?.sample_indices[0];
  if (typeof winningIdx === "number") {
    winningProof =
      sampleProofs.find((p) => p.sample_index === winningIdx && !p.error) ??
      null;
  }

  const altProofs = sampleProofs.filter((p) => p !== winningProof && !p.error);
  const response: ProofResponse = {
    question_id: questionId,
    question,
    resolved_question: resolvedQuestion,
    as_of_date: asOfDate,
    answer,
    confidence: tally.confidence,
    status,
    abstain_reason: abstainReason,
    total_samples: allOutcomes.length,
    vote_groups: tally.voteGroups,
    winning_proof: winningProof,
    alternative_proofs: altProofs,
    applied_rules: [],
    trap_warnings: traps,
    thinking: null,
    elapsed_ms: Math.round((performance.now() - tStart) * 100) / 100,
    llm_calls_used: llmCallsUsed,
    mode,
  };

  onEvent?.({ event: "final", data: response });
  return response;
}
