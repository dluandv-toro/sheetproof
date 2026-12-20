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
import { motion } from "motion/react";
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
import { EDITORIAL_EASE, EDITORIAL_FAST, EDITORIAL_SPRING } from "@/lib/motion";
import { savePlaygroundSqlHandoff } from "@/lib/sql-handoff";
import {
  buildSuggestedQuestions,
  detectLatestIsoDate,
  formatShortIsoDate,
} from "@/lib/suggestions";
import { formatTrapCopy } from "@/lib/traps";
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
          Insufficient data in this workspace to answer.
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
          Result table with{" "}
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
      return <p className="text-sm text-ink-muted">Empty list (0 items).</p>;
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
            … and {formatNumber(remaining)} more items (view full table in SQL
            Proof).
          </p>
        )}
      </div>
    );
  }

  if (parsed.kind === "number" || parsed.kind === "percent") {
    return (
      <p className="text-sm text-ink">
        Result:{" "}
        <span className="font-mono text-base font-semibold tabular-nums">
          {parsed.formatted}
        </span>
      </p>
    );
  }

  if (parsed.kind === "date") {
    return (
      <p className="text-sm text-ink">
        Result:{" "}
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
      <div className="flex items-center gap-2 text-xs">
        <span
          className="size-2 shrink-0 animate-pulse rounded-full bg-brand-accent motion-reduce:animate-none"
          aria-hidden="true"
        />
        <span className="sp-step-shimmer font-medium">
          {turn.mode === "thorough"
            ? "Running deep audit (8+4 DuckDB SQL streams & voting)…"
            : "Running independent DuckDB SQL streams & voting…"}
        </span>
      </div>
    );
  }

  if (!resp) return null;

  const consensus = describeConsensus(resp);
  const steps: string[] = [];

  if (resp.llm_calls_used > 0 || resp.vote_groups.length > 0) {
    const consensusText = consensus.timelineFragment
      ? ` · ${consensus.timelineFragment}`
      : "";
    const customDateText =
      resp.as_of_date && defaultDate && resp.as_of_date !== defaultDate
        ? ` · as of ${formatShortIsoDate(resp.as_of_date)}`
        : "";
    const callsLabel = resp.llm_calls_used === 1 ? "call" : "calls";
    steps.push(
      `Ran ${formatNumber(resp.llm_calls_used)} LLM ${callsLabel}${consensusText}${customDateText} · ${formatDurationMs(resp.elapsed_ms)}`,
    );
  }
  if (
    resp.winning_proof &&
    (resp.winning_proof.sql.trim().length > 0 ||
      resp.winning_proof.columns.length > 0)
  ) {
    const rowLabel =
      resp.winning_proof.total_rows_returned === 1 ? "row" : "rows";
    steps.push(
      `DuckDB executed SQL in ${formatDurationMs(resp.winning_proof.elapsed_ms)} · ${formatNumber(resp.winning_proof.total_rows_returned)} ${rowLabel}`,
    );
  }
  if (resp.applied_rules.length > 0) {
    const ruleLabel = resp.applied_rules.length === 1 ? "rule" : "rules";
    steps.push(
      `Applied ${formatNumber(resp.applied_rules.length)} rulebook ${ruleLabel}`,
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
  const { workspaces, openUpload, historyResetEvent } = useWorkspaceShell();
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
          : `Unable to open workspace ${workspaceId}.`,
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
          ? "Running independent DuckDB SQL streams and voting."
          : "Running deep audit across 8+4 SQL streams.",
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
            ? `Verified answer in ${formatDurationMs(resp.elapsed_ms)}.`
            : resp.status === "abstain"
              ? "No consensus reached across SQL streams."
              : "Received response from server.",
        );
        requestAnimationFrame(() => scrollChatToBottom(true));
      } catch (err) {
        const message =
          err instanceof ApiError
            ? err.detail
            : "Could not complete this question. Please try again.";
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, error: message } : t)),
        );
        setLiveStatus(`Query error: ${message}`);
      } finally {
        setAsking(false);
      }
    },
    [asOfDate, asking, mode, question, scrollChatToBottom, ws],
  );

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
      setLiveStatus("Started a new chat.");
    } catch {
      setLiveStatus("Unable to clear chat history.");
    } finally {
      setClearingHistory(false);
    }
  }, [asking, clearingHistory, workspaceId]);

  useEffect(() => {
    if (!historyResetEvent || historyResetEvent.workspaceId !== workspaceId) {
      return;
    }
    setTurns([]);
    setSelectedTurnId(null);
    setProofPaneOpen(false);
    setMobilePane("chat");
    setLiveStatus("Chat history cleared.");
  }, [historyResetEvent, workspaceId]);

  const panelToggleButton = (
    <div className="flex items-center gap-1.5">
      {turns.length > 0 && (
        <button
          type="button"
          disabled={asking || clearingHistory}
          onClick={() => void handleClearHistory()}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs text-ink-muted whitespace-nowrap transition-colors hover:bg-recessed/70 hover:text-ink disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCcw
            className="size-3.5"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">New chat</span>
        </button>
      )}
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-pressed={proofPaneOpen}
              aria-label={proofPaneOpen ? "Hide Proof Pane" : "Show Proof Pane"}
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
          {proofPaneOpen ? "Hide proof pane" : "Show proof pane"}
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
          Opening Q&amp;A workbench ({workspaceId})…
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
              Unable to open{" "}
              <code className="font-mono text-sm">{workspaceId}</code>
            </AlertTitle>
            <AlertDescription className="text-danger/90">
              {wsError ?? "No workspace data returned."}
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
            <h2 className="font-serif text-2xl font-normal tracking-[-0.015em] text-ink">
              Ask directly on{" "}
              <code className="font-mono text-xl font-medium text-brand-accent">
                {ws.workspace_id}
              </code>
            </h2>
            <p className="text-xs leading-relaxed text-ink-muted">
              Every answer executes real read-only SQL against DuckDB 2.0 and
              attaches a verifiable evidence table.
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
                  className="max-w-full cursor-pointer rounded-full border border-hairline bg-surface px-3.5 py-1.5 text-left text-xs text-ink-muted transition-colors hover:border-brand-accent/40 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            <motion.div
              key={turn.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={EDITORIAL_FAST}
              className="space-y-3"
            >
              {/* User prompt bubble + optional standalone rewrite indicator */}
              <div className="flex flex-col items-end gap-1">
                <div className="max-w-[88%] rounded-2xl bg-recessed px-4 py-2.5 text-sm leading-relaxed text-ink">
                  {turn.question}
                </div>
                {resp?.resolved_question &&
                  resp.resolved_question.trim() !== turn.question.trim() && (
                    <p className="max-w-[88%] px-1 text-right text-[11px] leading-snug text-ink-muted">
                      Interpreted in context:{" "}
                      <span className="italic text-ink/80">
                        {resp.resolved_question}
                      </span>
                    </p>
                  )}
              </div>

              {/* Assistant response */}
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
                        ? "border-verified/65 bg-verified-bg/25"
                        : "border-hairline hover:border-brand-accent/40"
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
                        Note: {formatTrapCopy(queryWarnings[0]).title}
                        {queryWarnings.length > 1
                          ? ` (+${formatNumber(queryWarnings.length - 1)} more)`
                          : ""}
                      </span>
                    </p>
                  )}
              </div>
            </motion.div>
          );
        })}
      </div>
    );

  const renderComposer = (idSuffix: string) => (
    <motion.div
      initial={fromHomeTransition ? { opacity: 0.75, y: -18 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, ease: EDITORIAL_EASE }}
      className="shrink-0 bg-canvas px-4 pt-2 pb-3"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAsk();
        }}
        className="rounded-2xl border border-hairline bg-surface shadow-[var(--shadow-composer)] transition-colors focus-within:border-brand-accent/45"
      >
        <label htmlFor={`${baseId}-${idSuffix}-question`} className="sr-only">
          Ask a question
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
          placeholder="Ask a follow-up in English or Vietnamese (Enter to send, Shift+Enter newline)…"
          className="w-full resize-none bg-transparent px-4 pt-3 pb-1 text-sm leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none disabled:opacity-60"
          disabled={asking}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-1 pb-2.5">
          {dictate.state !== "idle" ? (
            <DictateWaveformBar dictate={dictate} />
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-1.5">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label="New workspace"
                        onClick={openUpload}
                        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-subtle-border text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    }
                  >
                    <Plus
                      className="size-3.5"
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                  </TooltipTrigger>
                  <TooltipContent side="top">New workspace</TooltipContent>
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
                    Select workspace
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
                      : [
                          {
                            workspace_id: ws.workspace_id,
                            display_name: ws.display_name,
                          },
                        ]
                    ).map((item) => (
                      <option key={item.workspace_id} value={item.workspace_id}>
                        {item.display_name?.trim() || item.workspace_id}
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
                                  ? `As-of date: ${formatShortIsoDate(asOfDate)}`
                                  : "Pick as-of date"
                              }
                              className="relative inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                        ? `As of ${formatShortIsoDate(asOfDate)} (click to change)`
                        : "Set as-of date"}
                    </TooltipContent>
                  </Tooltip>

                  <PopoverContent side="top" align="start" sideOffset={8}>
                    <div className="space-y-2.5">
                      <label
                        htmlFor={`${baseId}-${idSuffix}-date`}
                        className="block text-xs font-medium text-ink"
                      >
                        As-of date (<code>as_of_date</code>)
                      </label>
                      <input
                        id={`${baseId}-${idSuffix}-date`}
                        type="date"
                        value={asOfDate}
                        onChange={(e) => setAsOfDate(e.target.value)}
                        className="h-8 w-full rounded-md border border-hairline bg-surface-subtle px-2 font-mono text-xs text-ink focus:border-brand-accent focus:outline-none"
                      />
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        {latestDate ? (
                          <button
                            type="button"
                            onClick={() => setAsOfDate(latestDate)}
                            className="cursor-pointer font-medium text-verified hover:underline"
                          >
                            Latest ({latestDate})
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
                            Clear date
                          </button>
                        )}
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <fieldset className="inline-flex items-center rounded-full border border-subtle-border bg-recessed/75 p-0.5 text-xs">
                  <legend className="sr-only">Inference mode</legend>
                  {(["fast", "thorough"] as const).map((m) => {
                    const active = mode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setMode(m)}
                        className={`relative cursor-pointer rounded-full px-2.5 py-0.5 font-medium whitespace-nowrap transition-colors ${
                          active ? "text-ink" : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId={`ask-mode-pill-${idSuffix}`}
                            transition={EDITORIAL_SPRING}
                            aria-hidden="true"
                            className="absolute inset-0 rounded-full bg-surface shadow-[var(--shadow-pill)]"
                          />
                        )}
                        <span className="relative z-10">
                          {m === "fast" ? "Fast" : "Deep"}
                        </span>
                      </button>
                    );
                  })}
                </fieldset>

                <DictateMicTrigger
                  dictate={dictate}
                  workspaceId={ws.workspace_id}
                  disabled={asking}
                />

                <button
                  type="submit"
                  aria-label="Send question"
                  disabled={asking || !question.trim()}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-recessed disabled:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
        Read-only DuckDB 2.0 · Every answer backed by SQL proof.
      </p>
    </motion.div>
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
        subtitle={`${formatNumber(totalRows)} rows`}
        semantic={ws.semantic_layer}
        rightSlot={panelToggleButton}
      />

      {/* Desktop Split View — strictly zero width transition during resize drag */}
      <div
        ref={splitContainerRef}
        className={`hidden min-h-0 flex-1 overflow-hidden lg:flex ${
          isResizing ? "select-none cursor-col-resize" : ""
        }`}
      >
        <section
          aria-label="Conversation"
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
              <div className="pointer-events-none absolute inset-x-0 bottom-[132px] z-10 flex justify-center px-4">
                <button
                  type="button"
                  aria-label="Scroll to latest message"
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

        {proofPaneOpen && (
          // biome-ignore lint/a11y/useSemanticElements: interactive focusable ARIA window splitter (cannot use void <hr>)
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize conversation and proof pane"
            aria-valuemin={MIN_SPLIT_PCT}
            aria-valuemax={MAX_SPLIT_PCT}
            aria-valuenow={Math.round(chatWidthPct)}
            title="Drag to resize · Double-click to reset to 44%"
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
                  ? "w-[2px] bg-brand-accent/70"
                  : "bg-hairline group-hover:w-[2px] group-hover:bg-brand-accent/40 group-focus-visible:w-[2px] group-focus-visible:bg-brand-accent/70"
              }`}
            />
          </div>
        )}

        {proofPaneOpen && (
          <motion.aside
            aria-label="SQL Proof pane"
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            transition={EDITORIAL_FAST}
            className="flex min-h-0 min-w-[340px] flex-1 flex-col bg-canvas/40"
          >
            {inspectorPane}
          </motion.aside>
        )}
      </div>

      {/* Mobile 2-tab switcher */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:hidden">
        <Tabs
          value={mobilePane}
          onValueChange={(next) => {
            if (typeof next === "string") setMobilePane(next);
          }}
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
              Chat
            </TabsTrigger>
            <TabsTrigger
              value="inspector"
              className="cursor-pointer gap-1.5 rounded-none py-2.5 text-xs font-medium text-ink-muted data-active:text-ink after:bottom-0"
            >
              <Scale className="size-3.5" aria-hidden="true" />
              Proof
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
