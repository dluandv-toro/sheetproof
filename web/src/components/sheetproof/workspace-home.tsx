"use client";

import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CornerDownLeft,
  Database,
  FileSpreadsheet,
  Layers,
  Lock,
  Plus,
  Scale,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  type TouchEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  DictateMicTrigger,
  DictateWaveformBar,
  useDictate,
} from "@/components/sheetproof/dictate-button";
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

const SCENE_COOLDOWN_MS = 650;
const INTRO_TOP_DWELL_MS = 160;
const WHEEL_DOWN_THRESHOLD = 60;
const WHEEL_UP_THRESHOLD = -75;
const WHEEL_IDLE_RESET_MS = 200;
const TOUCH_SWIPE_THRESHOLD = 56;

export function WorkspaceHome() {
  const router = useRouter();
  const { workspaces, loadingWorkspaces, openUpload, setSidebarHidden } =
    useWorkspaceShell();

  const isComposingRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const chatSceneRef = useRef<HTMLElement>(null);
  const introSceneRef = useRef<HTMLDivElement>(null);
  const introHeadingRef = useRef<HTMLHeadingElement>(null);
  const activeSceneRef = useRef<"chat" | "intro">("chat");
  const transitionLockUntilRef = useRef(0);
  const wheelAccumRef = useRef(0);
  const wheelResetTimerRef = useRef<number | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const introAtTopSinceRef = useRef(0);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartBoundaryRef = useRef<"bottom" | "top" | null>(null);

  const [activeScene, setActiveScene] = useState<"chat" | "intro">("chat");
  const [question, setQuestion] = useState("");
  const [dictateError, setDictateError] = useState<string | null>(null);
  const [mode, setMode] = useState<InferenceMode>("fast");
  const [selectedWs, setSelectedWs] = useState("");
  const [cards, setCards] = useState<HomeSuggestionCard[]>([]);
  const [loadingCards, setLoadingCards] = useState(false);

  const switchScene = useCallback((next: "chat" | "intro") => {
    if (activeSceneRef.current === next) return;
    activeSceneRef.current = next;
    setActiveScene(next);
    transitionLockUntilRef.current = Date.now() + SCENE_COOLDOWN_MS;
    wheelAccumRef.current = 0;

    if (wheelResetTimerRef.current !== null) {
      window.clearTimeout(wheelResetTimerRef.current);
      wheelResetTimerRef.current = null;
    }
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const focusDelay = prefersReduced ? 0 : 320;

    if (next === "intro") {
      if (introSceneRef.current) {
        introSceneRef.current.scrollTop = 0;
      }
      introAtTopSinceRef.current = Date.now() + SCENE_COOLDOWN_MS;
      focusTimerRef.current = window.setTimeout(() => {
        introHeadingRef.current?.focus({ preventScroll: true });
        focusTimerRef.current = null;
      }, focusDelay);
    } else {
      focusTimerRef.current = window.setTimeout(() => {
        document
          .getElementById("home-ask-input")
          ?.focus({ preventScroll: true });
        focusTimerRef.current = null;
      }, focusDelay);
    }
  }, []);

  useEffect(() => {
    activeSceneRef.current = activeScene;
    setSidebarHidden(activeScene === "intro");
  }, [activeScene, setSidebarHidden]);

  useEffect(() => {
    return () => {
      setSidebarHidden(false);
      if (wheelResetTimerRef.current !== null) {
        window.clearTimeout(wheelResetTimerRef.current);
      }
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
      }
    };
  }, [setSidebarHidden]);

  // Non-passive wheel listener for smooth thresholded 2-scene transitions
  // without trapping scroll inside Scene 2 on short laptops.
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    function isChatAtBottom(): boolean {
      const chatEl = chatSceneRef.current;
      if (!chatEl) return true;
      return chatEl.scrollTop + chatEl.clientHeight >= chatEl.scrollHeight - 2;
    }

    function scheduleWheelReset() {
      if (wheelResetTimerRef.current !== null) {
        window.clearTimeout(wheelResetTimerRef.current);
      }
      wheelResetTimerRef.current = window.setTimeout(() => {
        wheelAccumRef.current = 0;
        wheelResetTimerRef.current = null;
      }, WHEEL_IDLE_RESET_MS);
    }

    function handleWheel(e: WheelEvent) {
      if (document.querySelector('[role="dialog"]')) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16;
      else if (e.deltaMode === 2) dy *= window.innerHeight;
      if (dy === 0) return;

      const now = Date.now();
      if (now < transitionLockUntilRef.current) {
        e.preventDefault();
        return;
      }

      if (activeSceneRef.current === "chat") {
        if (dy > 0 && isChatAtBottom()) {
          e.preventDefault();
          wheelAccumRef.current = Math.max(0, wheelAccumRef.current) + dy;
          scheduleWheelReset();
          if (wheelAccumRef.current >= WHEEL_DOWN_THRESHOLD) {
            switchScene("intro");
          }
        } else if (dy < 0) {
          wheelAccumRef.current = 0;
        }
        return;
      }

      const introEl = introSceneRef.current;
      if (!introEl || introEl.scrollTop > 1) {
        wheelAccumRef.current = 0;
        return;
      }

      if (dy < 0) {
        if (introAtTopSinceRef.current === 0) {
          introAtTopSinceRef.current = now;
          return;
        }
        if (now - introAtTopSinceRef.current < INTRO_TOP_DWELL_MS) {
          return;
        }
        e.preventDefault();
        wheelAccumRef.current = Math.min(0, wheelAccumRef.current) + dy;
        scheduleWheelReset();
        if (wheelAccumRef.current <= WHEEL_UP_THRESHOLD) {
          switchScene("chat");
        }
      } else {
        wheelAccumRef.current = 0;
      }
    }

    stageEl.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      stageEl.removeEventListener("wheel", handleWheel);
    };
  }, [switchScene]);

  // Keyboard shortcuts (Escape / Page / Arrow keys outside inputs).
  useEffect(() => {
    function handleWindowKeyDown(e: globalThis.KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (e.key === "Escape" && activeSceneRef.current === "intro") {
        e.preventDefault();
        switchScene("chat");
        return;
      }

      const active = document.activeElement;
      const isEditable =
        active instanceof HTMLElement &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable);
      if (isEditable) return;

      if (
        activeSceneRef.current === "chat" &&
        (e.key === "PageDown" || e.key === "ArrowDown")
      ) {
        const chatEl = chatSceneRef.current;
        const atBottom =
          !chatEl ||
          chatEl.scrollTop + chatEl.clientHeight >= chatEl.scrollHeight - 2;
        if (atBottom) {
          e.preventDefault();
          switchScene("intro");
        }
      } else if (
        activeSceneRef.current === "intro" &&
        (e.key === "PageUp" || e.key === "ArrowUp")
      ) {
        const introEl = introSceneRef.current;
        if (!introEl || introEl.scrollTop <= 1) {
          e.preventDefault();
          switchScene("chat");
        }
      }
    }

    window.addEventListener("keydown", handleWindowKeyDown);
    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown);
    };
  }, [switchScene]);

  function handleIntroScroll() {
    const introEl = introSceneRef.current;
    if (!introEl) return;
    if (introEl.scrollTop > 1) {
      introAtTopSinceRef.current = 0;
    } else if (introAtTopSinceRef.current === 0) {
      introAtTopSinceRef.current = Date.now();
    }
  }

  function handleTouchStart(e: TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) return;
    touchStartYRef.current = e.touches[0].clientY;
    if (activeSceneRef.current === "chat") {
      const chatEl = chatSceneRef.current;
      const atBottom =
        !chatEl ||
        chatEl.scrollTop + chatEl.clientHeight >= chatEl.scrollHeight - 2;
      touchStartBoundaryRef.current = atBottom ? "bottom" : null;
    } else {
      const introEl = introSceneRef.current;
      touchStartBoundaryRef.current =
        !introEl || introEl.scrollTop <= 1 ? "top" : null;
    }
  }

  function handleTouchEnd(e: TouchEvent<HTMLDivElement>) {
    if (
      touchStartYRef.current === null ||
      touchStartBoundaryRef.current === null ||
      e.changedTouches.length !== 1
    ) {
      touchStartYRef.current = null;
      touchStartBoundaryRef.current = null;
      return;
    }
    if (
      Date.now() < transitionLockUntilRef.current ||
      document.querySelector('[role="dialog"]')
    ) {
      touchStartYRef.current = null;
      touchStartBoundaryRef.current = null;
      return;
    }

    const deltaY = touchStartYRef.current - e.changedTouches[0].clientY;
    const boundary = touchStartBoundaryRef.current;
    touchStartYRef.current = null;
    touchStartBoundaryRef.current = null;

    if (
      activeSceneRef.current === "chat" &&
      boundary === "bottom" &&
      deltaY > TOUCH_SWIPE_THRESHOLD
    ) {
      switchScene("intro");
    } else if (
      activeSceneRef.current === "intro" &&
      boundary === "top" &&
      deltaY < -TOUCH_SWIPE_THRESHOLD
    ) {
      switchScene("chat");
    }
  }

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

  const handleHomeTranscript = useCallback((text: string) => {
    setDictateError(null);
    setQuestion((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
    requestAnimationFrame(() => {
      document.getElementById("home-ask-input")?.focus();
    });
  }, []);

  const dictate = useDictate({
    workspaceId: activeWsId,
    onError: setDictateError,
    onTranscript: handleHomeTranscript,
  });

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
    setSidebarHidden(false);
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

  const introOpen = activeScene === "intro";

  return (
    <div
      ref={stageRef}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="relative h-full w-full overflow-hidden bg-canvas"
    >
      <div
        className={`h-full w-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          introOpen ? "-translate-y-full" : "translate-y-0"
        }`}
      >
        {/* Scene 1: centered chat prompt with bottom-pinned discovery cue */}
        <section
          ref={chatSceneRef}
          aria-label="Đặt câu hỏi trên sổ dữ liệu"
          aria-hidden={introOpen || undefined}
          inert={introOpen || undefined}
          className="bg-ledger-grid h-full w-full overflow-y-auto"
        >
          <div className="flex min-h-full flex-col items-center px-4 py-5 sm:px-8">
            {/* Optical balance spacer matching bottom discovery trigger */}
            <div className="h-7 shrink-0" aria-hidden="true" />
            <div className="flex-1" aria-hidden="true" />

            <div className="w-full max-w-2xl space-y-5">
              <h1 className="text-center text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">
                Bạn muốn kiểm chứng số liệu gì?
              </h1>

              {/* Claude-clean floating prompt box */}
              <form
                onSubmit={handleFormSubmit}
                className="rounded-2xl border border-hairline bg-surface shadow-[var(--shadow-composer)] transition-colors focus-within:border-ink/35"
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
                  {dictate.state !== "idle" ? (
                    <DictateWaveformBar dictate={dictate} />
                  ) : (
                    <>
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
                          <TooltipContent side="bottom">
                            Tải sổ mới
                          </TooltipContent>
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
                                <option
                                  key={ws.workspace_id}
                                  value={ws.workspace_id}
                                >
                                  {ws.workspace_id}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      {/* Right: Nhanh | Sâu toggle + Dictate mic + send arrow */}
                      <div className="flex shrink-0 items-center gap-2">
                        <fieldset className="inline-flex items-center rounded-md border border-subtle-border bg-recessed/70 p-0.5 text-xs">
                          <legend className="sr-only">Chế độ suy luận</legend>
                          <button
                            type="button"
                            aria-pressed={mode === "fast"}
                            onClick={() => setMode("fast")}
                            className={`cursor-pointer rounded px-2.5 py-0.5 font-medium whitespace-nowrap transition-colors ${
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
                            className={`cursor-pointer rounded px-2.5 py-0.5 font-medium whitespace-nowrap transition-colors ${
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
                          workspaceId={activeWsId}
                        />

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
                    </>
                  )}
                </div>
              </form>

              {dictateError && (
                <p
                  role="alert"
                  className="-mt-2 px-1 text-center text-xs text-danger"
                >
                  {dictateError}
                </p>
              )}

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

            <div className="flex-1" aria-hidden="true" />

            <div className="shrink-0 pt-6 pb-0.5">
              <button
                type="button"
                onClick={() => switchScene("intro")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs text-ink-muted transition-colors hover:bg-surface/70 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Tìm hiểu cách SheetProof kiểm chứng</span>
                <ArrowDown className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* Scene 2: full-width intro stage (sidebar hidden on desktop) */}
        <section
          id="how-it-works"
          ref={introSceneRef}
          aria-label="Giới thiệu cách SheetProof kiểm chứng"
          aria-hidden={!introOpen || undefined}
          inert={!introOpen || undefined}
          onScroll={handleIntroScroll}
          className="h-full w-full overflow-y-auto bg-canvas"
        >
          <div className="sticky top-0 z-10 border-b border-subtle-border/80 bg-canvas/90 backdrop-blur-sm">
            <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-3 px-4 sm:px-8">
              <button
                type="button"
                onClick={() => switchScene("chat")}
                className="hidden cursor-pointer items-center gap-2 rounded-md text-sm font-semibold tracking-tight text-ink transition-colors hover:text-verified focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex"
              >
                <FileSpreadsheet
                  className="size-4 shrink-0 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>SheetProof</span>
              </button>

              <span className="truncate text-xs font-medium text-ink-muted lg:hidden">
                Cách SheetProof kiểm chứng
              </span>

              <button
                type="button"
                onClick={() => switchScene("chat")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-verified/60 hover:text-verified focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowUp className="size-3.5" aria-hidden="true" />
                <span>Quay lại hỏi đáp</span>
              </button>
            </div>
          </div>

          <div className="mx-auto max-w-4xl space-y-14 px-4 py-12 sm:px-8 sm:py-14">
            {/* 1. 3-step verification flow */}
            <section className="space-y-6">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-verified">
                  Quy trình kiểm chứng
                </p>
                <h2
                  ref={introHeadingRef}
                  tabIndex={-1}
                  className="text-xl font-semibold tracking-tight text-ink outline-none sm:text-2xl"
                >
                  Từ file Excel thô đến con số có thể kiểm toán
                </h2>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <article className="space-y-2 rounded-lg border border-hairline bg-surface p-5">
                  <div className="inline-flex size-8 items-center justify-center rounded-md bg-verified-bg text-verified">
                    <ShieldCheck className="size-4" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-semibold text-ink">
                    1. Tải sổ &amp; quét bẫy 0-LLM
                  </h3>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Tách phi phá hủy dòng tổng cộng, footer, dòng trùng lặp sang{" "}
                    <code className="font-mono text-[11px]">__excluded</code>{" "}
                    (giữ nguyên vết file, sheet, số dòng).
                  </p>
                </article>

                <article className="space-y-2 rounded-lg border border-hairline bg-surface p-5">
                  <div className="inline-flex size-8 items-center justify-center rounded-md bg-info-bg text-info">
                    <Scale className="size-4" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-semibold text-ink">
                    2. Đa luồng SQL &amp; đồng thuận
                  </h3>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Sinh nhiều truy vấn DuckDB độc lập, tự sửa lỗi và bỏ phiếu
                    chặt chẽ; khi các luồng mâu thuẫn sẽ chủ động từ chối đoán
                    số.
                  </p>
                </article>

                <article className="space-y-2 rounded-lg border border-hairline bg-surface p-5">
                  <div className="inline-flex size-8 items-center justify-center rounded-md bg-warning-bg text-warning">
                    <Database className="size-4" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-semibold text-ink">
                    3. Bằng chứng SQL &amp; bảng đối chiếu
                  </h3>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Mọi đáp án đều kèm câu SQL gốc, bảng kết quả có thể xuất CSV
                    (UTF-8 BOM) và mở lại trực tiếp trong SQL Playground.
                  </p>
                </article>
              </div>
            </section>

            {/* 2. Verified metrics */}
            <section className="space-y-6">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-verified">
                  Số liệu kiểm chứng thực tế
                </p>
                <h2 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                  Minh bạch tốc độ thực thi lẫn độ an toàn dữ liệu
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-hairline bg-surface p-4">
                  <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                    &lt;10ms
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Thực thi truy vấn DuckDB trên sổ 90K dòng
                  </p>
                </div>
                <div className="rounded-lg border border-hairline bg-surface p-4">
                  <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                    3.000
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Mẫu định dạng kiểm thử qua{" "}
                    <code className="font-mono text-[10px]">answer.ts</code> (0
                    lỗi)
                  </p>
                </div>
                <div className="rounded-lg border border-hairline bg-surface p-4">
                  <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                    100%
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Câu trả lời kèm SQL gốc &amp; vết dòng nguồn
                  </p>
                </div>
                <div className="rounded-lg border border-hairline bg-surface p-4">
                  <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                    0
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Ghi đè dữ liệu gốc hoặc rulebook nghiệp vụ
                  </p>
                </div>
              </div>
            </section>

            {/* 3. Read-only safety + CTA back to prompt */}
            <section className="space-y-6">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-verified">
                  Nguyên tắc an toàn
                </p>
                <h2 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                  Khóa cứng ngân sách gọi mô hình và quyền chỉ đọc
                </h2>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 rounded-lg border border-hairline bg-surface p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <Lock className="size-4 text-verified" aria-hidden="true" />
                    <span>Guard 1 — Ngân sách &amp; Timeout cứng</span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Chế độ Nhanh khóa cứng tối đa lượt gọi LLM, số vòng tự sửa
                    SQL và thời gian chờ để phản hồi ổn định, không treo phiên.
                  </p>
                </div>

                <div className="space-y-1.5 rounded-lg border border-hairline bg-surface p-5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <ShieldCheck
                      className="size-4 text-verified"
                      aria-hidden="true"
                    />
                    <span>Guard 2 — DuckDB 2.0 Read-Only Sandbox</span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Mở cơ sở dữ liệu chỉ đọc, chặn tuyệt đối lệnh ghi,{" "}
                    <code className="font-mono text-[11px]">ATTACH</code>,{" "}
                    <code className="font-mono text-[11px]">COPY</code>,{" "}
                    <code className="font-mono text-[11px]">LOAD</code> và đọc
                    file hệ thống.
                  </p>
                </div>
              </div>
            </section>
          </div>
        </section>
      </div>
    </div>
  );
}
