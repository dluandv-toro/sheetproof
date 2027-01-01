"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDown,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  CornerDownLeft,
  FileCode2,
  FileText,
  HelpCircle,
  Loader2,
  MessageSquareText,
  Plus,
  Scale,
  Square,
  SquarePen,
  Terminal,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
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
import { useExecutionAdapter } from "@/adapters/context";
import { ChatMiniTable } from "@/components/ask/chat-mini-table";
import {
  DictateMicTrigger,
  DictateWaveformBar,
  useDictate,
} from "@/components/ask/dictate-button";
import { ProofInspector } from "@/components/ask/proof-inspector";
import { useWorkspaceShell } from "@/components/layout/workspace-shell";
import { WorkspaceTopbar } from "@/components/layout/workspace-topbar";
import { PanelToggleIcon } from "@/components/shared/panel-toggle-icon";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { WorkspaceSwitcherDropdown } from "@/components/shared/workspace-switcher";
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
  formatChatTableSummary,
  inferAnswerTypeHint,
  parseAnswer,
} from "@/lib/answer";
import { ApiError, StreamAbortedError } from "@/lib/api";
import { formatDurationMs, formatNumber } from "@/lib/format";
import { EDITORIAL_EASE, EDITORIAL_FAST, EDITORIAL_SPRING } from "@/lib/motion";
import { useDefaultAskMode } from "@/lib/preferences";
import {
  queryKeys,
  useConversationMessagesQuery,
  useConversationsQuery,
  useWorkspaceDetailQuery,
} from "@/lib/queries";
import { savePlaygroundSqlHandoff } from "@/lib/sql-handoff";
import {
  buildSuggestedQuestions,
  detectLatestIsoDate,
  formatShortIsoDate,
} from "@/lib/suggestions";
import { formatTrapCopy } from "@/lib/traps";
import type {
  AskStreamEvent,
  ConversationMessage,
  ConversationMessagesResponse,
  InferenceMode,
  ProofResponse,
  WorkspaceDetail,
} from "@/lib/types";

interface StreamSampleEvent {
  wave: number;
  sampleIndex: number;
  repaired: boolean;
  ok: boolean;
  elapsedMs: number;
  error: string | null;
}

interface StreamProgressState {
  rewrittenQuestion?: string | null;
  currentWave?: number;
  waveTarget?: number;
  waveThinking?: boolean;
  samples: StreamSampleEvent[];
  interimConsensus?: {
    wave: number;
    earlyStop: boolean;
    validSamples: number;
    totalSamples: number;
    confidence: number;
  };
  cancelled?: boolean;
}

interface ChatTurn {
  id: string;
  question: string;
  mode: InferenceMode;
  asOfDate: string | null;
  response?: ProofResponse;
  error?: string;
  streamState?: StreamProgressState;
}

function messagesToTurns(
  messages: ConversationMessage[],
  fallbackMode: InferenceMode = "fast",
): ChatTurn[] {
  const turns: ChatTurn[] = [];
  let pendingUser: ConversationMessage | null = null;
  for (const m of messages) {
    if (m.role === "user") {
      pendingUser = m;
      continue;
    }
    const proof = m.proof ?? undefined;
    turns.push({
      id: proof?.question_id || m.id,
      question: pendingUser?.content || proof?.question || "",
      mode: m.mode || pendingUser?.mode || proof?.mode || fallbackMode,
      asOfDate:
        m.as_of_date ?? pendingUser?.as_of_date ?? proof?.as_of_date ?? null,
      response: proof,
    });
    pendingUser = null;
  }
  return turns;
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
    const seen = new Map<string, number>();
    const keyedItems = visible.map((item, pos) => {
      const count = (seen.get(item) ?? 0) + 1;
      seen.set(item, count);
      return {
        key: count === 1 ? item : `${item}#${count}`,
        pos: pos + 1,
        item,
      };
    });
    return (
      <div className="space-y-1.5 text-sm text-ink">
        <ol className="space-y-1">
          {keyedItems.map((entry) => (
            <li
              key={entry.key}
              className="flex items-baseline gap-2 leading-snug"
            >
              <span className="w-4 shrink-0 text-right font-mono text-xs text-ink-muted tabular-nums">
                {entry.pos}.
              </span>
              <span className="min-w-0 wrap-break-word">{entry.item}</span>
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
      <p className="font-sans text-2xl font-semibold tracking-[-0.02em] text-ink tabular-nums wrap-break-word">
        {parsed.formatted}
      </p>
    );
  }

  if (parsed.kind === "date") {
    return (
      <p className="font-sans text-xl font-semibold tracking-[-0.015em] text-ink tabular-nums">
        {parsed.formatted}
      </p>
    );
  }

  if (parsed.kind === "boolean") {
    return (
      <p className="font-sans text-xl font-semibold text-ink">
        {parsed.formatted}
      </p>
    );
  }

  if (parsed.formatted.length <= 60) {
    return (
      <p className="font-sans text-lg font-semibold tracking-[-0.015em] text-ink wrap-break-word">
        {parsed.formatted}
      </p>
    );
  }

  return <p className="text-sm leading-relaxed text-ink">{parsed.formatted}</p>;
}

function getCopyableAnswerText(response: ProofResponse): string {
  const parsed = parseAnswer(
    response.answer,
    inferAnswerTypeHint(response),
    response.winning_proof,
  );
  if (parsed.kind === "null") return "";
  if (parsed.kind === "list") return parsed.items.join("\n");
  if (parsed.kind === "table") {
    const header = parsed.columns.join("\t");
    const body = parsed.rows
      .map((r) =>
        r
          .map((v) => (v === null || v === undefined ? "" : String(v)))
          .join("\t"),
      )
      .join("\n");
    return header ? `${header}\n${body}` : body;
  }
  return parsed.formatted;
}

function TurnCopyButton({ response }: { response: ProofResponse }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const text = getCopyableAnswerText(response);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  if (!getCopyableAnswerText(response)) return null;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label={copied ? "Copied answer" : "Copy answer"}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        {copied ? (
          <Check className="size-3.5 text-verified" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
        )}
      </TooltipTrigger>
      <TooltipContent side="top">
        {copied ? "Copied" : "Copy answer"}
      </TooltipContent>
    </Tooltip>
  );
}

function AssistantTimeline({
  turn,
  defaultDate,
}: {
  turn: ChatTurn;
  defaultDate?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const resp = turn.response;
  const st = turn.streamState;

  if (!resp && !turn.error) {
    if (st?.cancelled) {
      return (
        <div className="space-y-1.5 border-l border-subtle-border pl-3 text-[11px] leading-snug text-ink-muted">
          <p className="flex items-center gap-1.5 text-warning">
            <Square
              className="size-2.5 shrink-0 fill-current"
              aria-hidden="true"
            />
            <span>Stopped before completion.</span>
          </p>
          {st.samples.map((s) => (
            <div
              key={`${s.wave}-${s.sampleIndex}-${s.repaired ? "r" : "i"}`}
              className="flex items-center gap-1.5 tabular-nums"
            >
              {s.ok ? (
                <Check
                  className="size-3 shrink-0 text-verified/80"
                  aria-hidden="true"
                />
              ) : (
                <X
                  className="size-3 shrink-0 text-danger/80"
                  aria-hidden="true"
                />
              )}
              <span>
                Wave {s.wave} sample #{s.sampleIndex + 1}
                {s.repaired ? " (repair)" : ""} ·{" "}
                {s.ok ? `${formatDurationMs(s.elapsedMs)} · OK` : "error"}
              </span>
            </div>
          ))}
        </div>
      );
    }

    const activeLabel = st?.currentWave
      ? st.waveThinking
        ? `Wave ${st.currentWave} · escalating to deep thinking (${st.waveTarget ?? 2} streams)…`
        : `Wave ${st.currentWave} · running ${st.waveTarget ?? 2} SQL streams…`
      : turn.mode === "thorough"
        ? "Running deep audit (8+4 DuckDB SQL streams & voting)…"
        : "Connecting to DuckDB verification stream…";

    return (
      <div className="space-y-1.5 border-l border-subtle-border pl-3 text-[11px] leading-snug text-ink-muted">
        {st?.rewrittenQuestion && (
          <div className="flex items-start gap-1.5">
            <Check
              className="mt-0.5 size-3 shrink-0 text-verified/80"
              strokeWidth={2}
              aria-hidden="true"
            />
            <span>Rewrote follow-up: {st.rewrittenQuestion}</span>
          </div>
        )}
        {st?.samples.map((s) => (
          <div
            key={`${s.wave}-${s.sampleIndex}-${s.repaired ? "r" : "i"}`}
            className="flex items-start gap-1.5 tabular-nums"
          >
            {s.ok ? (
              <Check
                className="mt-0.5 size-3 shrink-0 text-verified/80"
                strokeWidth={2}
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                className="mt-0.5 size-3 shrink-0 text-warning"
                strokeWidth={2}
                aria-hidden="true"
              />
            )}
            <span>
              Wave {s.wave} sample #{s.sampleIndex + 1}
              {s.repaired ? " (repair)" : ""} ·{" "}
              {s.ok
                ? `${formatDurationMs(s.elapsedMs)} · OK`
                : `error${s.error ? `: ${s.error.slice(0, 60)}` : ""}`}
            </span>
          </div>
        ))}
        {st?.interimConsensus && (
          <div className="flex items-start gap-1.5 tabular-nums">
            <Check
              className="mt-0.5 size-3 shrink-0 text-verified/80"
              strokeWidth={2}
              aria-hidden="true"
            />
            <span>
              Wave {st.interimConsensus.wave} consensus:{" "}
              {st.interimConsensus.validSamples}/
              {st.interimConsensus.totalSamples}
              {st.interimConsensus.earlyStop
                ? " (early stop)"
                : " · escalating to Wave 2"}
            </span>
          </div>
        )}
        <div className="flex items-center gap-2 text-xs">
          <span
            className="size-2 shrink-0 animate-pulse rounded-full bg-brand-accent motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span className="sp-step-shimmer font-medium">{activeLabel}</span>
        </div>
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

  const iconTone =
    resp.status === "answered"
      ? "text-verified"
      : resp.status === "abstain"
        ? "text-warning"
        : resp.status === "unanswerable"
          ? "text-info"
          : "text-danger";

  const PillIcon =
    resp.status === "answered"
      ? CheckCircle2
      : resp.status === "abstain"
        ? Scale
        : resp.status === "unanswerable"
          ? HelpCircle
          : AlertTriangle;

  const pillLabel =
    resp.status === "answered"
      ? `Verified${consensus.timelineFragment ? ` · ${consensus.timelineFragment}` : ""} · ${formatDurationMs(resp.elapsed_ms)}`
      : resp.status === "abstain"
        ? `${consensus.bannerTitle || "No consensus"} · ${formatDurationMs(resp.elapsed_ms)}`
        : resp.status === "unanswerable"
          ? `Insufficient data · ${formatDurationMs(resp.elapsed_ms)}`
          : `Query failed · ${formatDurationMs(resp.elapsed_ms)}`;

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded py-0.5 text-[11.5px] text-ink-muted tabular-nums transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <PillIcon
          className={`size-3 shrink-0 ${iconTone}`}
          strokeWidth={1.9}
          aria-hidden="true"
        />
        <span className="truncate">{pillLabel}</span>
        <ChevronDown
          className={`size-3 shrink-0 opacity-65 transition-transform duration-150 ${
            expanded ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.ul
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
            className="space-y-1 overflow-hidden border-l border-subtle-border pl-3 text-[11px] leading-snug text-ink-muted"
          >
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
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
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
  const adapter = useExecutionAdapter();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as {
    q?: string;
    mode?: InferenceMode;
    from?: string;
    c?: string;
    new?: string;
  };
  const {
    workspaces,
    openUpload,
    historyResetEvent,
    newChatEvent,
    deletedConversationEvent,
  } = useWorkspaceShell();
  const { defaultMode } = useDefaultAskMode();
  const userChangedModeRef = useRef(false);
  const baseId = useId();
  const isComposingRef = useRef(false);
  const didAutoAskRef = useRef(false);
  const didInitThreadRef = useRef(false);
  const hydratedKeyRef = useRef<string | null>(null);
  const lastNewChatSeqRef = useRef(0);
  const lastDeletedSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const mobileChatScrollRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startPct: number;
  }>({ active: false, startX: 0, startPct: DEFAULT_SPLIT_PCT });

  const wsQuery = useWorkspaceDetailQuery(workspaceId);
  const convsQuery = useConversationsQuery(workspaceId);
  const ws = wsQuery.data ?? null;
  const loadingWs = wsQuery.isPending;
  const wsError = wsQuery.error
    ? wsQuery.error instanceof ApiError
      ? wsQuery.error.detail
      : `Unable to open workspace ${workspaceId}.`
    : null;
  const conversations = convsQuery.data ?? [];

  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(search.new === "1" ? null : (search.c ?? null));
  const [isDraftThread, setIsDraftThread] = useState(
    search.new === "1" || Boolean(search.q && !search.c),
  );

  const messagesQuery = useConversationMessagesQuery(activeConversationId, {
    enabled: Boolean(activeConversationId) && !isDraftThread,
  });

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [dictateError, setDictateError] = useState<string | null>(null);
  const [mode, setMode] = useState<InferenceMode>(
    search.mode === "thorough" ? "thorough" : "fast",
  );

  useEffect(() => {
    if (!userChangedModeRef.current && !search.mode) {
      setMode(defaultMode);
    }
  }, [defaultMode, search.mode]);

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

  useEffect(() => {
    if (!ws) return;
    const detected = detectLatestIsoDate(ws);
    setLatestDate(detected);
    setAsOfDate((prev) => (prev ? prev : detected));
  }, [ws]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Single source of truth for thread selection from URL (?new=1, ?c=, or default first thread)
  useEffect(() => {
    if (search.new === "1") {
      if (asking) abortControllerRef.current?.abort();
      didInitThreadRef.current = true;
      hydratedKeyRef.current = null;
      setActiveConversationId(null);
      setIsDraftThread(true);
      setTurns([]);
      setSelectedTurnId(null);
      setProofPaneOpen(false);
      setMobilePane("chat");
      void navigate({
        to: "/workspaces/$workspaceId/ask",
        params: { workspaceId },
        search: {},
        replace: true,
      });
      return;
    }

    if (search.c) {
      didInitThreadRef.current = true;
      if (search.c !== activeConversationId) {
        if (asking) abortControllerRef.current?.abort();
        hydratedKeyRef.current = null;
        setActiveConversationId(search.c);
        setIsDraftThread(false);
        setMobilePane("chat");
      }
      return;
    }

    if (didInitThreadRef.current || convsQuery.isPending) return;
    if (search.q) {
      didInitThreadRef.current = true;
      return;
    }
    didInitThreadRef.current = true;
    const targetConvId = conversations[0]?.id ?? null;
    if (!targetConvId) return;
    hydratedKeyRef.current = null;
    setActiveConversationId(targetConvId);
    setIsDraftThread(false);
  }, [
    activeConversationId,
    asking,
    conversations,
    convsQuery.isPending,
    navigate,
    search.c,
    search.new,
    search.q,
    workspaceId,
  ]);

  // Hydrate turns from TanStack Query cache (single deduplicated GET /messages request)
  useEffect(() => {
    if (asking || isDraftThread || !activeConversationId) return;
    const data = messagesQuery.data;
    if (!data || data.conversation.id !== activeConversationId) return;
    const key = `${activeConversationId}:${messagesQuery.dataUpdatedAt}`;
    if (hydratedKeyRef.current === key) return;
    hydratedKeyRef.current = key;
    const restored = messagesToTurns(data.messages, mode);
    setTurns(restored);
    setSelectedTurnId(restored[restored.length - 1]?.id ?? null);
    if (restored.length > 0) {
      requestAnimationFrame(() => scrollChatToBottom(false));
    }
  }, [
    activeConversationId,
    asking,
    isDraftThread,
    messagesQuery.data,
    messagesQuery.dataUpdatedAt,
    mode,
    scrollChatToBottom,
  ]);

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
      void navigate({
        to: "/workspaces/$workspaceId/sql",
        params: { workspaceId },
      });
    },
    [navigate, workspaceId],
  );

  const handleStop = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleAsk = useCallback(
    async (
      overrideQuestion?: string,
      overrideMode?: InferenceMode,
      targetWs?: WorkspaceDetail,
      overrideAsOfDate?: string,
      forceNewThread?: boolean,
    ) => {
      const activeWs = targetWs ?? ws;
      const q = (overrideQuestion ?? question).trim();
      const useMode = overrideMode ?? mode;
      const useDate = (overrideAsOfDate ?? asOfDate).trim() || null;
      if (!q || asking || !activeWs) return;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const turnId = `t_${Date.now()}`;
      const newTurn: ChatTurn = {
        id: turnId,
        question: q,
        mode: useMode,
        asOfDate: useDate,
        streamState: { samples: [] },
      };

      setTurns((prev) => [...prev, newTurn]);
      setSelectedTurnId(turnId);
      setProofPaneOpen(true);
      if (overrideQuestion === undefined) setQuestion("");
      setAsking(true);
      setLiveStatus(
        useMode === "fast"
          ? "Streaming independent DuckDB SQL verification."
          : "Streaming deep audit across 8+4 SQL streams.",
      );
      requestAnimationFrame(() => scrollChatToBottom(true));

      let targetConvId = forceNewThread ? null : activeConversationId;
      try {
        if (
          !targetConvId &&
          (isDraftThread || forceNewThread || conversations.length > 0)
        ) {
          const created = await adapter.createConversation(
            activeWs.workspace_id,
          );
          targetConvId = created.id;
          // Seed fresh messages cache so switching activeConversationId triggers 0 redundant GETs
          queryClient.setQueryData<ConversationMessagesResponse>(
            queryKeys.messages(created.id, adapter.mode),
            { conversation: created, messages: [] },
          );
          hydratedKeyRef.current = null;
          setActiveConversationId(created.id);
          setIsDraftThread(false);
          void navigate({
            to: "/workspaces/$workspaceId/ask",
            params: { workspaceId: activeWs.workspace_id },
            search: { c: created.id },
            replace: true,
          });
          void queryClient.invalidateQueries({
            queryKey: queryKeys.conversations(
              activeWs.workspace_id,
              adapter.mode,
            ),
          });
        }

        const handleStreamEvent = (ev: AskStreamEvent) => {
          setTurns((prev) =>
            prev.map((t) => {
              if (t.id !== turnId) return t;
              const prevSt: StreamProgressState = t.streamState ?? {
                samples: [],
              };
              switch (ev.event) {
                case "rewrite":
                  return {
                    ...t,
                    streamState: {
                      ...prevSt,
                      rewrittenQuestion: ev.data.rewritten
                        ? ev.data.resolved_question
                        : null,
                    },
                  };
                case "wave_start":
                  return {
                    ...t,
                    streamState: {
                      ...prevSt,
                      currentWave: ev.data.wave,
                      waveTarget: ev.data.target_samples,
                      waveThinking: ev.data.thinking,
                    },
                  };
                case "sample_done":
                  return {
                    ...t,
                    streamState: {
                      ...prevSt,
                      samples: [
                        ...prevSt.samples,
                        {
                          wave: ev.data.wave,
                          sampleIndex: ev.data.sample_index,
                          repaired: ev.data.repaired,
                          ok: ev.data.ok,
                          elapsedMs: ev.data.elapsed_ms,
                          error: ev.data.error,
                        },
                      ],
                    },
                  };
                case "vote_update":
                  return {
                    ...t,
                    streamState: {
                      ...prevSt,
                      interimConsensus: {
                        wave: ev.data.wave,
                        earlyStop: ev.data.early_stop,
                        validSamples: ev.data.valid_samples,
                        totalSamples: ev.data.total_samples,
                        confidence: ev.data.confidence,
                      },
                    },
                  };
                case "final":
                  return { ...t, response: ev.data };
                case "error":
                  return { ...t, error: ev.data.detail };
                default:
                  return t;
              }
            }),
          );
          if (ev.event === "wave_start") {
            setLiveStatus(
              `Wave ${ev.data.wave}: running ${ev.data.target_samples} SQL streams.`,
            );
          } else if (ev.event === "vote_update") {
            setLiveStatus(
              `Wave ${ev.data.wave} consensus: ${ev.data.valid_samples}/${ev.data.total_samples}.`,
            );
          }
          requestAnimationFrame(() => scrollChatToBottom(true));
        };

        const resp = await adapter.askStream(
          activeWs.workspace_id,
          {
            question: q,
            mode: useMode,
            as_of_date: useDate,
            conversation_id: targetConvId,
          },
          {
            signal: controller.signal,
            onConversationId: (convId) => {
              if (!targetConvId) {
                targetConvId = convId;
                queryClient.setQueryData<ConversationMessagesResponse>(
                  queryKeys.messages(convId, adapter.mode),
                  (prev) =>
                    prev ?? {
                      conversation: {
                        id: convId,
                        workspace_id: activeWs.workspace_id,
                        title: q.slice(0, 60),
                        is_default: false,
                        created_at: new Date().toISOString(),
                        updated_at: new Date().toISOString(),
                      },
                      messages: [],
                    },
                );
                hydratedKeyRef.current = null;
                setActiveConversationId(convId);
                setIsDraftThread(false);
                void navigate({
                  to: "/workspaces/$workspaceId/ask",
                  params: { workspaceId: activeWs.workspace_id },
                  search: { c: convId },
                  replace: true,
                });
              }
            },
            onEvent: handleStreamEvent,
          },
        );

        if (resp) {
          setTurns((prev) =>
            prev.map((t) => (t.id === turnId ? { ...t, response: resp } : t)),
          );
          if (targetConvId) {
            const nowIso = new Date().toISOString();
            const convIdForCache = targetConvId;
            queryClient.setQueryData<ConversationMessagesResponse>(
              queryKeys.messages(convIdForCache, adapter.mode),
              (prev) => {
                const baseConv = prev?.conversation ?? {
                  id: convIdForCache,
                  workspace_id: activeWs.workspace_id,
                  title: q.slice(0, 60),
                  is_default: false,
                  created_at: nowIso,
                  updated_at: nowIso,
                };
                const existing = prev?.messages ?? [];
                const nextSeq = existing.length + 1;
                const userMsg: ConversationMessage = {
                  id: `${turnId}_u`,
                  conversation_id: convIdForCache,
                  workspace_id: activeWs.workspace_id,
                  seq: nextSeq,
                  role: "user",
                  content: q,
                  resolved_question: resp.resolved_question ?? null,
                  mode: useMode,
                  as_of_date: useDate,
                  proof: null,
                  created_at: nowIso,
                };
                const assistantMsg: ConversationMessage = {
                  id: `${turnId}_a`,
                  conversation_id: convIdForCache,
                  workspace_id: activeWs.workspace_id,
                  seq: nextSeq + 1,
                  role: "assistant",
                  content: "",
                  resolved_question: resp.resolved_question ?? null,
                  mode: useMode,
                  as_of_date: useDate,
                  proof: resp,
                  created_at: nowIso,
                };
                return {
                  conversation: {
                    ...baseConv,
                    title: baseConv.title?.trim() || q.slice(0, 60),
                    message_count: nextSeq + 1,
                    updated_at: nowIso,
                  },
                  messages: [...existing, userMsg, assistantMsg],
                };
              },
            );
            const updatedState = queryClient.getQueryState(
              queryKeys.messages(convIdForCache, adapter.mode),
            );
            hydratedKeyRef.current = `${convIdForCache}:${updatedState?.dataUpdatedAt ?? 0}`;
          }
          setInspectorTab(resp.status === "abstain" ? "consensus" : "proof");
          setLiveStatus(
            resp.status === "answered"
              ? `Verified answer in ${formatDurationMs(resp.elapsed_ms)}.`
              : resp.status === "abstain"
                ? "No consensus reached across SQL streams."
                : "Received response from server.",
          );
        }
        void queryClient.invalidateQueries({
          queryKey: queryKeys.conversations(
            activeWs.workspace_id,
            adapter.mode,
          ),
        });
        requestAnimationFrame(() => scrollChatToBottom(true));
      } catch (err) {
        if (err instanceof StreamAbortedError) {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? {
                    ...t,
                    streamState: {
                      ...(t.streamState ?? { samples: [] }),
                      cancelled: true,
                    },
                  }
                : t,
            ),
          );
          setLiveStatus("Verification stopped.");
          return;
        }
        const message =
          err instanceof ApiError
            ? err.detail
            : "Could not complete this question. Please try again.";
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, error: message } : t)),
        );
        setLiveStatus(`Query error: ${message}`);
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setAsking(false);
      }
    },
    [
      activeConversationId,
      adapter,
      asOfDate,
      asking,
      conversations.length,
      isDraftThread,
      mode,
      navigate,
      queryClient,
      question,
      scrollChatToBottom,
      ws,
    ],
  );

  useEffect(() => {
    if (!ws || didAutoAskRef.current) return;
    const rawQ = search.q;
    const isFromHome = search.from === "home";
    if (!rawQ?.trim()) return;
    didAutoAskRef.current = true;
    didInitThreadRef.current = true;
    if (isFromHome) setFromHomeTransition(true);
    const validMode: InferenceMode =
      search.mode === "thorough" ? "thorough" : "fast";
    setMode(validMode);
    const initialDate = asOfDate || detectLatestIsoDate(ws);
    void navigate({
      to: "/workspaces/$workspaceId/ask",
      params: { workspaceId: ws.workspace_id },
      search: {},
      replace: true,
    });
    void handleAsk(
      rawQ.trim(),
      validMode,
      ws,
      initialDate,
      isFromHome && !search.c,
    );
  }, [
    asOfDate,
    handleAsk,
    navigate,
    search.c,
    search.from,
    search.mode,
    search.q,
    ws,
  ]);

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

  const handleNewChat = useCallback(() => {
    if (asking) abortControllerRef.current?.abort();
    hydratedKeyRef.current = null;
    setActiveConversationId(null);
    setIsDraftThread(true);
    setTurns([]);
    setSelectedTurnId(null);
    setProofPaneOpen(false);
    setMobilePane("chat");
    void navigate({
      to: "/workspaces/$workspaceId/ask",
      params: { workspaceId },
      search: {},
      replace: true,
    });
    setLiveStatus("Started a new thread.");
  }, [asking, navigate, workspaceId]);

  useEffect(() => {
    if (
      !newChatEvent ||
      newChatEvent.workspaceId !== workspaceId ||
      newChatEvent.seq === lastNewChatSeqRef.current
    ) {
      return;
    }
    lastNewChatSeqRef.current = newChatEvent.seq;
    handleNewChat();
  }, [handleNewChat, newChatEvent, workspaceId]);

  useEffect(() => {
    if (
      !deletedConversationEvent ||
      deletedConversationEvent.workspaceId !== workspaceId ||
      deletedConversationEvent.seq === lastDeletedSeqRef.current
    ) {
      return;
    }
    lastDeletedSeqRef.current = deletedConversationEvent.seq;
    if (deletedConversationEvent.conversationId === activeConversationId) {
      handleNewChat();
    }
  }, [
    activeConversationId,
    deletedConversationEvent,
    handleNewChat,
    workspaceId,
  ]);

  useEffect(() => {
    if (!historyResetEvent || historyResetEvent.workspaceId !== workspaceId) {
      return;
    }
    const activeConv = conversations.find((c) => c.id === activeConversationId);
    if (!activeConversationId || activeConv?.is_default) {
      setTurns([]);
      setSelectedTurnId(null);
      setProofPaneOpen(false);
      setMobilePane("chat");
    }
    void queryClient.invalidateQueries({
      queryKey: queryKeys.conversations(workspaceId, adapter.mode),
    });
    setLiveStatus("Chat history cleared.");
  }, [
    activeConversationId,
    adapter.mode,
    conversations,
    historyResetEvent,
    queryClient,
    workspaceId,
  ]);

  const panelToggleButton = (
    <div className="flex items-center gap-1.5">
      {(turns.length > 0 || activeConversationId !== null) && (
        <button
          type="button"
          onClick={handleNewChat}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs text-ink-muted whitespace-nowrap transition-colors hover:bg-recessed/70 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SquarePen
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
              className={`group/panel hidden size-7 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors lg:inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                proofPaneOpen
                  ? "bg-recessed text-ink"
                  : "text-ink-muted hover:bg-recessed/70 hover:text-ink"
              }`}
            />
          }
        >
          <PanelToggleIcon side="right" open={proofPaneOpen} />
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
        {turns.map((turn, turnIdx) => {
          const isSelected = turn.id === selectedTurnId;
          const isLatest = turnIdx === turns.length - 1;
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
              className="group/turn space-y-3"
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

                {resp &&
                  (() => {
                    const parsedResp = parseAnswer(
                      resp.answer,
                      inferAnswerTypeHint(resp),
                      resp.winning_proof,
                    );
                    const proofLabel =
                      resp.status === "abstain"
                        ? "Compare SQL runs"
                        : parsedResp.kind === "table"
                          ? `SQL Proof · ${formatNumber(parsedResp.rowCount)} ${parsedResp.rowCount === 1 ? "row" : "rows"}`
                          : parsedResp.kind === "list"
                            ? `SQL Proof · ${formatNumber(parsedResp.totalItems)} ${parsedResp.totalItems === 1 ? "item" : "items"}`
                            : "SQL Proof";
                    const hasSql = Boolean(resp.winning_proof?.sql?.trim());
                    const isQuiet = !isLatest && !(isSelected && proofPaneOpen);
                    return (
                      <div
                        className={`flex flex-wrap items-center gap-1 pt-0.5 transition-opacity ${
                          isQuiet
                            ? "opacity-65 group-hover/turn:opacity-100 group-focus-within/turn:opacity-100"
                            : "opacity-100"
                        }`}
                      >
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
                          className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            isSelected && proofPaneOpen
                              ? "bg-warm-tint/85 font-medium text-brand-accent"
                              : "text-ink-muted hover:bg-recessed hover:text-ink"
                          }`}
                        >
                          <FileCode2
                            className="size-3.5 shrink-0"
                            strokeWidth={1.7}
                            aria-hidden="true"
                          />
                          <span>{proofLabel}</span>
                        </button>

                        <TurnCopyButton response={resp} />

                        {hasSql && (
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenInPlayground(
                                resp.winning_proof?.sql ?? "",
                              )
                            }
                            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Terminal
                              className="size-3"
                              strokeWidth={1.7}
                              aria-hidden="true"
                            />
                            <span>Open in SQL</span>
                          </button>
                        )}

                        {resp.applied_rules.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTurnId(turn.id);
                              setProofPaneOpen(true);
                              setInspectorTab("consensus");
                              setMobilePane("inspector");
                            }}
                            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-info transition-colors hover:bg-info-bg/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <FileText
                              className="size-3"
                              strokeWidth={1.7}
                              aria-hidden="true"
                            />
                            <span className="tabular-nums">
                              {formatNumber(resp.applied_rules.length)}{" "}
                              {resp.applied_rules.length === 1
                                ? "rule"
                                : "rules"}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })()}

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

  const renderComposer = (idSuffix: string, innerWidthClass: string) => (
    <motion.div
      initial={fromHomeTransition ? { opacity: 0.75, y: -18 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, ease: EDITORIAL_EASE }}
      className="pointer-events-none sticky bottom-0 z-10 mt-auto w-full bg-linear-to-t from-canvas from-45% via-canvas/80 via-75% to-transparent pt-8 pb-3"
    >
      <div className={innerWidthClass}>
        {showScrollToBottom && (
          <div className="mb-2.5 flex justify-center">
            <button
              type="button"
              aria-label="Scroll to latest message"
              onClick={() => scrollChatToBottom(true)}
              className="pointer-events-auto inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface-elevated/95 text-ink-muted shadow-(--shadow-popover) transition-colors hover:bg-recessed hover:text-ink supports-backdrop-filter:backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowDown className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk();
          }}
          className="pointer-events-auto rounded-2xl border border-hairline bg-surface/92 shadow-(--shadow-composer) transition-colors focus-within:border-brand-accent/45 supports-backdrop-filter:backdrop-blur-md dark:bg-surface/90 dark:ring-1 dark:ring-white/6"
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
            placeholder="Ask a follow-up in English or Vietnamese…"
            className="w-full resize-none bg-transparent px-4 pt-3 pb-1 text-sm leading-relaxed text-ink placeholder:text-ink-subtle focus:outline-none disabled:opacity-60"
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
                          onClick={() => openUpload()}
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

                  <WorkspaceSwitcherDropdown
                    triggerId={`${baseId}-${idSuffix}-ws`}
                    workspaces={
                      workspaces.length > 0
                        ? workspaces
                        : [
                            {
                              workspace_id: ws.workspace_id,
                              display_name: ws.display_name,
                            },
                          ]
                    }
                    value={ws.workspace_id}
                    compact
                    side="top"
                    onChange={(nextId) => {
                      if (nextId && nextId !== ws.workspace_id) {
                        void navigate({
                          to: "/workspaces/$workspaceId/ask",
                          params: { workspaceId: nextId },
                        });
                      }
                    }}
                    onNewWorkspace={() => openUpload()}
                  />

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
                      <div className="space-y-2">
                        <label
                          htmlFor={`${baseId}-${idSuffix}-date`}
                          className="block text-xs font-medium text-ink"
                        >
                          As-of date
                        </label>
                        <p className="text-[11px] leading-snug text-ink-muted">
                          Anchors relative dates like &ldquo;last month&rdquo;.
                        </p>
                        <input
                          id={`${baseId}-${idSuffix}-date`}
                          type="date"
                          value={asOfDate}
                          onChange={(e) => setAsOfDate(e.target.value)}
                          className="h-8 w-full rounded-lg border border-hairline bg-surface-subtle px-2.5 font-mono text-xs text-ink transition-colors focus:border-brand-accent/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ring/20"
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
                  <SegmentedControl<InferenceMode>
                    legend="Inference mode"
                    variant="pill"
                    size="xs"
                    layoutId={`ask-mode-pill-${idSuffix}`}
                    value={mode}
                    onChange={(next) => {
                      userChangedModeRef.current = true;
                      setMode(next);
                    }}
                    options={[
                      { value: "fast", label: "Fast" },
                      { value: "thorough", label: "Deep" },
                    ]}
                  />

                  <DictateMicTrigger
                    dictate={dictate}
                    workspaceId={ws.workspace_id}
                    disabled={asking}
                  />

                  {asking ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            aria-label="Stop verification"
                            onClick={handleStop}
                            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-danger text-danger-fg transition-colors hover:bg-danger/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        }
                      >
                        <Square
                          className="size-3 fill-current"
                          aria-hidden="true"
                        />
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        Stop verification
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <button
                            type="submit"
                            aria-label="Send question"
                            disabled={!question.trim()}
                            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-cta text-cta-fg transition-colors hover:bg-cta/90 disabled:cursor-not-allowed disabled:bg-recessed disabled:text-ink-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        }
                      >
                        <CornerDownLeft
                          className="size-3.5"
                          strokeWidth={1.9}
                          aria-hidden="true"
                        />
                      </TooltipTrigger>
                      <TooltipContent side="top">Send · Enter</TooltipContent>
                    </Tooltip>
                  )}
                </div>
              </>
            )}
          </div>
        </form>

        {dictateError && (
          <p
            role="alert"
            className="pointer-events-auto mt-1 px-1 text-center text-xs text-danger"
          >
            {dictateError}
          </p>
        )}
      </div>
    </motion.div>
  );

  const renderInspectorPane = (instanceId: "desktop" | "mobile") => (
    <ProofInspector
      instanceId={instanceId}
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
            proofPaneOpen ? "min-w-85 shrink-0" : "flex-1"
          }`}
        >
          <div
            ref={chatScrollRef}
            onScroll={(e) => handleChatScroll(e.currentTarget)}
            className="chat-scrollbar relative flex min-h-0 w-full flex-1 flex-col overflow-y-auto"
          >
            <div
              className={
                proofPaneOpen
                  ? "flex w-full flex-1 flex-col px-5 pt-5 pb-6"
                  : "mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 pt-5 pb-6"
              }
            >
              {renderMessageFeed()}
            </div>

            {renderComposer(
              "desktop",
              proofPaneOpen ? "w-full px-5" : "mx-auto w-full max-w-3xl px-5",
            )}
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
                  ? "w-0.5 bg-brand-accent/70"
                  : "bg-hairline group-hover:w-0.5 group-hover:bg-brand-accent/40 group-focus-visible:w-0.5 group-focus-visible:bg-brand-accent/70"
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
            className="flex min-h-0 min-w-85 flex-1 flex-col bg-surface-subtle"
          >
            {renderInspectorPane("desktop")}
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
              className="relative cursor-pointer gap-1.5 rounded-none border-0 py-2.5 text-xs font-medium text-ink-muted data-active:text-ink after:hidden"
            >
              <MessageSquareText className="size-3.5" aria-hidden="true" />
              <span>Chat</span>
              {mobilePane === "chat" && (
                <motion.span
                  layoutId="mobile-ask-tab-underline"
                  transition={EDITORIAL_SPRING}
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-accent"
                />
              )}
            </TabsTrigger>
            <TabsTrigger
              value="inspector"
              className="relative cursor-pointer gap-1.5 rounded-none border-0 py-2.5 text-xs font-medium text-ink-muted data-active:text-ink after:hidden"
            >
              <Scale className="size-3.5" aria-hidden="true" />
              <span>Proof</span>
              {mobilePane === "inspector" && (
                <motion.span
                  layoutId="mobile-ask-tab-underline"
                  transition={EDITORIAL_SPRING}
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-accent"
                />
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent
            value="chat"
            className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div
              ref={mobileChatScrollRef}
              onScroll={(e) => handleChatScroll(e.currentTarget)}
              className="chat-scrollbar relative flex min-h-0 flex-1 flex-col overflow-y-auto"
            >
              <div className="flex w-full flex-1 flex-col px-4 pt-4 pb-6">
                {renderMessageFeed()}
              </div>
              {renderComposer("mobile", "w-full px-4")}
            </div>
          </TabsContent>
          <TabsContent
            value="inspector"
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            {mobilePane === "inspector" ? renderInspectorPane("mobile") : null}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
