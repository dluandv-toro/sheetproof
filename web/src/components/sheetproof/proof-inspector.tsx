"use client";

import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Check,
  ChevronDown,
  Code2,
  Copy,
  FileText,
  Scale,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EvidenceTable } from "@/components/sheetproof/evidence-table";
import { SqlPlayground } from "@/components/sheetproof/sql-playground";
import {
  ResponseStatusBadge,
  SeverityBadge,
} from "@/components/sheetproof/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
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

function formatHeroAnswer(answer: unknown): string {
  if (answer === null || answer === undefined) return "—";
  if (typeof answer === "number") return formatNumber(answer);
  if (typeof answer === "boolean") return answer ? "Có" : "Không";
  if (Array.isArray(answer)) {
    if (answer.length === 0) return "—";
    if (
      Array.isArray(answer[0]) ||
      (answer[0] && typeof answer[0] === "object")
    ) {
      return `Bảng kết quả (${formatNumber(answer.length)} dòng)`;
    }
    return answer.map((item) => formatCellValue(item)).join(", ");
  }
  return String(answer);
}

function SqlSnippetBlock({
  title,
  sql,
  onOpenInPlayground,
}: {
  title: string;
  sql: string;
  onOpenInPlayground: (sql: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-md border border-hairline bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-recessed/50 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
          <Code2
            className="size-3.5 text-verified"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          {title}
        </span>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void handleCopy()}
            className="cursor-pointer bg-surface whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check
                  className="size-3 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Đã chép
              </>
            ) : (
              <>
                <Copy
                  className="size-3"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Sao chép
              </>
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => onOpenInPlayground(sql)}
            className="cursor-pointer bg-surface whitespace-nowrap"
          >
            <Terminal
              className="size-3"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Mở trong SQL Playground
          </Button>
        </div>
      </div>

      <pre className="overflow-x-auto whitespace-pre-wrap p-3 font-mono text-xs leading-relaxed text-ink">
        {sql}
      </pre>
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
    <article className="flex flex-col justify-between gap-2.5 rounded-md border border-hairline bg-surface p-3">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-ink">
            Luồng #{proof.sample_index ?? index}
          </span>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            {formatDurationMs(proof.elapsed_ms)}
          </span>
        </div>

        {proof.error ? (
          <p className="rounded bg-danger-bg px-2 py-1 font-mono text-[11px] text-danger">
            {proof.error}
          </p>
        ) : firstPreview ? (
          <p className="rounded bg-recessed/60 px-2 py-1 font-mono text-xs font-medium text-ink tabular-nums">
            {firstPreview}
            {proof.total_rows_returned > 1 && (
              <span className="ml-1 text-[11px] font-normal text-ink-muted">
                (+{formatNumber(proof.total_rows_returned - 1)} dòng)
              </span>
            )}
          </p>
        ) : (
          <p className="text-[11px] text-ink-muted">0 dòng kết quả</p>
        )}

        <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded border border-hairline/80 bg-canvas p-2 font-mono text-[11px] leading-relaxed text-ink">
          {proof.sql || "(không có SQL)"}
        </pre>
      </div>

      {proof.sql && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => onOpenInPlayground(proof.sql)}
          className="w-fit cursor-pointer bg-surface whitespace-nowrap"
        >
          <Terminal className="size-3" strokeWidth={1.75} aria-hidden="true" />
          Mở SQL này trong Playground
        </Button>
      )}
    </article>
  );
}

export function ProofInspector({
  workspace,
  selectedResponse,
  turnNumber,
  activeTab,
  onTabChange,
  playgroundSql,
  onPlaygroundSqlChange,
  onOpenInPlayground,
  sqlSchema,
}: {
  workspace: WorkspaceDetail;
  selectedResponse: ProofResponse | null;
  turnNumber: number | null;
  activeTab: string;
  onTabChange: (tab: string) => void;
  playgroundSql: string;
  onPlaygroundSqlChange: (sql: string) => void;
  onOpenInPlayground: (sql: string) => void;
  sqlSchema: Record<string, string[]>;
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
    <div className="rounded-lg border border-hairline bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
        <span className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Proof Inspector
          {turnNumber !== null ? ` — Câu #${turnNumber}` : ""}
        </span>
        {selectedResponse && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-ink-muted tabular-nums">
            <span>{formatDurationMs(selectedResponse.elapsed_ms)}</span>
            <span>•</span>
            <span>{selectedResponse.llm_calls_used} calls</span>
          </div>
        )}
      </div>

      <Tabs
        value={activeTab}
        onValueChange={onTabChange}
        className="space-y-4 p-4"
      >
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-lg border border-hairline bg-recessed/70 p-1 sm:w-fit">
          <TabsTrigger
            value="proof"
            className="cursor-pointer gap-1.5 px-2.5 py-1.5 text-xs data-active:bg-surface data-active:text-ink"
          >
            <Code2 className="size-3.5 shrink-0" aria-hidden="true" />
            Bằng chứng SQL &amp; Bảng
          </TabsTrigger>
          <TabsTrigger
            value="consensus"
            className="cursor-pointer gap-1.5 px-2.5 py-1.5 text-xs data-active:bg-surface data-active:text-ink"
          >
            <Scale className="size-3.5 shrink-0" aria-hidden="true" />
            Đồng thuận &amp; Quy tắc
          </TabsTrigger>
          <TabsTrigger
            value="playground"
            className="cursor-pointer gap-1.5 px-2.5 py-1.5 text-xs data-active:bg-surface data-active:text-ink"
          >
            <Terminal className="size-3.5 shrink-0" aria-hidden="true" />
            SQL Playground
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: SQL Proof & Evidence Table */}
        <TabsContent value="proof" className="space-y-4">
          {!selectedResponse ? (
            <div className="rounded-md border border-dashed border-hairline bg-canvas px-5 py-12 text-center space-y-2">
              <p className="text-sm font-medium text-ink">
                Chưa có câu trả lời nào được chọn
              </p>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-ink-muted">
                Đặt câu hỏi tiếng Việt ở khung bên trái để xem kết quả kèm câu
                SQL thực thi thật và bảng bằng chứng. Bạn cũng có thể chuyển
                sang tab{" "}
                <button
                  type="button"
                  onClick={() => onTabChange("playground")}
                  className="cursor-pointer font-semibold text-verified underline underline-offset-2"
                >
                  SQL Playground
                </button>{" "}
                để tự kiểm chứng ngay (không cần LLM).
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-md border border-hairline bg-canvas p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <ResponseStatusBadge status={selectedResponse.status} />
                  {totalVotes > 0 && (
                    <Badge
                      variant="outline"
                      className="border-hairline bg-surface font-mono text-[11px] text-ink tabular-nums whitespace-nowrap"
                    >
                      {topVoteCount}/{totalVotes} phiếu (
                      {formatConfidence(selectedResponse.confidence)})
                    </Badge>
                  )}
                  <Badge
                    variant="outline"
                    className="border-hairline bg-surface text-[11px] text-ink-muted whitespace-nowrap"
                  >
                    {selectedResponse.mode === "thorough"
                      ? "Kiểm toán sâu (8+4)"
                      : "Nhanh (2+2)"}
                  </Badge>
                  {selectedResponse.as_of_date && (
                    <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                      Chốt: {selectedResponse.as_of_date}
                    </span>
                  )}
                </div>

                <div className="space-y-1">
                  <p className="text-xs font-medium text-ink-muted">Kết quả</p>
                  <p className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums break-words">
                    {formatHeroAnswer(selectedResponse.answer)}
                  </p>
                </div>

                {selectedResponse.applied_rules.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {selectedResponse.applied_rules.map((rule) => (
                      <Badge
                        key={rule}
                        variant="outline"
                        className="max-w-full border-info-border bg-info-bg text-[11px] text-info whitespace-normal"
                      >
                        <FileText
                          className="mr-1 size-3 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        {rule}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              {selectedResponse.status === "abstain" && (
                <Alert className="border-warning-border bg-warning-bg text-warning">
                  <AlertTriangle
                    className="size-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <AlertTitle>Chưa đủ đồng thuận giữa các luồng SQL</AlertTitle>
                  <AlertDescription className="space-y-2 text-ink">
                    <p className="text-xs">
                      Hệ thống không tự chọn số khi có kết quả đối lập. Mở tab
                      &ldquo;Đồng thuận &amp; Quy tắc&rdquo; để so sánh từng
                      luồng SQL và kiểm chứng.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => onTabChange("consensus")}
                      className="cursor-pointer border-warning-border bg-surface text-ink"
                    >
                      So sánh các luồng đối lập
                      <ArrowRight className="size-3" aria-hidden="true" />
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              {selectedResponse.winning_proof?.sql && (
                <SqlSnippetBlock
                  title="SQL đã thực thi (Read-only)"
                  sql={selectedResponse.winning_proof.sql}
                  onOpenInPlayground={onOpenInPlayground}
                />
              )}

              {selectedResponse.winning_proof && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide">
                    Bảng kết quả bằng chứng
                  </h3>
                  <EvidenceTable
                    columns={selectedResponse.winning_proof.columns}
                    rows={selectedResponse.winning_proof.rows}
                    totalRowsReturned={
                      selectedResponse.winning_proof.total_rows_returned
                    }
                    elapsedMs={selectedResponse.winning_proof.elapsed_ms}
                    ariaLabel="Bảng kết quả bằng chứng của câu trả lời"
                    missingFilterValues={
                      selectedResponse.winning_proof.missing_filter_values
                    }
                  />
                </div>
              )}

              {queryWarnings.length > 0 && (
                <div className="space-y-2">
                  {queryWarnings.map((w, idx) => (
                    <Alert
                      key={`${w.code}-${idx}`}
                      className="border-warning-border bg-warning-bg text-warning"
                    >
                      <AlertTriangle
                        className="size-4 shrink-0"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <AlertTitle>{w.title}</AlertTitle>
                      <AlertDescription className="text-xs text-ink">
                        {w.detail}
                      </AlertDescription>
                    </Alert>
                  ))}
                </div>
              )}
            </>
          )}
        </TabsContent>

        {/* Tab 2: Consensus, Alternative Proofs, Rules & Thinking */}
        <TabsContent value="consensus" className="space-y-4">
          {!selectedResponse ? (
            <p className="rounded-md border border-dashed border-hairline bg-canvas px-4 py-8 text-center text-xs text-ink-muted">
              Chọn hoặc gửi một câu hỏi để xem phân bổ phiếu đồng thuận và quy
              tắc đã áp dụng.
            </p>
          ) : (
            <>
              {selectedResponse.status === "abstain" && (
                <Alert className="border-warning-border bg-warning-bg text-warning">
                  <Scale
                    className="size-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <AlertTitle>
                    Chưa đủ đồng thuận — tìm thấy{" "}
                    {formatNumber(selectedResponse.vote_groups.length)} nhóm kết
                    quả đối lập
                  </AlertTitle>
                  <AlertDescription className="space-y-2 text-xs text-ink">
                    <p>
                      SheetProof không tự đoán số khi các luồng SQL trả khác
                      nhau. Hãy mở từng luồng trong SQL Playground để đối chiếu.
                    </p>
                    {hasStatusFpTrap && (
                      <Link
                        href={`/workspaces/${encodeURIComponent(workspace.workspace_id)}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "xs",
                          className:
                            "border-warning-border bg-surface text-ink hover:bg-recessed",
                        })}
                      >
                        Đối chiếu STATUS_FINGERPRINTS trong Kiểm tra dữ liệu
                        <ArrowRight className="size-3" aria-hidden="true" />
                      </Link>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {/* Vote groups */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  Phân bổ phiếu (vote_groups)
                </h3>
                {selectedResponse.vote_groups.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    Không có phiếu hợp lệ nào được ghi nhận.
                  </p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {selectedResponse.vote_groups.map((grp) => (
                      <div
                        key={grp.key}
                        className="rounded-md border border-hairline bg-canvas p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-semibold text-ink tabular-nums truncate">
                            {formatHeroAnswer(grp.answer)}
                          </span>
                          <Badge
                            variant="outline"
                            className="border-hairline bg-surface font-mono text-[11px] text-ink tabular-nums whitespace-nowrap"
                          >
                            {formatNumber(grp.count)} phiếu
                          </Badge>
                        </div>
                        <p className="font-mono text-[11px] text-ink-muted">
                          Loại: {grp.type} • mẫu{" "}
                          {grp.sample_indices.map((i) => `#${i}`).join(", ")}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Alternative proofs */}
              {selectedResponse.alternative_proofs.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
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
                <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                  Quy tắc nghiệp vụ đã áp dụng
                </h3>
                {selectedResponse.applied_rules.length > 0 ? (
                  <ul className="space-y-1.5">
                    {selectedResponse.applied_rules.map((rule) => (
                      <li
                        key={rule}
                        className="flex items-start gap-2 rounded-md border border-info-border bg-info-bg/60 px-3 py-2 text-xs text-ink"
                      >
                        <FileText
                          className="mt-0.5 size-3.5 shrink-0 text-info"
                          strokeWidth={1.75}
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
                  <h3 className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    Cảnh báo đi kèm (
                    {formatNumber(
                      queryWarnings.length + workspaceWarnings.length,
                    )}
                    )
                  </h3>
                  {queryWarnings.map((w, idx) => (
                    <div
                      key={`q-${w.code}-${idx}`}
                      className="rounded-md border border-warning-border bg-warning-bg/60 p-3 space-y-1"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={w.severity} />
                        <code className="font-mono text-[11px] font-medium text-ink">
                          {w.code}
                        </code>
                      </div>
                      <p className="text-xs font-semibold text-ink">
                        {w.title}
                      </p>
                      <p className="text-xs text-ink-muted">{w.detail}</p>
                    </div>
                  ))}
                  {workspaceWarnings.length > 0 && (
                    <Collapsible>
                      <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink">
                        <ChevronDown
                          className="size-3.5 transition-transform group-data-[panel-open]:rotate-180"
                          aria-hidden="true"
                        />
                        Xem {formatNumber(workspaceWarnings.length)} cảnh báo
                        cấp sổ dữ liệu
                      </CollapsibleTrigger>
                      <CollapsibleContent className="mt-2 space-y-2">
                        {workspaceWarnings.map((w, idx) => (
                          <div
                            key={`ws-${w.code}-${idx}`}
                            className="rounded-md border border-hairline bg-canvas p-3 space-y-1"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <SeverityBadge severity={w.severity} />
                              <code className="font-mono text-[11px] text-ink">
                                {w.code}
                              </code>
                            </div>
                            <p className="text-xs font-medium text-ink">
                              {w.title}
                            </p>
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
                  <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1.5 rounded-md border border-hairline bg-canvas px-3 py-2 text-xs font-medium text-ink-muted hover:text-ink">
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
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-hairline bg-recessed/50 p-3 font-mono text-xs leading-relaxed text-ink">
                      {selectedResponse.thinking}
                    </pre>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </>
          )}
        </TabsContent>

        {/* Tab 3: Read-only SQL Playground */}
        <TabsContent value="playground">
          <SqlPlayground
            workspaceId={workspace.workspace_id}
            sqlValue={playgroundSql}
            onSqlChange={onPlaygroundSqlChange}
            schema={sqlSchema}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
