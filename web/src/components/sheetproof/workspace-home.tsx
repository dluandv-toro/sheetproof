"use client";

import {
  BarChart3,
  CornerDownLeft,
  Database,
  Layers,
  Plus,
  ShoppingBag,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useWorkspaceShell } from "@/components/sheetproof/workspace-shell";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { getWorkspace } from "@/lib/api";
import {
  buildHomeSuggestionCards,
  type HomeSuggestionCard,
  type HomeSuggestionIcon,
} from "@/lib/suggestions";
import type { InferenceMode } from "@/lib/types";

function SuggestionIcon({ icon }: { icon: HomeSuggestionIcon }) {
  if (icon === "orders") {
    return (
      <ShoppingBag
        className="size-4 text-verified"
        strokeWidth={1.7}
        aria-hidden="true"
      />
    );
  }
  if (icon === "trend") {
    return (
      <TrendingUp
        className="size-4 text-info"
        strokeWidth={1.7}
        aria-hidden="true"
      />
    );
  }
  if (icon === "ranking") {
    return (
      <BarChart3
        className="size-4 text-warning"
        strokeWidth={1.7}
        aria-hidden="true"
      />
    );
  }
  return (
    <Layers
      className="size-4 text-ink-muted"
      strokeWidth={1.7}
      aria-hidden="true"
    />
  );
}

export function WorkspaceHome() {
  const router = useRouter();
  const { workspaces, loadingWorkspaces, openUpload } = useWorkspaceShell();

  const isComposingRef = useRef(false);
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<InferenceMode>("fast");
  const [selectedWs, setSelectedWs] = useState("");
  const [cards, setCards] = useState<HomeSuggestionCard[]>([]);
  const [loadingCards, setLoadingCards] = useState(false);

  useEffect(() => {
    if (workspaces.length === 0) {
      setSelectedWs("");
      return;
    }
    const stillExists = workspaces.some((w) => w.workspace_id === selectedWs);
    if (!selectedWs || !stillExists) {
      setSelectedWs(workspaces[0].workspace_id);
    }
  }, [selectedWs, workspaces]);

  const activeWsId = selectedWs || workspaces[0]?.workspace_id || "";

  // Load schema-grounded suggestion cards for the selected workspace (zero hardcoded dev_001).
  useEffect(() => {
    if (!activeWsId) {
      setCards([]);
      setLoadingCards(false);
      return;
    }

    let cancelled = false;
    setLoadingCards(true);
    getWorkspace(activeWsId)
      .then((detail) => {
        if (!cancelled) {
          setCards(buildHomeSuggestionCards(detail, 4));
        }
      })
      .catch(() => {
        if (!cancelled) setCards([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCards(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeWsId]);

  function navigateToAsk(promptText: string) {
    if (workspaces.length === 0) {
      openUpload();
      return;
    }
    const q = promptText.trim();
    const targetWs = activeWsId;
    if (!q || !targetWs) return;
    router.push(
      `/workspaces/${encodeURIComponent(targetWs)}/ask?q=${encodeURIComponent(q)}&mode=${mode}&from=home`,
    );
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // IME-safe Enter guard for Vietnamese Telex/VNI input methods.
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing &&
      e.keyCode !== 229 &&
      !isComposingRef.current
    ) {
      e.preventDefault();
      navigateToAsk(question);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    navigateToAsk(question);
  }

  return (
    <div className="bg-ledger-grid flex min-h-[calc(100dvh-3rem)] flex-col items-center justify-center px-4 py-10 sm:px-8 lg:min-h-dvh">
      <div className="w-full max-w-2xl space-y-5">
        <h1 className="text-center text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">
          Bạn muốn kiểm chứng số liệu gì?
        </h1>

        {/* Claude-clean floating prompt box */}
        <form
          onSubmit={handleFormSubmit}
          className="rounded-2xl border border-hairline bg-surface shadow-[0_2px_18px_rgba(19,42,46,0.06)] transition-colors focus-within:border-ink/35"
        >
          <label htmlFor="home-ask-input" className="sr-only">
            Câu hỏi tiếng Việt
          </label>
          <textarea
            id="home-ask-input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
            }}
            onKeyDown={handleKeyDown}
            rows={3}
            placeholder={
              workspaces.length > 0
                ? "Đặt câu hỏi tiếng Việt trên sổ bán hàng…"
                : "Tải lên file Excel/CSV bán hàng để bắt đầu hỏi đáp…"
            }
            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-sm leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-1 pb-2.5">
            {/* Left: + Upload + workspace selector */}
            <div className="flex min-w-0 items-center gap-2">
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
                <TooltipContent side="bottom">Tải sổ mới</TooltipContent>
              </Tooltip>

              {workspaces.length > 0 && (
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-ink-muted">
                  <Database
                    className="size-3.5 shrink-0 text-verified"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <label htmlFor="home-ws-select" className="sr-only">
                    Chọn sổ dữ liệu
                  </label>
                  <select
                    id="home-ws-select"
                    value={activeWsId}
                    onChange={(e) => setSelectedWs(e.target.value)}
                    className="max-w-[160px] cursor-pointer truncate bg-transparent pr-1 font-mono text-xs font-medium text-ink focus:outline-none"
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.workspace_id} value={ws.workspace_id}>
                        {ws.workspace_id}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Right: Nhanh | Sâu toggle + send arrow */}
            <div className="flex shrink-0 items-center gap-2">
              <fieldset className="inline-flex items-center rounded-md border border-subtle-border bg-recessed/70 p-0.5 text-xs">
                <legend className="sr-only">Chế độ suy luận</legend>
                <button
                  type="button"
                  aria-pressed={mode === "fast"}
                  onClick={() => setMode("fast")}
                  className={`cursor-pointer rounded px-2.5 py-0.5 font-medium whitespace-nowrap transition-colors ${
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
                  className={`cursor-pointer rounded px-2.5 py-0.5 font-medium whitespace-nowrap transition-colors ${
                    mode === "thorough"
                      ? "bg-surface text-ink shadow-[0_1px_2px_rgba(19,42,46,0.08)]"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Sâu
                </button>
              </fieldset>

              <button
                type="submit"
                aria-label="Gửi câu hỏi"
                disabled={workspaces.length > 0 && !question.trim()}
                className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-recessed disabled:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CornerDownLeft
                  className="size-3.5"
                  strokeWidth={1.9}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
        </form>

        {/* Stripe Sigma–inspired 4 compact suggestion cards (reserved min-h prevents layout shift) */}
        <div className="min-h-[112px] space-y-3">
          {!loadingWorkspaces && workspaces.length === 0 ? (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={openUpload}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-4 py-1.5 text-xs font-medium text-verified shadow-xs transition-colors hover:border-verified/60 hover:bg-verified-bg/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                Tải sổ Excel/CSV đầu tiên
              </button>
            </div>
          ) : loadingCards && cards.length === 0 ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {["s1", "s2", "s3", "s4"].map((id) => (
                <span
                  key={id}
                  className="h-[88px] animate-pulse rounded-xl border border-subtle-border bg-surface/65"
                />
              ))}
            </div>
          ) : cards.length > 0 ? (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {cards.map((card) => (
                  <button
                    key={card.question}
                    type="button"
                    onClick={() => navigateToAsk(card.question)}
                    className="flex min-h-[88px] cursor-pointer flex-col justify-between gap-2 rounded-xl border border-hairline bg-surface/90 p-3 text-left transition-colors hover:border-ink/30 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <SuggestionIcon icon={card.icon} />
                    <span className="line-clamp-2 text-xs leading-snug text-ink">
                      {card.question}
                    </span>
                  </button>
                ))}
              </div>
              {activeWsId && (
                <p className="text-center text-xs text-ink-muted">
                  Hoặc{" "}
                  <Link
                    href={`/workspaces/${encodeURIComponent(activeWsId)}/sql`}
                    className="font-medium text-verified hover:underline"
                  >
                    tự viết SQL
                  </Link>
                </p>
              )}
            </>
          ) : null}
        </div>

        {/* Ultra-thin single footnote */}
        <p className="text-center text-[11px] text-ink-muted/80">
          DuckDB 2.0 chỉ đọc · Mọi câu trả lời đều kèm bằng chứng SQL.
        </p>
      </div>
    </div>
  );
}
