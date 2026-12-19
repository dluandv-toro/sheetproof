"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Database,
  Loader2,
  MessageSquareText,
  Scale,
  Send,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ProofInspector } from "@/components/sheetproof/proof-inspector";
import {
  ResponseStatusBadge,
  SemanticLayerBadge,
} from "@/components/sheetproof/status-badge";
import { useWorkspaceShell } from "@/components/sheetproof/workspace-shell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, askWorkspace, getWorkspace } from "@/lib/api";
import { formatDurationMs, formatNumber } from "@/lib/format";
import type {
  InferenceMode,
  ProofResponse,
  WorkspaceDetail,
} from "@/lib/types";

interface ChatTurn {
  id: string;
  question: string;
  mode: InferenceMode;
  asOfDate: string | null;
  response?: ProofResponse;
  error?: string;
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function buildDefaultSql(ws: WorkspaceDetail): string {
  const firstTable = ws.meta.tables?.[0]?.name;
  if (!firstTable) return "SELECT 1 AS ok";
  return `SELECT *\nFROM ${quoteIdent(firstTable)}\nLIMIT 20;`;
}

function buildSqlSchema(ws: WorkspaceDetail): Record<string, string[]> {
  const schema: Record<string, string[]> = {};
  for (const tbl of ws.meta.tables ?? []) {
    schema[tbl.name] = (tbl.columns ?? []).map(([colName]) => colName);
  }
  return schema;
}

function detectLatestIsoDate(ws: WorkspaceDetail): string {
  let latest = "";
  for (const tbl of ws.meta.tables ?? []) {
    for (const [, dtype, , samples] of tbl.columns ?? []) {
      const upper = String(dtype ?? "").toUpperCase();
      if (
        !upper.includes("DATE") &&
        !upper.includes("TIMESTAMP") &&
        !upper.includes("TIME")
      ) {
        continue;
      }
      for (const s of samples ?? []) {
        const m = String(s).match(/^(\d{4}-\d{2}-\d{2})/);
        if (m && m[1] > latest) latest = m[1];
      }
    }
  }
  return latest;
}

function buildSuggestedQuestions(ws: WorkspaceDetail): string[] {
  const suggestions: string[] = [];
  const firstTable = ws.meta.tables?.[0];
  const cols = firstTable?.columns ?? [];
  const statusTrap = ws.traps.find((t) => t.code === "STATUS_FINGERPRINTS");

  if (statusTrap?.column) {
    const firstCompleted = statusTrap.sample_rows?.find(
      (r) => String(r.classification ?? "").toLowerCase() === "completed",
    );
    const completedLabel = firstCompleted?.label
      ? String(firstCompleted.label)
      : null;
    if (completedLabel) {
      suggestions.push(
        `Có bao nhiêu dòng và đơn hàng có ${statusTrap.column} = "${completedLabel}"?`,
      );
    } else {
      suggestions.push(
        `Thống kê số dòng theo từng nhãn của cột "${statusTrap.column}".`,
      );
    }
  }

  const amtCol = cols.find(([name, dtype]) => {
    const d = String(dtype ?? "").toUpperCase();
    const n = name.toLowerCase();
    return (
      (d.includes("DOUBLE") ||
        d.includes("INT") ||
        d.includes("DECIMAL") ||
        d.includes("FLOAT")) &&
      (n.includes("tiền") ||
        n.includes("tien") ||
        n.includes("amount") ||
        n.includes("doanh") ||
        n.includes("revenue") ||
        n.includes("giá") ||
        n.includes("gia"))
    );
  });
  const dateCol = cols.find(([, dtype]) => {
    const d = String(dtype ?? "").toUpperCase();
    return d.includes("DATE") || d.includes("TIMESTAMP");
  });

  if (amtCol && dateCol) {
    suggestions.push(
      `Tổng "${amtCol[0]}" theo từng tháng dựa trên cột "${dateCol[0]}" là bao nhiêu?`,
    );
  } else if (amtCol) {
    suggestions.push(`Tổng "${amtCol[0]}" trong toàn bộ dữ liệu là bao nhiêu?`);
  }

  const catCol = cols.find(([name, dtype, distinct]) => {
    const d = String(dtype ?? "").toUpperCase();
    const n = name.toLowerCase();
    return (
      d.includes("VARCHAR") &&
      distinct !== null &&
      distinct >= 2 &&
      distinct <= 200 &&
      !n.startsWith("__") &&
      n !== statusTrap?.column?.toLowerCase()
    );
  });
  if (catCol) {
    suggestions.push(
      `Top 5 giá trị "${catCol[0]}" xuất hiện nhiều nhất là gì?`,
    );
  }

  if (firstTable && suggestions.length < 3) {
    suggestions.push(
      `Bảng ${firstTable.name} có tổng cộng bao nhiêu dòng dữ liệu?`,
    );
  }
  return suggestions.slice(0, 3);
}

function formatCompactAnswer(answer: unknown): string {
  if (answer === null || answer === undefined) return "—";
  if (typeof answer === "number") return formatNumber(answer);
  if (typeof answer === "boolean") return answer ? "Có" : "Không";
  if (Array.isArray(answer)) return `${formatNumber(answer.length)} mục`;
  const text = String(answer);
  return text.length > 70 ? `${text.slice(0, 70)}…` : text;
}

export function QaWorkbench({ workspaceId }: { workspaceId: string }) {
  const { health } = useWorkspaceShell();
  const baseId = useId();
  const isComposingRef = useRef(false);

  const [ws, setWs] = useState<WorkspaceDetail | null>(null);
  const [loadingWs, setLoadingWs] = useState(true);
  const [wsError, setWsError] = useState<string | null>(null);

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<InferenceMode>("fast");
  const [asOfDate, setAsOfDate] = useState("");
  const [asking, setAsking] = useState(false);

  const [inspectorTab, setInspectorTab] = useState("proof");
  const [mobilePane, setMobilePane] = useState("chat");
  const [playgroundSql, setPlaygroundSql] = useState("");
  const [liveStatus, setLiveStatus] = useState("");

  const loadWorkspace = useCallback(async () => {
    setLoadingWs(true);
    setWsError(null);
    try {
      const data = await getWorkspace(workspaceId);
      setWs(data);
      setPlaygroundSql((prev) => (prev.trim() ? prev : buildDefaultSql(data)));
      setAsOfDate((prev) => (prev ? prev : detectLatestIsoDate(data)));
    } catch (err) {
      setWs(null);
      setWsError(
        err instanceof ApiError
          ? err.detail
          : `Không thể mở sổ dữ liệu ${workspaceId}.`,
      );
    } finally {
      setLoadingWs(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const suggestions = useMemo(
    () => (ws ? buildSuggestedQuestions(ws) : []),
    [ws],
  );
  const sqlSchema = useMemo(() => (ws ? buildSqlSchema(ws) : {}), [ws]);
  const totalRows = useMemo(
    () => (ws?.meta.tables ?? []).reduce((sum, t) => sum + (t.rows ?? 0), 0),
    [ws],
  );

  const selectedTurnIndex = useMemo(
    () => turns.findIndex((t) => t.id === selectedTurnId),
    [selectedTurnId, turns],
  );
  const selectedTurn = selectedTurnIndex >= 0 ? turns[selectedTurnIndex] : null;

  const handleOpenInPlayground = useCallback((sql: string) => {
    setPlaygroundSql(sql);
    setInspectorTab("playground");
    setMobilePane("inspector");
  }, []);

  const handleAsk = useCallback(
    async (overrideQuestion?: string) => {
      const q = (overrideQuestion ?? question).trim();
      if (!q || asking || !ws) return;

      const turnId = `t_${Date.now()}`;
      const newTurn: ChatTurn = {
        id: turnId,
        question: q,
        mode,
        asOfDate: asOfDate.trim() || null,
      };

      setTurns((prev) => [...prev, newTurn]);
      setSelectedTurnId(turnId);
      if (overrideQuestion === undefined) setQuestion("");
      setAsking(true);
      setLiveStatus(
        mode === "fast"
          ? "Đang chạy 2 luồng SQL độc lập và kiểm tra đồng thuận."
          : "Đang chạy kiểm toán sâu 8+4 luồng SQL.",
      );

      try {
        const resp = await askWorkspace(ws.workspace_id, {
          question: q,
          mode,
          as_of_date: asOfDate.trim() || null,
        });
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, response: resp } : t)),
        );
        setInspectorTab(resp.status === "abstain" ? "consensus" : "proof");
        setLiveStatus(
          resp.status === "answered"
            ? `Đã kiểm chứng câu trả lời trong ${formatDurationMs(resp.elapsed_ms)}.`
            : resp.status === "abstain"
              ? "Chưa đủ đồng thuận giữa các luồng SQL."
              : "Đã nhận phản hồi từ máy chủ.",
        );
      } catch (err) {
        const message =
          err instanceof ApiError
            ? err.detail
            : "Không thể hoàn tất câu hỏi. Vui lòng thử lại.";
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, error: message } : t)),
        );
        setLiveStatus(`Lỗi hỏi đáp: ${message}`);
      } finally {
        setAsking(false);
      }
    },
    [asOfDate, asking, mode, question, ws],
  );

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // IME-safe Enter guard for Vietnamese Telex/VNI input methods.
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing &&
      e.keyCode !== 229 &&
      !isComposingRef.current
    ) {
      e.preventDefault();
      void handleAsk();
    }
  }

  if (loadingWs && !ws) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface px-5 py-10 text-sm text-ink-muted">
        <Loader2
          className="size-4 animate-spin"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        Đang mở bàn hỏi đáp &amp; bằng chứng ({workspaceId})…
      </div>
    );
  }

  if (wsError || !ws) {
    return (
      <Alert className="border-danger-border bg-danger-bg text-danger">
        <AlertTriangle
          className="size-4 shrink-0"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <AlertTitle>
          Không mở được sổ{" "}
          <code className="font-mono text-sm">{workspaceId}</code>
        </AlertTitle>
        <AlertDescription className="text-danger/90">
          {wsError ?? "Không có dữ liệu trả về."}
        </AlertDescription>
      </Alert>
    );
  }

  const chatPane = (
    <div className="flex flex-col gap-3 rounded-lg border border-hairline bg-surface p-4">
      <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-ink-muted uppercase">
          <MessageSquareText
            className="size-3.5 text-verified"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          Hội thoại ({formatNumber(turns.length)})
        </span>
        {health && !health.llm_configured && (
          <Badge
            variant="outline"
            className="border-warning-border bg-warning-bg text-[11px] text-warning whitespace-nowrap"
          >
            Chưa có LLM (vẫn chạy SQL)
          </Badge>
        )}
      </div>

      {/* Message list */}
      <div className="max-h-[420px] min-h-[180px] space-y-2.5 overflow-y-auto pr-0.5 lg:max-h-[500px]">
        {turns.length === 0 ? (
          <div className="space-y-3 rounded-md border border-dashed border-hairline bg-canvas p-4">
            <p className="text-xs leading-relaxed text-ink-muted">
              Hỏi trực tiếp bằng tiếng Việt trên dữ liệu{" "}
              <code className="font-mono font-semibold text-ink">
                {ws.workspace_id}
              </code>
              . Mọi câu trả lời đều kèm bằng chứng SQL thực thi thật trong
              sandbox read-only.
            </p>
            {suggestions.length > 0 && (
              <div className="space-y-1.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-muted">
                  <Sparkles className="size-3" aria-hidden="true" />
                  Gợi ý nhanh từ cấu trúc bảng hiện tại:
                </p>
                <div className="flex flex-col gap-1.5">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={asking}
                      onClick={() => setQuestion(s)}
                      className="cursor-pointer rounded-md border border-hairline bg-surface px-2.5 py-2 text-left text-xs text-ink transition-colors hover:border-verified-border hover:bg-verified-bg/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          turns.map((turn, idx) => {
            const isSelected = turn.id === selectedTurnId;
            const resp = turn.response;
            const totalVotes = resp
              ? resp.vote_groups.reduce((sum, g) => sum + g.count, 0)
              : 0;
            const topVotes =
              resp && resp.vote_groups.length > 0
                ? resp.vote_groups[0].count
                : 0;

            return (
              <button
                key={turn.id}
                type="button"
                onClick={() => {
                  setSelectedTurnId(turn.id);
                  if (resp?.status === "abstain") setInspectorTab("consensus");
                  else setInspectorTab("proof");
                  setMobilePane("inspector");
                }}
                className={`w-full cursor-pointer rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  isSelected
                    ? "border-verified bg-verified-bg/45"
                    : "border-hairline bg-canvas hover:bg-recessed/50"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-[11px] text-ink-muted">
                    Câu #{idx + 1}
                  </span>
                  {resp && <ResponseStatusBadge status={resp.status} />}
                </div>

                <p className="mt-1.5 text-sm font-medium text-ink">
                  {turn.question}
                </p>

                <div className="mt-2 border-t border-hairline/70 pt-2">
                  {!resp && !turn.error && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                      <Loader2
                        className="size-3.5 animate-spin text-verified"
                        aria-hidden="true"
                      />
                      {turn.mode === "thorough"
                        ? "Đang chạy kiểm toán sâu (8+4 luồng SQL)…"
                        : "Đang chạy 2 luồng SQL độc lập…"}
                    </span>
                  )}
                  {turn.error && (
                    <span className="inline-flex items-start gap-1.5 text-xs font-medium text-danger">
                      <AlertTriangle
                        className="mt-0.5 size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{turn.error}</span>
                    </span>
                  )}
                  {resp && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-ink tabular-nums">
                        {formatCompactAnswer(resp.answer)}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
                        {totalVotes > 0 && (
                          <span>
                            {topVotes}/{totalVotes}
                          </span>
                        )}
                        <span>{formatDurationMs(resp.elapsed_ms)}</span>
                        {resp.winning_proof && (
                          <span>
                            SQL{" "}
                            {formatDurationMs(resp.winning_proof.elapsed_ms)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Honest progress status when asking */}
      {asking && (
        <div className="flex items-center gap-2 rounded-md border border-info-border bg-info-bg/70 px-3 py-2 text-xs text-info">
          <Loader2
            className="size-3.5 shrink-0 animate-spin"
            aria-hidden="true"
          />
          <span>
            {mode === "thorough"
              ? "Đang chạy kiểm toán sâu (8+4 luồng SQL, không streaming giả)…"
              : "Đang chạy 2 luồng SQL độc lập và đối chiếu đồng thuận…"}
          </span>
        </div>
      )}

      {/* IME-safe Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAsk();
        }}
        className="space-y-3 rounded-md border border-hairline bg-recessed/35 p-3"
      >
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor={`${baseId}-mode`}
              className="block text-[11px] font-medium text-ink-muted"
            >
              Chế độ suy luận
            </label>
            <select
              id={`${baseId}-mode`}
              value={mode}
              onChange={(e) => setMode(e.target.value as InferenceMode)}
              className="h-8 w-full rounded-md border border-hairline bg-surface px-2 text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="fast">Nhanh (2+2, max 90s)</option>
              <option value="thorough">Kiểm toán sâu (8+4)</option>
            </select>
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`${baseId}-date`}
              className="block text-[11px] font-medium text-ink-muted"
            >
              Ngày chốt số liệu
            </label>
            <Input
              id={`${baseId}-date`}
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className="h-8 bg-surface font-mono text-xs"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label
            htmlFor={`${baseId}-question`}
            className="block text-xs font-medium text-ink"
          >
            Câu hỏi tiếng Việt
          </label>
          <Textarea
            id={`${baseId}-question`}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
            }}
            onKeyDown={handleComposerKeyDown}
            rows={3}
            placeholder="Ví dụ: Có bao nhiêu đơn hàng đã hoàn thành?"
            className="resize-none bg-surface text-sm"
            disabled={asking}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-ink-muted">
              Enter để gửi (an toàn gõ dấu Telex/VNI) • Shift+Enter xuống dòng
            </span>
            <Button
              type="submit"
              size="sm"
              disabled={asking || !question.trim()}
              className="cursor-pointer whitespace-nowrap"
            >
              {asking ? (
                <>
                  <Loader2
                    className="size-3.5 animate-spin"
                    aria-hidden="true"
                  />
                  Đang hỏi…
                </>
              ) : (
                <>
                  <Send className="size-3.5" aria-hidden="true" />
                  Gửi câu hỏi
                </>
              )}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );

  const inspectorPane = (
    <ProofInspector
      workspace={ws}
      selectedResponse={selectedTurn?.response ?? null}
      turnNumber={selectedTurnIndex >= 0 ? selectedTurnIndex + 1 : null}
      activeTab={inspectorTab}
      onTabChange={setInspectorTab}
      playgroundSql={playgroundSql}
      onPlaygroundSqlChange={setPlaygroundSql}
      onOpenInPlayground={handleOpenInPlayground}
      sqlSchema={sqlSchema}
    />
  );

  return (
    <div className="space-y-4">
      <output aria-live="polite" className="sr-only">
        {liveStatus}
      </output>

      {/* Sub-header navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-surface px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Link
            href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "bg-surface whitespace-nowrap",
            })}
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Kiểm tra dữ liệu
          </Link>
          <div className="flex min-w-0 items-center gap-2">
            <Database
              className="size-4 shrink-0 text-verified"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h1 className="truncate font-mono text-base font-semibold text-ink">
              {ws.workspace_id}
            </h1>
            <span className="hidden text-xs text-ink-muted tabular-nums sm:inline">
              • {formatNumber(totalRows)} dòng
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <SemanticLayerBadge semantic={ws.semantic_layer} />
        </div>
      </div>

      {/* Desktop split (~42% / ~58%) */}
      <div className="hidden lg:grid lg:grid-cols-12 lg:items-start lg:gap-5">
        <div className="min-w-0 lg:col-span-5">{chatPane}</div>
        <div className="min-w-0 lg:col-span-7">{inspectorPane}</div>
      </div>

      {/* Mobile 2-tab switcher */}
      <div className="lg:hidden">
        <Tabs
          value={mobilePane}
          onValueChange={setMobilePane}
          className="space-y-3"
        >
          <TabsList className="grid w-full grid-cols-2 border border-hairline bg-recessed/70 p-1">
            <TabsTrigger
              value="chat"
              className="cursor-pointer gap-1.5 text-xs data-active:bg-surface data-active:text-ink"
            >
              <MessageSquareText className="size-3.5" aria-hidden="true" />
              Hỏi đáp
            </TabsTrigger>
            <TabsTrigger
              value="inspector"
              className="cursor-pointer gap-1.5 text-xs data-active:bg-surface data-active:text-ink"
            >
              <Scale className="size-3.5" aria-hidden="true" />
              Bằng chứng
            </TabsTrigger>
          </TabsList>
          <TabsContent value="chat">{chatPane}</TabsContent>
          <TabsContent value="inspector">{inspectorPane}</TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
