"use client";

import {
  AlertTriangle,
  ArrowDown,
  Calendar,
  Check,
  ChevronRight,
  CornerDownLeft,
  Database,
  FileCode2,
  Loader2,
  MessageSquareText,
  PanelRight,
  Plus,
  RotateCcw,
  Scale,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChatMiniTable } from "@/components/sheetproof/chat-mini-table";
import {
  DictateMicTrigger,
  DictateWaveformBar,
  useDictate,
} from "@/components/sheetproof/dictate-button";
import { ProofInspector } from "@/components/sheetproof/proof-inspector";
import { ResponseStatusBadge } from "@/components/sheetproof/status-badge";
import { useWorkspaceShell } from "@/components/sheetproof/workspace-shell";
import { WorkspaceTopbar } from "@/components/sheetproof/workspace-topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  describeConsensus,
  formatArtifactLabel,
  formatChatTableSummary,
  inferAnswerTypeHint,
  parseAnswer,
} from "@/lib/answer";
import {
  ApiError,
  askWorkspace,
  clearWorkspaceHistory,
  getWorkspace,
  getWorkspaceHistory,
} from "@/lib/api";
import { formatDurationMs, formatNumber } from "@/lib/format";
import { savePlaygroundSqlHandoff } from "@/lib/sql-handoff";
import {
  buildSuggestedQuestions,
  detectLatestIsoDate,
  formatShortIsoDate,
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

function ChatAnswerPreview({
  response,
  onOpenProof,
}: {
  response: ProofResponse;
  onOpenProof?: () => void;
}) {
  const parsed = parseAnswer(
    response.answer,
    inferAnswerTypeHint(response),
    response.winning_proof,
  );

  if (parsed.kind === "null") {
    if (response.status === "unanswerable") {
      return (
        <p className="text-sm text-ink-muted">
          Không đủ dữ liệu trong sổ để trả lời câu hỏi này.
        </p>
      );
    }
    return null;
  }

  if (parsed.kind === "table") {
    const { rowCountText, colCountText, colPreview } =
      formatChatTableSummary(parsed);
    return (
      <div className="space-y-2">
        <p className="text-sm leading-relaxed text-ink">
          Bảng kết quả gồm{" "}
          <strong className="font-semibold text-ink tabular-nums">
            {rowCountText}
          </strong>{" "}
          ({colCountText}
          {colPreview ? `: ${colPreview}` : ""}):
        </p>
        <ChatMiniTable
          columns={parsed.columns}
          rows={parsed.rows}
          rowCount={parsed.rowCount}
          onOpenProof={onOpenProof}
        />
      </div>
    );
  }

  if (parsed.kind === "list") {
    if (parsed.totalItems === 0) {
      return <p className="text-sm text-ink-muted">Danh sách trống (0 mục).</p>;
    }
    const visible = parsed.items.slice(0, 8);
    const remaining = parsed.items.length - visible.length;
    return (
      <div className="space-y-1.5 text-sm text-ink">
        <ol className="space-y-1">
          {visible.map((item, idx) => (
            <li
              key={`${idx + 1}-${item.slice(0, 24)}`}
              className="flex items-baseline gap-2 leading-snug"
            >
              <span className="w-4 shrink-0 text-right font-mono text-xs text-ink-muted tabular-nums">
                {idx + 1}.
              </span>
              <span className="min-w-0 break-words">{item}</span>
            </li>
          ))}
        </ol>
        {remaining > 0 && (
          <p className="pl-6 text-xs text-ink-muted">
            … và {formatNumber(remaining)} mục khác (xem đầy đủ trong bảng bằng
            chứng).
          </p>
        )}
      </div>
    );
  }

  if (parsed.kind === "number" || parsed.kind === "percent") {
    return (
      <p className="text-sm text-ink">
        Kết quả:{" "}
        <span className="font-mono text-base font-semibold tabular-nums">
          {parsed.formatted}
        </span>
      </p>
    );
  }

  if (parsed.kind === "date") {
    return (
      <p className="text-sm text-ink">
        Kết quả:{" "}
        <span className="font-mono text-sm font-semibold tabular-nums">
          {parsed.formatted}
        </span>
      </p>
    );
  }

  return <p className="text-sm leading-relaxed text-ink">{parsed.formatted}</p>;
}

function AssistantTimeline({
  turn,
  defaultDate,
}: {
  turn: ChatTurn;
  defaultDate?: string;
}) {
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

  const consensus = describeConsensus(resp);

  // Strictly derived from real ProofResponse fields — zero fabricated steps.
  const steps: string[] = [];
  if (resp.llm_calls_used > 0 || resp.vote_groups.length > 0) {
    const consensusText = consensus.timelineFragment
      ? ` · ${consensus.timelineFragment}`
      : "";
    const customDateText =
      resp.as_of_date && defaultDate && resp.as_of_date !== defaultDate
        ? ` · chốt ${formatShortIsoDate(resp.as_of_date)}`
        : "";
    steps.push(
      `Chạy ${formatNumber(resp.llm_calls_used)} lượt LLM${consensusText}${customDateText} · ${formatDurationMs(resp.elapsed_ms)}`,
    );
  }
  if (
    resp.winning_proof &&
    (resp.winning_proof.sql.trim().length > 0 ||
      resp.winning_proof.columns.length > 0)
  ) {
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

const SPLIT_STORAGE_KEY = "sheetproof:ask-split-pct";
const DEFAULT_SPLIT_PCT = 44;
const MIN_PANE_PX = 340;
const MIN_SPLIT_PCT = 30;
const MAX_SPLIT_PCT = 65;

function clampSplitPct(pct: number, containerWidth: number): number {
  let minPct = MIN_SPLIT_PCT;
  let maxPct = MAX_SPLIT_PCT;
  if (containerWidth > MIN_PANE_PX * 2) {
    minPct = Math.max(MIN_SPLIT_PCT, (MIN_PANE_PX / containerWidth) * 100);
    maxPct = Math.min(
      MAX_SPLIT_PCT,
      ((containerWidth - MIN_PANE_PX) / containerWidth) * 100,
    );
  }
  return Math.round(Math.min(maxPct, Math.max(minPct, pct)) * 10) / 10;
}

export function QaWorkbench({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { workspaces, openUpload } = useWorkspaceShell();
  const baseId = useId();
  const isComposingRef = useRef(false);
  const didAutoAskRef = useRef(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const mobileChatScrollRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startPct: number;
  }>({ active: false, startX: 0, startPct: DEFAULT_SPLIT_PCT });

  const [ws, setWs] = useState<WorkspaceDetail | null>(null);
  const [loadingWs, setLoadingWs] = useState(true);
  const [wsError, setWsError] = useState<string | null>(null);

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [dictateError, setDictateError] = useState<string | null>(null);
  const [mode, setMode] = useState<InferenceMode>("fast");

  const handleAskTranscript = useCallback(
    (text: string) => {
      setDictateError(null);
      setQuestion((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
      requestAnimationFrame(() => {
        const suffix =
          typeof window !== "undefined" && window.innerWidth < 1024
            ? "mobile"
            : "desktop";
        document.getElementById(`${baseId}-${suffix}-question`)?.focus();
      });
    },
    [baseId],
  );

  const dictate = useDictate({
    workspaceId: ws?.workspace_id ?? workspaceId,
    onError: setDictateError,
    onTranscript: handleAskTranscript,
  });
  const [asOfDate, setAsOfDate] = useState("");
  const [latestDate, setLatestDate] = useState("");
  const [asking, setAsking] = useState(false);

  const [proofPaneOpen, setProofPaneOpen] = useState(false);
  const [fromHomeTransition, setFromHomeTransition] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [inspectorTab, setInspectorTab] = useState("proof");
  const [mobilePane, setMobilePane] = useState("chat");
  const [liveStatus, setLiveStatus] = useState("");
  const [chatWidthPct, setChatWidthPct] = useState(DEFAULT_SPLIT_PCT);
  const [isResizing, setIsResizing] = useState(false);

  // Hydration-safe read of saved split ratio after mount
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(SPLIT_STORAGE_KEY));
      if (
        Number.isFinite(saved) &&
        saved >= MIN_SPLIT_PCT &&
        saved <= MAX_SPLIT_PCT
      ) {
        setChatWidthPct(saved);
      }
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const persistSplitPct = useCallback((pct: number) => {
    try {
      localStorage.setItem(SPLIT_STORAGE_KEY, String(pct));
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const handleResizePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStateRef.current = {
        active: true,
        startX: e.clientX,
        startPct: chatWidthPct,
      };
      setIsResizing(true);
    },
    [chatWidthPct],
  );

  const handleResizePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!dragStateRef.current.active) return;
      const width = splitContainerRef.current?.clientWidth ?? 0;
      if (width <= 0) return;
      const deltaPct =
        ((e.clientX - dragStateRef.current.startX) / width) * 100;
      const next = clampSplitPct(
        dragStateRef.current.startPct + deltaPct,
        width,
      );
      setChatWidthPct(next);
    },
    [],
  );

  const handleResizePointerEnd = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!dragStateRef.current.active) return;
      dragStateRef.current.active = false;
      setIsResizing(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      persistSplitPct(chatWidthPct);
    },
    [chatWidthPct, persistSplitPct],
  );

  const resetSplitPct = useCallback(() => {
    const width = splitContainerRef.current?.clientWidth ?? 0;
    const next =
      width > 0 ? clampSplitPct(DEFAULT_SPLIT_PCT, width) : DEFAULT_SPLIT_PCT;
    setChatWidthPct(next);
    persistSplitPct(next);
  }, [persistSplitPct]);

  const handleResizeKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const width = splitContainerRef.current?.clientWidth ?? 0;
      const step = e.shiftKey ? 5 : 2;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        const next = clampSplitPct(chatWidthPct - step, width);
        setChatWidthPct(next);
        persistSplitPct(next);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        const next = clampSplitPct(chatWidthPct + step, width);
        setChatWidthPct(next);
        persistSplitPct(next);
      } else if (e.key === "Enter" || e.key === "0") {
        e.preventDefault();
        resetSplitPct();
      }
    },
    [chatWidthPct, persistSplitPct, resetSplitPct],
  );

  const scrollChatToBottom = useCallback((smooth = true) => {
    const behavior: ScrollBehavior = smooth ? "smooth" : "auto";
    for (const el of [chatScrollRef.current, mobileChatScrollRef.current]) {
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior });
      }
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoadingWs(true);
    setWsError(null);
    try {
      const [data, histRes] = await Promise.all([
        getWorkspace(workspaceId),
        getWorkspaceHistory(workspaceId).catch(() => ({
          workspace_id: workspaceId,
          turns: [],
        })),
      ]);
      setWs(data);
      const detected = detectLatestIsoDate(data);
      setLatestDate(detected);
      setAsOfDate((prev) => (prev ? prev : detected));
      if (histRes.turns.length > 0) {
        const restored: ChatTurn[] = histRes.turns.map((h) => ({
          id: h.id,
          question: h.question,
          mode: h.mode,
          asOfDate: h.as_of_date ?? null,
          response: h.response,
        }));
        setTurns((prev) => (prev.length === 0 ? restored : prev));
        setSelectedTurnId(
          (prev) => prev ?? restored[restored.length - 1]?.id ?? null,
        );
        requestAnimationFrame(() => scrollChatToBottom(false));
      }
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
  }, [scrollChatToBottom, workspaceId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const suggestions = useMemo(
    () => (ws ? buildSuggestedQuestions(ws, 4) : []),
    [ws],
  );
  const totalRows = useMemo(
    () => (ws?.meta.tables ?? []).reduce((sum, t) => sum + (t.rows ?? 0), 0),
    [ws],
  );

  const selectedTurnIndex = useMemo(
    () => turns.findIndex((t) => t.id === selectedTurnId),
    [selectedTurnId, turns],
  );
  const selectedTurn = selectedTurnIndex >= 0 ? turns[selectedTurnIndex] : null;

  const handleChatScroll = useCallback((el: HTMLDivElement) => {
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollToBottom(dist > 80);
  }, []);

  const handleOpenInPlayground = useCallback(
    (sql: string) => {
      savePlaygroundSqlHandoff(workspaceId, sql);
      router.push(`/workspaces/${encodeURIComponent(workspaceId)}/sql`);
    },
    [router, workspaceId],
  );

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

  const [clearingHistory, setClearingHistory] = useState(false);

  const handleClearHistory = useCallback(async () => {
    if (clearingHistory || asking) return;
    setClearingHistory(true);
    try {
      await clearWorkspaceHistory(workspaceId);
      setTurns([]);
      setSelectedTurnId(null);
      setProofPaneOpen(false);
      setMobilePane("chat");
      setLiveStatus("Đã bắt đầu cuộc chat mới.");
    } catch {
      setLiveStatus("Không thể xóa lịch sử hội thoại.");
    } finally {
      setClearingHistory(false);
    }
  }, [asking, clearingHistory, workspaceId]);

  // Single fixed PanelRight toggle button + Cuộc chat mới action.
  const panelToggleButton = (
    <div className="flex items-center gap-1.5">
      {turns.length > 0 && (
        <button
          type="button"
          disabled={asking || clearingHistory}
          onClick={() => void handleClearHistory()}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-ink-muted whitespace-nowrap transition-colors hover:bg-recessed/70 hover:text-ink disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCcw
            className="size-3.5"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">Cuộc chat mới</span>
        </button>
      )}
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-pressed={proofPaneOpen}
              aria-label={
                proofPaneOpen ? "Đóng bảng bằng chứng" : "Mở bảng bằng chứng"
              }
              onClick={() => setProofPaneOpen((prev) => !prev)}
              className={`hidden size-7 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors lg:inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                proofPaneOpen
                  ? "bg-recessed text-ink"
                  : "text-ink-muted hover:bg-recessed/70 hover:text-ink"
              }`}
            />
          }
        >
          <PanelRight className="size-4" strokeWidth={1.7} aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {proofPaneOpen ? "Đóng bảng bằng chứng" : "Mở bảng bằng chứng"}
        </TooltipContent>
      </Tooltip>
    </div>
  );

  if (loadingWs && !ws) {
    return (
      <div className="flex h-[calc(100dvh-3rem)] flex-col overflow-hidden bg-canvas lg:h-dvh">
        <WorkspaceTopbar
          workspaceId={workspaceId}
          activeView="ask"
          rightSlot={panelToggleButton}
        />
        <div className="flex flex-1 items-center justify-center gap-2 p-8 text-sm text-ink-muted">
          <Loader2
            className="size-4 animate-spin"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          Đang mở bàn hỏi đáp &amp; bằng chứng ({workspaceId})…
        </div>
      </div>
    );
  }

  if (wsError || !ws) {
    return (
      <div className="flex h-[calc(100dvh-3rem)] flex-col overflow-hidden bg-canvas lg:h-dvh">
        <WorkspaceTopbar
          workspaceId={workspaceId}
          activeView="ask"
          rightSlot={panelToggleButton}
        />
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
      </div>
    );
  }

  const renderMessageFeed = () =>
    turns.length === 0 ? (
      <div className="flex flex-1 flex-col items-center justify-center px-2 py-8 text-center">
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
              {/* User prompt bubble + optional standalone rewrite indicator */}
              <div className="flex flex-col items-end gap-1">
                <div className="max-w-[88%] rounded-2xl bg-recessed px-4 py-2.5 text-sm leading-relaxed text-ink">
                  {turn.question}
                </div>
                {resp?.resolved_question &&
                  resp.resolved_question.trim() !== turn.question.trim() && (
                    <p className="max-w-[88%] px-1 text-right text-[11px] leading-snug text-ink-muted">
                      Hiểu theo ngữ cảnh:{" "}
                      <span className="italic text-ink/80">
                        {resp.resolved_question}
                      </span>
                    </p>
                  )}
              </div>

              {/* SheetProof response: honest timeline + direct readable answer + compact Artifact card */}
              <div className="space-y-2.5">
                <AssistantTimeline turn={turn} defaultDate={latestDate} />

                {turn.error && (
                  <p className="rounded-lg border border-danger-border bg-danger-bg px-3.5 py-2.5 text-xs text-danger">
                    {turn.error}
                  </p>
                )}

                {resp && (
                  <ChatAnswerPreview
                    response={resp}
                    onOpenProof={() => {
                      setSelectedTurnId(turn.id);
                      setProofPaneOpen(true);
                      if (resp.status === "abstain")
                        setInspectorTab("consensus");
                      else setInspectorTab("proof");
                      setMobilePane("inspector");
                    }}
                  />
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
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border bg-surface px-3.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
                      <span className="truncate text-xs font-medium text-ink">
                        {formatArtifactLabel(
                          parseAnswer(
                            resp.answer,
                            inferAnswerTypeHint(resp),
                            resp.winning_proof,
                          ),
                        )}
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
                    {describeConsensus(resp).chatNotice}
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
        className="rounded-xl border border-hairline bg-surface shadow-[var(--shadow-composer)] transition-colors focus-within:border-ink/35"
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
          {dictate.state !== "idle" ? (
            <DictateWaveformBar dictate={dictate} />
          ) : (
            <>
              {/* Left: + Upload + workspace selector + compact calendar popover */}
              <div className="flex min-w-0 items-center gap-1.5">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label="Tải sổ mới"
                        onClick={openUpload}
                        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-subtle-border text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

                <div className="flex min-w-0 items-center gap-1 text-xs text-ink-muted">
                  <Database
                    className="size-3.5 shrink-0 text-verified"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <label
                    htmlFor={`${baseId}-${idSuffix}-ws`}
                    className="sr-only"
                  >
                    Chọn sổ dữ liệu
                  </label>
                  <select
                    id={`${baseId}-${idSuffix}-ws`}
                    value={ws.workspace_id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      if (nextId && nextId !== ws.workspace_id) {
                        router.push(
                          `/workspaces/${encodeURIComponent(nextId)}/ask`,
                        );
                      }
                    }}
                    className="max-w-[130px] cursor-pointer truncate bg-transparent pr-0.5 font-mono text-xs font-medium text-ink focus:outline-none"
                  >
                    {(workspaces.length > 0
                      ? workspaces
                      : [{ workspace_id: ws.workspace_id }]
                    ).map((item) => (
                      <option key={item.workspace_id} value={item.workspace_id}>
                        {item.workspace_id}
                      </option>
                    ))}
                  </select>
                </div>

                <Popover>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <PopoverTrigger
                          render={
                            <button
                              type="button"
                              aria-label={
                                asOfDate
                                  ? `Ngày chốt số liệu: ${formatShortIsoDate(asOfDate)}`
                                  : "Chọn ngày chốt số liệu"
                              }
                              className={`relative inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                asOfDate
                                  ? "text-ink-muted"
                                  : "text-ink-muted/80"
                              }`}
                            />
                          }
                        />
                      }
                    >
                      <Calendar
                        className="size-3.5 shrink-0"
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
                      {asOfDate && (
                        <span className="font-mono text-[11px] leading-none text-ink-muted tabular-nums">
                          {formatShortIsoDate(asOfDate)}
                        </span>
                      )}
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {asOfDate
                        ? `Chốt ${formatShortIsoDate(asOfDate)} (bấm để đổi)`
                        : "Ngày chốt số liệu"}
                    </TooltipContent>
                  </Tooltip>

                  <PopoverContent side="top" align="start" sideOffset={8}>
                    <div className="space-y-2.5">
                      <label
                        htmlFor={`${baseId}-${idSuffix}-date`}
                        className="block text-xs font-medium text-ink"
                      >
                        Ngày chốt số liệu (<code>as_of_date</code>)
                      </label>
                      <input
                        id={`${baseId}-${idSuffix}-date`}
                        type="date"
                        value={asOfDate}
                        onChange={(e) => setAsOfDate(e.target.value)}
                        className="h-8 w-full rounded-md border border-hairline bg-surface-subtle px-2 font-mono text-xs text-ink focus:border-verified focus:outline-none"
                      />
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        {latestDate ? (
                          <button
                            type="button"
                            onClick={() => setAsOfDate(latestDate)}
                            className="cursor-pointer font-medium text-verified hover:underline"
                          >
                            Mới nhất ({latestDate})
                          </button>
                        ) : (
                          <span />
                        )}
                        {asOfDate && (
                          <button
                            type="button"
                            onClick={() => setAsOfDate("")}
                            className="cursor-pointer text-ink-muted hover:text-ink"
                          >
                            Xóa lọc ngày
                          </button>
                        )}
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              {/* Right: Nhanh | Sâu toggle + Mic trigger + send arrow */}
              <div className="flex shrink-0 items-center gap-2">
                <fieldset className="inline-flex items-center rounded-md border border-subtle-border bg-recessed/70 p-0.5 text-xs">
                  <legend className="sr-only">Chế độ suy luận</legend>
                  <button
                    type="button"
                    aria-pressed={mode === "fast"}
                    onClick={() => setMode("fast")}
                    className={`cursor-pointer rounded px-2 py-0.5 font-medium whitespace-nowrap transition-colors ${
                      mode === "fast"
                        ? "bg-surface text-ink shadow-[var(--shadow-pill)]"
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
                        ? "bg-surface text-ink shadow-[var(--shadow-pill)]"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    Sâu
                  </button>
                </fieldset>

                <DictateMicTrigger
                  dictate={dictate}
                  workspaceId={ws.workspace_id}
                  disabled={asking}
                />

                <button
                  type="submit"
                  aria-label="Gửi câu hỏi"
                  disabled={asking || !question.trim()}
                  className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-recessed disabled:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {asking ? (
                    <Loader2
                      className="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <CornerDownLeft
                      className="size-3.5"
                      strokeWidth={1.9}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </form>

      {dictateError && (
        <p role="alert" className="mt-1 px-1 text-center text-xs text-danger">
          {dictateError}
        </p>
      )}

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
      onOpenInPlayground={handleOpenInPlayground}
    />
  );

  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col overflow-hidden bg-canvas lg:h-dvh">
      <output aria-live="polite" className="sr-only">
        {liveStatus}
      </output>

      <WorkspaceTopbar
        workspaceId={ws.workspace_id}
        activeView="ask"
        subtitle={`${formatNumber(totalRows)} dòng`}
        semantic={ws.semantic_layer}
        rightSlot={panelToggleButton}
      />

      {/* Desktop Claude Split View with accessible drag handle */}
      <div
        ref={splitContainerRef}
        className={`hidden min-h-0 flex-1 overflow-hidden lg:flex ${
          isResizing ? "select-none cursor-col-resize" : ""
        }`}
      >
        {/* Left Chat Column */}
        <section
          aria-label="Hội thoại hỏi đáp"
          style={proofPaneOpen ? { width: `${chatWidthPct}%` } : undefined}
          className={`relative flex min-h-0 flex-col bg-canvas ${
            proofPaneOpen ? "min-w-[340px] shrink-0" : "flex-1"
          }`}
        >
          <div className="relative flex min-h-0 w-full flex-1 flex-col">
            <div
              ref={chatScrollRef}
              onScroll={(e) => handleChatScroll(e.currentTarget)}
              className="chat-scrollbar min-h-0 w-full flex-1 overflow-y-auto px-5 py-5"
            >
              <div
                className={
                  proofPaneOpen
                    ? "flex min-h-full w-full flex-col"
                    : "mx-auto flex min-h-full w-full max-w-3xl flex-col"
                }
              >
                {renderMessageFeed()}
              </div>
            </div>

            {showScrollToBottom && (
              <div className="pointer-events-none absolute inset-x-0 bottom-[126px] z-10 flex justify-center px-4">
                <button
                  type="button"
                  aria-label="Cuộn xuống cuối hội thoại"
                  onClick={() => scrollChatToBottom(true)}
                  className="pointer-events-auto inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface text-ink-muted shadow-sm transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowDown className="size-4" aria-hidden="true" />
                </button>
              </div>
            )}

            <div
              className={
                proofPaneOpen
                  ? "w-full shrink-0"
                  : "mx-auto w-full max-w-3xl shrink-0"
              }
            >
              {renderComposer("desktop")}
            </div>
          </div>
        </section>

        {/* Resizable Vertical Separator */}
        {proofPaneOpen && (
          // biome-ignore lint/a11y/useSemanticElements: interactive focusable ARIA window splitter (cannot use void <hr>)
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Điều chỉnh chiều rộng khung hội thoại và bảng bằng chứng"
            aria-valuemin={MIN_SPLIT_PCT}
            aria-valuemax={MAX_SPLIT_PCT}
            aria-valuenow={Math.round(chatWidthPct)}
            title="Kéo để thay đổi kích thước · Nhấn đúp để đặt lại 44%"
            onPointerDown={handleResizePointerDown}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerEnd}
            onPointerCancel={handleResizePointerEnd}
            onDoubleClick={resetSplitPct}
            onKeyDown={handleResizeKeyDown}
            className="group relative z-10 -mx-1 flex w-2 shrink-0 cursor-col-resize items-stretch justify-center focus-visible:outline-none"
          >
            <span
              aria-hidden="true"
              className={`w-px transition-colors ${
                isResizing
                  ? "w-[2px] bg-verified/60"
                  : "bg-hairline group-hover:w-[2px] group-hover:bg-verified/35 group-focus-visible:w-[2px] group-focus-visible:bg-verified/60"
              }`}
            />
          </div>
        )}

        {/* Right Proof Pane (slides in smoothly from right when open) */}
        {proofPaneOpen && (
          <aside
            aria-label="Bảng bằng chứng SQL"
            className="sp-animate-pane-enter flex min-h-0 min-w-[340px] flex-1 flex-col bg-canvas/40"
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
              className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4"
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
