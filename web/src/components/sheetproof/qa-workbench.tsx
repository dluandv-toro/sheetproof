"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CornerDownLeft,
  Database,
  Loader2,
  MessageSquareText,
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
        `Có bao nhiêu đơn hàng có ${statusTrap.column} = "${completedLabel}"?`,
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
      `Tổng "${amtCol[0]}" theo từng tháng dựa trên "${dateCol[0]}"?`,
    );
  } else if (amtCol) {
    suggestions.push(`Tổng "${amtCol[0]}" trong toàn bộ dữ liệu?`);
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
    suggestions.push(`Top 5 giá trị "${catCol[0]}" xuất hiện nhiều nhất?`);
  }

  if (firstTable && suggestions.length < 3) {
    suggestions.push(`Bảng ${firstTable.name} có tổng cộng bao nhiêu dòng?`);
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
  const router = useRouter();
  const searchParams = useSearchParams();
  const baseId = useId();
  const isComposingRef = useRef(false);
  const didAutoAskRef = useRef(false);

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
      if (overrideQuestion === undefined) setQuestion("");
      setAsking(true);
      setLiveStatus(
        useMode === "fast"
          ? "Đang chạy 2 luồng SQL độc lập và kiểm tra đồng thuận."
          : "Đang chạy kiểm toán sâu 8+4 luồng SQL.",
      );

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

  // Auto-submit once when arriving from Home `/` with `?q=...&mode=...`, then clear query params.
  useEffect(() => {
    if (!ws || didAutoAskRef.current) return;
    const rawQ = searchParams.get("q");
    if (!rawQ || !rawQ.trim()) return;
    didAutoAskRef.current = true;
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
      <div className="flex items-center gap-2 py-12 text-sm text-ink-muted">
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
    <div className="flex flex-col gap-3">
      {/* Clean turn list — zero nested boxes */}
      <div className="max-h-[440px] min-h-[160px] space-y-2 overflow-y-auto pr-0.5 lg:max-h-[540px]">
        {turns.length === 0 ? (
          <div className="space-y-3 rounded-lg border border-dashed border-hairline bg-surface/70 p-4">
            <p className="text-xs leading-relaxed text-ink-muted">
              Hỏi trực tiếp bằng tiếng Việt trên{" "}
              <code className="font-mono font-medium text-ink">
                {ws.workspace_id}
              </code>
              . Kết quả luôn kèm SQL thực thi thật và bảng kiểm chứng.
            </p>
            {suggestions.length > 0 && (
              <div className="flex flex-col gap-1.5">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={asking}
                    onClick={() => setQuestion(s)}
                    className="cursor-pointer rounded-md border border-hairline bg-surface px-3 py-2 text-left text-xs text-ink transition-colors hover:border-verified/60 hover:bg-verified-bg/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="divide-y divide-subtle-border overflow-hidden rounded-lg border border-hairline bg-surface">
            {turns.map((turn, idx) => {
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
                    if (resp?.status === "abstain")
                      setInspectorTab("consensus");
                    else setInspectorTab("proof");
                    setMobilePane("inspector");
                  }}
                  className={`block w-full cursor-pointer border-l-2 px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                    isSelected
                      ? "border-l-verified bg-verified-bg/30"
                      : "border-l-transparent hover:bg-recessed/35"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-ink-muted">
                      Câu #{idx + 1}
                    </span>
                    {resp && <ResponseStatusBadge status={resp.status} />}
                  </div>

                  <p className="mt-1 text-sm font-medium text-ink">
                    {turn.question}
                  </p>

                  <div className="mt-1.5">
                    {!resp && !turn.error && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                        <Loader2
                          className="size-3 animate-spin text-verified"
                          aria-hidden="true"
                        />
                        {turn.mode === "thorough"
                          ? "Đang chạy kiểm toán sâu (8+4)…"
                          : "Đang chạy 2 luồng SQL độc lập…"}
                      </span>
                    )}
                    {turn.error && (
                      <span className="text-xs font-medium text-danger">
                        {turn.error}
                      </span>
                    )}
                    {resp && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-ink tabular-nums">
                          {formatCompactAnswer(resp.answer)}
                        </span>
                        <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                          {totalVotes > 0 ? `${topVotes}/${totalVotes} · ` : ""}
                          {formatDurationMs(resp.elapsed_ms)}
                        </span>
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Hex-inspired floating composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAsk();
        }}
        className="rounded-xl border border-hairline bg-surface shadow-[0_1px_8px_rgba(19,42,46,0.05)] transition-colors focus-within:border-ink/35"
      >
        <label htmlFor={`${baseId}-question`} className="sr-only">
          Câu hỏi tiếng Việt
        </label>
        <textarea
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
          placeholder="Hỏi bằng tiếng Việt (Enter để gửi, Shift+Enter xuống dòng)…"
          className="w-full resize-none bg-transparent px-3.5 pt-3 pb-1.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none disabled:opacity-60"
          disabled={asking}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-1 pb-2.5">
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

          <div className="flex items-center gap-2">
            <label htmlFor={`${baseId}-date`} className="sr-only">
              Ngày chốt số liệu
            </label>
            <input
              id={`${baseId}-date`}
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              title="Ngày chốt số liệu (as_of_date)"
              className="h-7 rounded-md border border-subtle-border bg-[#fafaf8] px-1.5 font-mono text-[11px] text-ink-muted focus:border-verified focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Gửi câu hỏi"
              disabled={asking || !question.trim()}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-recessed disabled:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

      {/* Quiet flat sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Link
            href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-ink-muted hover:bg-recessed hover:text-ink whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Kiểm tra dữ liệu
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
            <span className="hidden text-xs text-ink-muted tabular-nums sm:inline">
              · {formatNumber(totalRows)} dòng
            </span>
          </div>
        </div>

        <SemanticLayerBadge semantic={ws.semantic_layer} />
      </div>

      {/* Desktop split (~42% / ~58%) */}
      <div className="hidden lg:grid lg:grid-cols-12 lg:items-start lg:gap-6">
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
          <TabsList
            variant="line"
            className="grid w-full grid-cols-2 rounded-none border-b border-hairline bg-transparent p-0"
          >
            <TabsTrigger
              value="chat"
              className="cursor-pointer gap-1.5 rounded-none pb-2 text-xs font-medium text-ink-muted data-active:text-ink after:bottom-[-1px]"
            >
              <MessageSquareText className="size-3.5" aria-hidden="true" />
              Hỏi đáp
            </TabsTrigger>
            <TabsTrigger
              value="inspector"
              className="cursor-pointer gap-1.5 rounded-none pb-2 text-xs font-medium text-ink-muted data-active:text-ink after:bottom-[-1px]"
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
