"use client";

import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Scale,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EvidenceTable } from "@/components/sheetproof/evidence-table";
import {
  ResponseStatusBadge,
  SeverityBadge,
} from "@/components/sheetproof/status-badge";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  formatCellValue,
  formatConfidence,
  formatDurationMs,
  formatNumber,
} from "@/lib/format";
import type {
  ProofResponse,
  SqlExecutionProof,
  WorkspaceDetail,
} from "@/lib/types";

function formatCompactVoteAnswer(answer: unknown): string {
  if (answer === null || answer === undefined) return "—";
  if (typeof answer === "number") return formatNumber(answer);
  if (typeof answer === "boolean") return answer ? "Có" : "Không";
  if (Array.isArray(answer)) {
    if (answer.length === 0) return "—";
    if (
      Array.isArray(answer[0]) ||
      (answer[0] && typeof answer[0] === "object")
    ) {
      return `Bảng (${formatNumber(answer.length)} dòng)`;
    }
    return answer.map((item) => formatCellValue(item)).join(", ");
  }
  return String(answer);
}

/** Adaptive hero display: never blows up long strings or Top-N arrays into giant text-3xl. */
function AnswerHero({ response }: { response: ProofResponse }) {
  const answer = response.answer;
  if (answer === null || answer === undefined) {
    return <p className="font-mono text-2xl font-semibold text-ink-muted">—</p>;
  }

  if (Array.isArray(answer)) {
    if (answer.length === 0) {
      return (
        <p className="font-mono text-2xl font-semibold text-ink-muted">—</p>
      );
    }

    const first = answer[0];
    const isRowArray = Array.isArray(first);
    const isRowObject =
      first !== null && typeof first === "object" && !isRowArray;

    if (isRowArray && first.length > 3) {
      const total =
        response.winning_proof?.total_rows_returned ?? answer.length;
      return (
        <p className="text-base font-semibold text-ink tabular-nums">
          Bảng kết quả ({formatNumber(total)} dòng ×{" "}
          {formatNumber(first.length)} cột)
        </p>
      );
    }

    if (isRowObject) {
      const keys = Object.keys(first as Record<string, unknown>);
      if (keys.length > 3) {
        const total =
          response.winning_proof?.total_rows_returned ?? answer.length;
        return (
          <p className="text-base font-semibold text-ink tabular-nums">
            Bảng kết quả ({formatNumber(total)} dòng ×{" "}
            {formatNumber(keys.length)} cột)
          </p>
        );
      }
      const items = answer.map((row) =>
        keys
          .map((k) => formatCellValue((row as Record<string, unknown>)[k]))
          .join(" — "),
      );
      const visible = items.slice(0, 10);
      return (
        <div className="space-y-1">
          <ol className="space-y-1 text-sm leading-snug text-ink">
            {visible.map((item, idx) => (
              <li
                key={`${idx + 1}-${item.slice(0, 24)}`}
                className="flex items-baseline gap-2"
              >
                <span className="w-5 shrink-0 text-right font-mono text-xs text-ink-muted tabular-nums">
                  {idx + 1}.
                </span>
                <span className="min-w-0 break-words font-medium">{item}</span>
              </li>
            ))}
          </ol>
          {items.length > visible.length && (
            <p className="pl-7 text-xs text-ink-muted">
              … và {formatNumber(items.length - visible.length)} mục khác trong
              bảng bằng chứng bên dưới.
            </p>
          )}
        </div>
      );
    }

    const items = answer.map((row) =>
      Array.isArray(row)
        ? row.map((v) => formatCellValue(v)).join(" — ")
        : formatCellValue(row),
    );
    const visible = items.slice(0, 10);
    return (
      <div className="space-y-1">
        <ol className="space-y-1 text-sm leading-snug text-ink">
          {visible.map((item, idx) => (
            <li
              key={`${idx + 1}-${item.slice(0, 24)}`}
              className="flex items-baseline gap-2"
            >
              <span className="w-5 shrink-0 text-right font-mono text-xs text-ink-muted tabular-nums">
                {idx + 1}.
              </span>
              <span className="min-w-0 break-words font-medium">{item}</span>
            </li>
          ))}
        </ol>
        {items.length > visible.length && (
          <p className="pl-7 text-xs text-ink-muted">
            … và {formatNumber(items.length - visible.length)} mục khác trong
            bảng bằng chứng bên dưới.
          </p>
        )}
      </div>
    );
  }

  if (typeof answer === "number") {
    return (
      <p className="font-mono text-3xl font-semibold tracking-tight text-ink tabular-nums break-words">
        {formatNumber(answer)}
      </p>
    );
  }

  if (typeof answer === "boolean") {
    return (
      <p className="text-2xl font-semibold text-ink">
        {answer ? "Có" : "Không"}
      </p>
    );
  }

  const text = String(answer);
  if (text.length <= 32) {
    return (
      <p className="font-mono text-3xl font-semibold tracking-tight text-ink tabular-nums break-words">
        {text}
      </p>
    );
  }
  return (
    <p className="text-base font-medium leading-relaxed text-ink break-words">
      {text}
    </p>
  );
}

/** Inline line-numbered SQL with clean wrapping (avoids thick horizontal scrollbars). */
function InlineSqlLines({ sql }: { sql: string }) {
  const lines = sql.split("\n");
  return (
    <div className="bg-surface py-3 font-mono text-[12.5px] leading-[1.65] text-ink">
      <table className="w-full table-fixed border-collapse">
        <tbody>
          {lines.map((line, i) => (
            <tr key={`${i + 1}-${line.slice(0, 16)}`}>
              <td className="w-10 select-none pr-3 pl-3 text-right align-top font-mono text-[11px] text-ink-muted/55 tabular-nums">
                {i + 1}
              </td>
              <td className="pr-4 whitespace-pre-wrap break-words font-mono text-ink">
                {line || " "}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Hex-inspired single white frame combining SQL statement + Evidence Table. */
function UnifiedProofCell({
  response,
  onOpenInPlayground,
}: {
  response: ProofResponse;
  onOpenInPlayground: (sql: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const proof = response.winning_proof;

  async function handleCopy() {
    if (!proof?.sql) return;
    try {
      await navigator.clipboard.writeText(proof.sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  if (!proof) return null;

  return (
    <div className="overflow-hidden rounded-lg border border-hairline bg-surface">
      {/* Slim cell header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle-border px-3.5 py-2">
        <span className="text-xs font-medium text-ink">Bằng chứng SQL</span>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-muted">
          <span className="font-mono tabular-nums whitespace-nowrap">
            {formatDurationMs(response.elapsed_ms)} · {response.llm_calls_used}{" "}
            calls · SQL {formatDurationMs(proof.elapsed_ms)}
          </span>
          {proof.sql && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {copied ? (
                  <>
                    <Check
                      className="size-3 text-verified"
                      aria-hidden="true"
                    />
                    Đã chép
                  </>
                ) : (
                  <>
                    <Copy className="size-3" aria-hidden="true" />
                    Sao chép
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onOpenInPlayground(proof.sql)}
                className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-verified hover:bg-verified-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Terminal className="size-3" aria-hidden="true" />
                Mở Playground
              </button>
            </div>
          )}
        </div>
      </div>

      {/* SQL directly on white surface — wrapped cleanly */}
      {proof.sql && <InlineSqlLines sql={proof.sql} />}

      {/* Divider + flush Hex-style EvidenceTable inside the exact same frame */}
      <div className="border-t border-hairline">
        <EvidenceTable
          columns={proof.columns}
          rows={proof.rows}
          totalRowsReturned={proof.total_rows_returned}
          ariaLabel="Bảng kết quả bằng chứng của câu trả lời"
          missingFilterValues={proof.missing_filter_values}
          flush
        />
      </div>
    </div>
  );
}

function AlternativeProofCard({
  proof,
  index,
  onOpenInPlayground,
}: {
  proof: SqlExecutionProof;
  index: number;
  onOpenInPlayground: (sql: string) => void;
}) {
  const firstPreview =
    proof.rows.length > 0
      ? proof.rows[0].map((v) => formatCellValue(v)).join(" | ")
      : null;

  return (
    <article className="overflow-hidden rounded-lg border border-hairline bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle-border px-3.5 py-2 text-xs">
        <span className="font-medium text-ink">
          Luồng #{proof.sample_index ?? index}
        </span>
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            {formatDurationMs(proof.elapsed_ms)}
          </span>
          {proof.sql && (
            <button
              type="button"
              onClick={() => onOpenInPlayground(proof.sql)}
              className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-verified hover:underline"
            >
              <Terminal className="size-3" aria-hidden="true" />
              Mở Playground
            </button>
          )}
        </div>
      </div>

      {proof.sql && (
        <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words px-3.5 py-2.5 font-mono text-[11px] leading-relaxed text-ink">
          {proof.sql}
        </pre>
      )}

      <div className="border-t border-subtle-border bg-[#fafaf8] px-3.5 py-2 text-xs">
        {proof.error ? (
          <span className="font-mono text-[11px] text-danger">
            {proof.error}
          </span>
        ) : firstPreview ? (
          <span className="font-mono font-medium text-ink tabular-nums">
            {firstPreview}
            {proof.total_rows_returned > 1 && (
              <span className="ml-1.5 text-[11px] font-normal text-ink-muted">
                (+{formatNumber(proof.total_rows_returned - 1)} rows)
              </span>
            )}
          </span>
        ) : (
          <span className="text-[11px] text-ink-muted">0 dòng kết quả</span>
        )}
      </div>
    </article>
  );
}

export function ProofInspector({
  workspace,
  selectedResponse,
  turnNumber,
  activeTab,
  onTabChange,
  onOpenInPlayground,
}: {
  workspace: WorkspaceDetail;
  selectedResponse: ProofResponse | null;
  turnNumber: number | null;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onOpenInPlayground: (sql: string) => void;
}) {
  const hasStatusFpTrap = workspace.traps.some(
    (t) => t.code === "STATUS_FINGERPRINTS",
  );

  const totalVotes = selectedResponse
    ? selectedResponse.vote_groups.reduce((sum, g) => sum + g.count, 0)
    : 0;
  const topVoteCount =
    selectedResponse && selectedResponse.vote_groups.length > 0
      ? selectedResponse.vote_groups[0].count
      : 0;

  const queryWarnings = selectedResponse
    ? selectedResponse.trap_warnings.filter(
        (w) => w.scope === "query" || w.scope === "answer",
      )
    : [];
  const workspaceWarnings = selectedResponse
    ? selectedResponse.trap_warnings.filter(
        (w) => w.scope === "workspace" || w.scope === "view",
      )
    : [];

  return (
    <Tabs
      value={activeTab}
      onValueChange={onTabChange}
      className="flex h-full min-h-0 flex-col gap-0"
    >
      {/* Fixed clean pane header + 2 underline tabs (close/open lives on topbar PanelRight) */}
      <div className="shrink-0 border-b border-hairline bg-surface px-5 pt-2.5">
        <div className="mb-1.5 flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold text-ink">
            Bằng chứng kiểm toán
          </span>
          {turnNumber !== null && (
            <span className="font-mono text-[11px] text-ink-muted tabular-nums">
              Câu #{turnNumber}
            </span>
          )}
        </div>

        <TabsList
          variant="line"
          className="h-auto w-full max-w-full justify-start gap-5 rounded-none bg-transparent p-0"
        >
          <TabsTrigger
            value="proof"
            className="flex-none cursor-pointer rounded-none px-0 pt-0.5 pb-2.5 text-sm font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:bottom-0"
          >
            Bằng chứng SQL
          </TabsTrigger>
          <TabsTrigger
            value="consensus"
            className="flex-none cursor-pointer rounded-none px-0 pt-0.5 pb-2.5 text-sm font-medium text-ink-muted whitespace-nowrap data-active:text-ink after:bottom-0"
          >
            Đồng thuận &amp; Quy tắc
          </TabsTrigger>
        </TabsList>
      </div>

      {/* Independent scrollable tab body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {/* Tab 1: Unified Hex Proof Cell */}
        <TabsContent value="proof" className="mt-0 space-y-4">
          {!selectedResponse ? (
            <div className="space-y-2 rounded-lg border border-dashed border-hairline bg-surface/70 px-5 py-14 text-center">
              <p className="text-sm font-medium text-ink">
                Chưa có câu trả lời nào được chọn
              </p>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-ink-muted">
                Đặt câu hỏi tiếng Việt ở khung bên trái để xem kết quả kèm câu
                SQL và bảng bằng chứng trong một khung thống nhất. Hoặc chuyển
                sang mục{" "}
                <Link
                  href={`/workspaces/${encodeURIComponent(workspace.workspace_id)}/sql`}
                  className="font-medium text-verified underline underline-offset-2"
                >
                  SQL
                </Link>{" "}
                trên thanh trên cùng để tự truy vấn ngay.
              </p>
            </div>
          ) : (
            <>
              {/* Adaptive answer hero */}
              <div className="space-y-2 px-0.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <ResponseStatusBadge status={selectedResponse.status} />
                  {totalVotes > 0 && (
                    <span className="font-mono text-ink-muted tabular-nums">
                      {topVoteCount}/{totalVotes} phiếu (
                      {formatConfidence(selectedResponse.confidence)})
                    </span>
                  )}
                  <span className="text-ink-muted/45">·</span>
                  <span className="text-ink-muted">
                    {selectedResponse.mode === "thorough"
                      ? "Sâu (8+4)"
                      : "Nhanh (2+2)"}
                  </span>
                  {selectedResponse.as_of_date && (
                    <>
                      <span className="text-ink-muted/45">·</span>
                      <span className="font-mono text-ink-muted tabular-nums">
                        chốt {selectedResponse.as_of_date}
                      </span>
                    </>
                  )}
                </div>

                <AnswerHero response={selectedResponse} />

                {selectedResponse.applied_rules.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-info">
                    {selectedResponse.applied_rules.map((rule) => (
                      <span
                        key={rule}
                        className="inline-flex items-center gap-1 rounded bg-info-bg px-2 py-0.5"
                      >
                        <FileText
                          className="size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        {rule}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {selectedResponse.status === "abstain" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg/75 px-4 py-3 text-xs">
                  <div className="flex items-start gap-2 text-ink">
                    <Scale
                      className="mt-0.5 size-4 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <span>
                      <strong className="text-warning">
                        Chưa đủ đồng thuận:
                      </strong>{" "}
                      Các luồng SQL trả kết quả khác nhau nên hệ thống không tự
                      chọn số.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onTabChange("consensus")}
                    className="inline-flex cursor-pointer items-center gap-1 font-medium text-warning hover:underline whitespace-nowrap"
                  >
                    So sánh luồng
                    <ArrowRight className="size-3" aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* Single-frame Hex SQL + Evidence Table */}
              <UnifiedProofCell
                response={selectedResponse}
                onOpenInPlayground={onOpenInPlayground}
              />

              {queryWarnings.length > 0 && (
                <div className="space-y-2">
                  {queryWarnings.map((w, idx) => (
                    <div
                      key={`${w.code}-${idx}`}
                      className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-bg/65 px-3.5 py-2.5 text-xs"
                    >
                      <AlertTriangle
                        className="mt-0.5 size-3.5 shrink-0 text-warning"
                        aria-hidden="true"
                      />
                      <div className="space-y-0.5">
                        <p className="font-medium text-ink">{w.title}</p>
                        <p className="text-ink-muted">{w.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </TabsContent>

        {/* Tab 2: Consensus, Alternative Proofs, Rules & Thinking */}
        <TabsContent value="consensus" className="mt-0 space-y-4">
          {!selectedResponse ? (
            <p className="rounded-lg border border-dashed border-hairline bg-surface/70 px-4 py-10 text-center text-xs text-ink-muted">
              Chọn hoặc gửi một câu hỏi để xem phân bổ phiếu đồng thuận và quy
              tắc đã áp dụng.
            </p>
          ) : (
            <>
              {selectedResponse.status === "abstain" && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-border bg-warning-bg/75 px-4 py-3 text-xs">
                  <div className="flex items-start gap-2 text-ink">
                    <Scale
                      className="mt-0.5 size-4 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                    <span>
                      <strong className="text-warning">
                        Chưa đủ đồng thuận
                      </strong>{" "}
                      — tìm thấy{" "}
                      {formatNumber(selectedResponse.vote_groups.length)} nhóm
                      kết quả đối lập.
                    </span>
                  </div>
                  {hasStatusFpTrap && (
                    <Link
                      href={`/workspaces/${encodeURIComponent(workspace.workspace_id)}`}
                      className="inline-flex items-center gap-1 font-medium text-warning hover:underline whitespace-nowrap"
                    >
                      Đối chiếu STATUS_FINGERPRINTS
                      <ArrowRight className="size-3" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              )}

              {/* Vote groups */}
              <section className="space-y-2">
                <h3 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                  Phân bổ phiếu
                </h3>
                {selectedResponse.vote_groups.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    Không có phiếu hợp lệ nào được ghi nhận.
                  </p>
                ) : (
                  <div className="divide-y divide-subtle-border overflow-hidden rounded-lg border border-hairline bg-surface">
                    {selectedResponse.vote_groups.map((grp) => (
                      <div
                        key={grp.key}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span className="truncate font-mono text-xs font-semibold text-ink tabular-nums">
                            {formatCompactVoteAnswer(grp.answer)}
                          </span>
                          <span className="text-ink-muted">
                            {grp.type} · mẫu{" "}
                            {grp.sample_indices.map((i) => `#${i}`).join(", ")}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono font-medium text-ink tabular-nums">
                          {formatNumber(grp.count)} phiếu
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Alternative proofs */}
              {selectedResponse.alternative_proofs.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                    Các luồng SQL đối lập / tham khảo (
                    {formatNumber(selectedResponse.alternative_proofs.length)})
                  </h3>
                  <div
                    className={`grid gap-3 ${
                      selectedResponse.alternative_proofs.length >= 2
                        ? "md:grid-cols-2"
                        : ""
                    }`}
                  >
                    {selectedResponse.alternative_proofs.map((alt, idx) => (
                      <AlternativeProofCard
                        key={`${alt.sample_index ?? idx}-${alt.sql.slice(0, 24)}`}
                        proof={alt}
                        index={idx}
                        onOpenInPlayground={onOpenInPlayground}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Applied rules */}
              <section className="space-y-1.5">
                <h3 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                  Quy tắc nghiệp vụ đã áp dụng
                </h3>
                {selectedResponse.applied_rules.length > 0 ? (
                  <ul className="space-y-1.5">
                    {selectedResponse.applied_rules.map((rule) => (
                      <li
                        key={rule}
                        className="flex items-start gap-2 rounded-md border border-info-border bg-info-bg/50 px-3 py-2 text-xs text-ink"
                      >
                        <FileText
                          className="mt-0.5 size-3.5 shrink-0 text-info"
                          aria-hidden="true"
                        />
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-ink-muted">
                    {workspace.rulebook
                      ? "Không có dòng quy tắc cụ thể nào khớp trực tiếp câu hỏi này."
                      : "Chưa nạp rulebook cho sổ này."}
                  </p>
                )}
              </section>

              {/* Trap warnings */}
              {(queryWarnings.length > 0 || workspaceWarnings.length > 0) && (
                <section className="space-y-2">
                  <h3 className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                    Cảnh báo đi kèm (
                    {formatNumber(
                      queryWarnings.length + workspaceWarnings.length,
                    )}
                    )
                  </h3>
                  {queryWarnings.map((w, idx) => (
                    <div
                      key={`q-${w.code}-${idx}`}
                      className="space-y-1 rounded-lg border border-warning-border bg-warning-bg/50 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={w.severity} />
                        <span className="font-mono text-[11px] text-ink-muted">
                          {w.code}
                        </span>
                      </div>
                      <p className="font-medium text-ink">{w.title}</p>
                      <p className="text-ink-muted">{w.detail}</p>
                    </div>
                  ))}
                  {workspaceWarnings.length > 0 && (
                    <Collapsible>
                      <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1.5 text-xs text-ink-muted hover:text-ink">
                        <ChevronDown
                          className="size-3.5 transition-transform group-data-[panel-open]:rotate-180"
                          aria-hidden="true"
                        />
                        Xem {formatNumber(workspaceWarnings.length)} cảnh báo
                        cấp sổ dữ liệu
                      </CollapsibleTrigger>
                      <CollapsibleContent className="mt-2 divide-y divide-subtle-border overflow-hidden rounded-lg border border-hairline bg-surface">
                        {workspaceWarnings.map((w, idx) => (
                          <div
                            key={`ws-${w.code}-${idx}`}
                            className="flex flex-wrap items-center gap-2 px-3.5 py-2 text-xs"
                          >
                            <SeverityBadge severity={w.severity} />
                            <span className="font-mono text-[11px] text-ink-muted">
                              {w.code}
                            </span>
                            <span className="text-ink">{w.title}</span>
                          </div>
                        ))}
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </section>
              )}

              {/* Collapsed thinking */}
              {selectedResponse.thinking && (
                <Collapsible defaultOpen={false}>
                  <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink">
                    <Brain
                      className="size-3.5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>Lập luận mô hình (ẩn mặc định)</span>
                    <ChevronDown
                      className="size-3.5 transition-transform group-data-[panel-open]:rotate-180"
                      aria-hidden="true"
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-2">
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-hairline bg-surface p-3.5 font-mono text-xs leading-relaxed text-ink">
                      {selectedResponse.thinking}
                    </pre>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </>
          )}
        </TabsContent>
      </div>
    </Tabs>
  );
}
