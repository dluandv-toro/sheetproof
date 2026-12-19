"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  Check,
  ChevronRight,
  CornerDownLeft,
  Database,
  FileCode2,
  Loader2,
  MessageSquareText,
  PanelRightOpen,
  Plus,
  Scale,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError, askWorkspace, getWorkspace } from "@/lib/api";
import { formatDurationMs, formatNumber } from "@/lib/format";
import {
  buildSuggestedQuestions,
  detectLatestIsoDate,
} from "@/lib/suggestions";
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

function formatCompactAnswer(answer: unknown): string {
  if (answer === null || answer === undefined) return "—";
  if (typeof answer === "number") return formatNumber(answer);
  if (typeof answer === "boolean") return answer ? "Có" : "Không";
  if (Array.isArray(answer)) return `${formatNumber(answer.length)} mục`;
  const text = String(answer);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

function AssistantTimeline({ turn }: { turn: ChatTurn }) {
  const resp = turn.response;
  if (!resp && !turn.error) {
    return (
      <div className="flex items-center gap-2 text-xs text-ink-muted">
        <Loader2
          className="size-3.5 shrink-0 animate-spin text-verified"
          aria-hidden="true"
        />
        <span>
          {turn.mode === "thorough"
            ? "Đang chạy kiểm toán sâu (8+4 luồng SQL)…"
            : "Đang chạy 2 luồng SQL độc lập…"}
        </span>
      </div>
    );
  }

  if (!resp) return null;

  const totalVotes = resp.vote_groups.reduce((sum, g) => sum + g.count, 0);
  const topVotes = resp.vote_groups.length > 0 ? resp.vote_groups[0].count : 0;

  // Strictly derived from real ProofResponse fields — zero fabricated steps.
  const steps: string[] = [];
  if (resp.llm_calls_used > 0 || resp.vote_groups.length > 0) {
    const consensusText =
      totalVotes > 0
        ? ` · đồng thuận ${topVotes}/${totalVotes}`
        : resp.vote_groups.length > 0
          ? ` · ${formatNumber(resp.vote_groups.length)} nhóm kết quả`
          : "";
    steps.push(
      `Chạy ${formatNumber(resp.llm_calls_used)} lượt LLM${consensusText} · ${formatDurationMs(resp.elapsed_ms)}`,
    );
  }
  if (resp.winning_proof) {
    steps.push(
      `DuckDB thực thi SQL trong ${formatDurationMs(resp.winning_proof.elapsed_ms)} · ${formatNumber(resp.winning_proof.total_rows_returned)} dòng kết quả`,
    );
  }
  if (resp.applied_rules.length > 0) {
    steps.push(
      `Áp dụng ${formatNumber(resp.applied_rules.length)} quy tắc từ rulebook`,
    );
  }

  if (steps.length === 0) return null;

  return (
    <ul className="space-y-1 border-l border-subtle-border pl-3 text-[11px] leading-snug text-ink-muted">
      {steps.map((step) => (
        <li key={step} className="flex items-start gap-1.5">
          <Check
            className="mt-0.5 size-3 shrink-0 text-verified/80"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="tabular-nums">{step}</span>
        </li>
      ))}
    </ul>
  );
}

export function QaWorkbench({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { modelDisplayName, openUpload } = useWorkspaceShell();
  const baseId = useId();
  const isComposingRef = useRef(false);
  const didAutoAskRef = useRef(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const mobileChatScrollRef = useRef<HTMLDivElement | null>(null);

  const [ws, setWs] = useState<WorkspaceDetail | null>(null);
  const [loadingWs, setLoadingWs] = useState(true);
  const [wsError, setWsError] = useState<string | null>(null);

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<InferenceMode>("fast");
  const [asOfDate, setAsOfDate] = useState("");
  const [asking, setAsking] = useState(false);

  const [proofPaneOpen, setProofPaneOpen] = useState(false);
  const [fromHomeTransition, setFromHomeTransition] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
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
    () => (ws ? buildSuggestedQuestions(ws, 4) : []),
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

  const scrollChatToBottom = useCallback((smooth = true) => {
    const behavior: ScrollBehavior = smooth ? "smooth" : "auto";
    for (const el of [chatScrollRef.current, mobileChatScrollRef.current]) {
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior });
      }
    }
  }, []);

  const handleChatScroll = useCallback((el: HTMLDivElement) => {
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollToBottom(dist > 80);
  }, []);

  const handleOpenInPlayground = useCallback((sql: string) => {
    setPlaygroundSql(sql);
    setInspectorTab("playground");
    setProofPaneOpen(true);
    setMobilePane("inspector");
  }, []);

  const handleAsk = useCallback(
    async (
      overrideQuestion?: string,
      overrideMode?: InferenceMode,
      targetWs?: WorkspaceDetail,
      overrideAsOfDate?: string,
    ) => {
      const activeWs = targetWs ?? ws;
      const q = (overrideQuestion ?? question).trim();
      const useMode = overrideMode ?? mode;
      const useDate = (overrideAsOfDate ?? asOfDate).trim() || null;
      if (!q || asking || !activeWs) return;

      const turnId = `t_${Date.now()}`;
      const newTurn: ChatTurn = {
        id: turnId,
        question: q,
        mode: useMode,
        asOfDate: useDate,
      };

      setTurns((prev) => [...prev, newTurn]);
      setSelectedTurnId(turnId);
      setProofPaneOpen(true);
      if (overrideQuestion === undefined) setQuestion("");
      setAsking(true);
      setLiveStatus(
        useMode === "fast"
          ? "Đang chạy 2 luồng SQL độc lập và kiểm tra đồng thuận."
          : "Đang chạy kiểm toán sâu 8+4 luồng SQL.",
      );
      requestAnimationFrame(() => scrollChatToBottom(true));

      try {
        const resp = await askWorkspace(activeWs.workspace_id, {
          question: q,
          mode: useMode,
          as_of_date: useDate,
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
        requestAnimationFrame(() => scrollChatToBottom(true));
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
    [asOfDate, asking, mode, question, scrollChatToBottom, ws],
  );

  // Auto-submit once when arriving from Home `/` with `?q=...&mode=...&from=home`, then clear query params.
  useEffect(() => {
    if (!ws || didAutoAskRef.current) return;
    const rawQ = searchParams.get("q");
    const isFromHome = searchParams.get("from") === "home";
    if (!rawQ || !rawQ.trim()) return;
    didAutoAskRef.current = true;
    if (isFromHome) setFromHomeTransition(true);
    const rawMode = searchParams.get("mode");
    const validMode: InferenceMode =
      rawMode === "thorough" ? "thorough" : "fast";
    setMode(validMode);
    const initialDate = asOfDate || detectLatestIsoDate(ws);
    router.replace(`/workspaces/${encodeURIComponent(ws.workspace_id)}/ask`, {
      scroll: false,
    });
    void handleAsk(rawQ.trim(), validMode, ws, initialDate);
  }, [asOfDate, handleAsk, router, searchParams, ws]);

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
      <div className="flex h-full items-center justify-center gap-2 p-8 text-sm text-ink-muted">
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
      <div className="p-6">
        <Alert className="mx-auto max-w-2xl border-danger-border bg-danger-bg text-danger">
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
      </div>
    );
  }

  const renderMessageFeed = () =>
    turns.length === 0 ? (
      <div className="flex h-full flex-col items-center justify-center px-2 py-8 text-center">
        <div className="max-w-lg space-y-4">
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold tracking-tight text-ink">
              Hỏi trực tiếp trên{" "}
              <code className="font-mono text-base">{ws.workspace_id}</code>
            </h2>
            <p className="text-xs leading-relaxed text-ink-muted">
              Mọi câu trả lời đều kèm bằng chứng SQL thực thi thật trên DuckDB
              2.0 chỉ đọc và bảng đối chiếu.
            </p>
          </div>
          {suggestions.length > 0 && (
            <div className="flex flex-wrap justify-center gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={asking}
                  onClick={() => void handleAsk(s)}
                  className="max-w-full cursor-pointer rounded-full border border-hairline bg-surface px-3 py-1.5 text-left text-xs text-ink-muted transition-colors hover:border-ink/30 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="line-clamp-1">{s}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    ) : (
      <div className="space-y-6 pb-2">
        {turns.map((turn) => {
          const isSelected = turn.id === selectedTurnId;
          const resp = turn.response;
          const queryWarnings = resp
            ? resp.trap_warnings.filter(
                (w) => w.scope === "query" || w.scope === "answer",
              )
            : [];

          return (
            <div key={turn.id} className="sp-animate-msg-enter space-y-3">
              {/* User prompt bubble */}
              <div className="flex justify-end">
                <div className="max-w-[88%] rounded-2xl bg-recessed px-4 py-2.5 text-sm leading-relaxed text-ink">
                  {turn.question}
                </div>
              </div>

              {/* SheetProof response: honest timeline + compact Artifact card */}
              <div className="space-y-2.5">
                <AssistantTimeline turn={turn} />

                {turn.error && (
                  <p className="rounded-lg border border-danger-border bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                    {turn.error}
                  </p>
                )}

                {resp && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTurnId(turn.id);
                      setProofPaneOpen(true);
                      if (resp.status === "abstain")
                        setInspectorTab("consensus");
                      else setInspectorTab("proof");
                      setMobilePane("inspector");
                    }}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border bg-surface px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isSelected && proofPaneOpen
                        ? "border-verified/65 bg-verified-bg/20"
                        : "border-hairline hover:border-ink/30"
                    }`}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <FileCode2
                        className="size-4 shrink-0 text-verified"
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
                      <span className="text-xs text-ink-muted">
                        Bằng chứng SQL:
                      </span>
                      <span className="font-mono text-sm font-semibold text-ink tabular-nums">
                        {formatCompactAnswer(resp.answer)}
                      </span>
                      <ResponseStatusBadge status={resp.status} />
                    </div>
                    <ChevronRight
                      className="size-4 shrink-0 text-ink-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                )}

                {resp && resp.status === "abstain" && (
                  <p className="text-xs leading-relaxed text-warning">
                    Các luồng SQL chưa đồng thuận — bấm thẻ bằng chứng để so
                    sánh song song.
                  </p>
                )}

                {resp &&
                  resp.status !== "abstain" &&
                  queryWarnings.length > 0 && (
                    <p className="flex items-start gap-1.5 text-xs leading-relaxed text-warning">
                      <AlertTriangle
                        className="mt-0.5 size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        Lưu ý: {queryWarnings[0].title}
                        {queryWarnings.length > 1
                          ? ` (+${formatNumber(queryWarnings.length - 1)} cảnh báo)`
                          : ""}
                      </span>
                    </p>
                  )}
              </div>
            </div>
          );
        })}
      </div>
    );

  const renderComposer = (idSuffix: string) => (
    <div
      className={`shrink-0 bg-canvas px-4 pt-2 pb-3 ${
        fromHomeTransition ? "sp-animate-composer-dock" : ""
      }`}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAsk();
        }}
        className="rounded-xl border border-hairline bg-surface shadow-[0_1px_10px_rgba(19,42,46,0.05)] transition-colors focus-within:border-ink/35"
      >
        <label htmlFor={`${baseId}-${idSuffix}-question`} className="sr-only">
          Câu hỏi tiếng Việt
        </label>
        <textarea
          id={`${baseId}-${idSuffix}-question`}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false;
          }}
          onKeyDown={handleComposerKeyDown}
          rows={2}
          placeholder="Hỏi tiếp bằng tiếng Việt (Enter để gửi, Shift+Enter xuống dòng)…"
          className="w-full resize-none bg-transparent px-3.5 pt-2.5 pb-1 text-sm leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none disabled:opacity-60"
          disabled={asking}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pt-1 pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="Tải sổ mới"
                    onClick={openUpload}
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-subtle-border text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                }
              >
                <Plus
                  className="size-3.5"
                  strokeWidth={1.85}
                  aria-hidden="true"
                />
              </TooltipTrigger>
              <TooltipContent side="top">Tải sổ mới</TooltipContent>
            </Tooltip>

            <fieldset className="inline-flex items-center rounded-md border border-subtle-border bg-recessed/70 p-0.5 text-xs">
              <legend className="sr-only">Chế độ suy luận</legend>
              <button
                type="button"
                aria-pressed={mode === "fast"}
                onClick={() => setMode("fast")}
                className={`cursor-pointer rounded px-2 py-0.5 font-medium whitespace-nowrap transition-colors ${
                  mode === "fast"
                    ? "bg-surface text-ink shadow-[0_1px_2px_rgba(19,42,46,0.08)]"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Nhanh
              </button>
              <button
                type="button"
                aria-pressed={mode === "thorough"}
                onClick={() => setMode("thorough")}
                className={`cursor-pointer rounded px-2 py-0.5 font-medium whitespace-nowrap transition-colors ${
                  mode === "thorough"
                    ? "bg-surface text-ink shadow-[0_1px_2px_rgba(19,42,46,0.08)]"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Sâu
              </button>
            </fieldset>

            <label htmlFor={`${baseId}-${idSuffix}-date`} className="sr-only">
              Ngày chốt số liệu
            </label>
            <input
              id={`${baseId}-${idSuffix}-date`}
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              title="Ngày chốt số liệu (as_of_date)"
              className="h-7 rounded-md border border-subtle-border bg-[#fafaf8] px-1.5 font-mono text-[11px] text-ink-muted focus:border-verified focus:outline-none"
            />
          </div>

          <div className="flex min-w-0 items-center gap-2">
            {modelDisplayName && (
              <span
                className="hidden max-w-[140px] truncate font-mono text-[11px] text-ink-muted/70 sm:inline"
                title={modelDisplayName}
              >
                {modelDisplayName}
              </span>
            )}
            <button
              type="submit"
              aria-label="Gửi câu hỏi"
              disabled={asking || !question.trim()}
              className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-recessed disabled:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {asking ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <CornerDownLeft
                  className="size-3.5"
                  strokeWidth={1.9}
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        </div>
      </form>

      <p className="mt-1.5 text-center text-[11px] text-ink-muted/75">
        DuckDB 2.0 chỉ đọc · Mọi câu trả lời đều kèm bằng chứng SQL.
      </p>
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
      onClose={() => setProofPaneOpen(false)}
    />
  );

  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col overflow-hidden bg-canvas lg:h-dvh">
      <output aria-live="polite" className="sr-only">
        {liveStatus}
      </output>

      {/* Slim top context bar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-hairline bg-surface px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-ink-muted hover:bg-recessed hover:text-ink whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Kiểm tra dữ liệu</span>
          </Link>
          <span className="text-hairline">/</span>
          <div className="flex min-w-0 items-center gap-1.5">
            <Database
              className="size-3.5 shrink-0 text-verified"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <h1 className="truncate font-mono text-sm font-semibold text-ink">
              {ws.workspace_id}
            </h1>
            <span className="hidden text-xs text-ink-muted tabular-nums md:inline">
              · {formatNumber(totalRows)} dòng
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <div className="hidden sm:block">
            <SemanticLayerBadge semantic={ws.semantic_layer} />
          </div>
          {!proofPaneOpen && (
            <button
              type="button"
              onClick={() => setProofPaneOpen(true)}
              className="hidden cursor-pointer items-center gap-1.5 rounded-md border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:bg-recessed/70 lg:inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <PanelRightOpen className="size-3.5" aria-hidden="true" />
              Mở bằng chứng
            </button>
          )}
        </div>
      </div>

      {/* Desktop Claude Split View */}
      <div className="hidden min-h-0 flex-1 overflow-hidden lg:flex">
        {/* Left Chat Column */}
        <section
          aria-label="Hội thoại hỏi đáp"
          className={`relative flex min-h-0 flex-col bg-canvas ${
            proofPaneOpen
              ? "w-[44%] max-w-[540px] min-w-[380px] shrink-0"
              : "flex-1"
          }`}
        >
          <div
            className={`relative flex min-h-0 flex-1 flex-col ${
              proofPaneOpen ? "w-full" : "mx-auto w-full max-w-3xl"
            }`}
          >
            <div
              ref={chatScrollRef}
              onScroll={(e) => handleChatScroll(e.currentTarget)}
              className="min-h-0 flex-1 overflow-y-auto px-5 py-5"
            >
              {renderMessageFeed()}
            </div>

            {showScrollToBottom && (
              <button
                type="button"
                aria-label="Cuộn xuống cuối hội thoại"
                onClick={() => scrollChatToBottom(true)}
                className="absolute right-6 bottom-[126px] z-10 inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-ink-muted shadow-sm transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowDown className="size-4" aria-hidden="true" />
              </button>
            )}

            {renderComposer("desktop")}
          </div>
        </section>

        {/* Right Proof Pane (slides in smoothly from right when open) */}
        {proofPaneOpen && (
          <aside
            aria-label="Bảng bằng chứng SQL"
            className="sp-animate-pane-enter flex min-h-0 min-w-0 flex-1 flex-col border-l border-hairline bg-canvas/40"
          >
            {inspectorPane}
          </aside>
        )}
      </div>

      {/* Mobile 2-tab switcher */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:hidden">
        <Tabs
          value={mobilePane}
          onValueChange={setMobilePane}
          className="flex min-h-0 flex-1 flex-col gap-0"
        >
          <TabsList
            variant="line"
            className="grid h-auto w-full shrink-0 grid-cols-2 rounded-none border-b border-hairline bg-surface p-0"
          >
            <TabsTrigger
              value="chat"
              className="cursor-pointer gap-1.5 rounded-none py-2.5 text-xs font-medium text-ink-muted data-active:text-ink after:bottom-0"
            >
              <MessageSquareText className="size-3.5" aria-hidden="true" />
              Hỏi đáp
            </TabsTrigger>
            <TabsTrigger
              value="inspector"
              className="cursor-pointer gap-1.5 rounded-none py-2.5 text-xs font-medium text-ink-muted data-active:text-ink after:bottom-0"
            >
              <Scale className="size-3.5" aria-hidden="true" />
              Bằng chứng
            </TabsTrigger>
          </TabsList>
          <TabsContent
            value="chat"
            className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div
              ref={mobileChatScrollRef}
              onScroll={(e) => handleChatScroll(e.currentTarget)}
              className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
            >
              {renderMessageFeed()}
            </div>
            {renderComposer("mobile")}
          </TabsContent>
          <TabsContent
            value="inspector"
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {inspectorPane}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
