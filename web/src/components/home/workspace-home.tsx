"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowRight,
  BarChart3,
  CornerDownLeft,
  Database,
  Layers,
  Loader2,
  Plus,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Upload,
} from "lucide-react";
import { motion } from "motion/react";
import {
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  lazy,
  Suspense,
  type TouchEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DUCKDB_DEMO_STAGE_LABELS,
  type DuckDbLoadStage,
  loadDemoRetailWorkspaceLazy,
} from "@/adapters/browser-stages";
import { useExecutionAdapter } from "@/adapters/context";
import {
  DictateMicTrigger,
  DictateWaveformBar,
  useDictate,
} from "@/components/ask/dictate-button";
import { HomeAmbientBackdrop } from "@/components/home/home-ambient-backdrop";
import { useWorkspaceShell } from "@/components/layout/workspace-shell";

const loadHomeIntroScene = () =>
  import("@/components/home/home-intro-scene").then((m) => ({
    default: m.HomeIntroScene,
  }));

const HomeIntroScene = lazy(loadHomeIntroScene);

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { EDITORIAL_SPRING, fadeUpItem, staggerContainer } from "@/lib/motion";
import { useDefaultAskMode } from "@/lib/preferences";
import { queryKeys, useWorkspaceDetailQuery } from "@/lib/queries";
import {
  buildHomeSuggestionCards,
  type HomeSuggestionIcon,
} from "@/lib/suggestions";
import type { InferenceMode } from "@/lib/types";

function SuggestionIcon({ icon }: { icon: HomeSuggestionIcon }) {
  if (icon === "orders") {
    return (
      <span className="inline-flex size-7 items-center justify-center rounded-lg bg-verified-bg text-verified">
        <ShoppingBag
          className="size-3.5"
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </span>
    );
  }
  if (icon === "trend") {
    return (
      <span className="inline-flex size-7 items-center justify-center rounded-lg bg-info-bg text-info">
        <TrendingUp className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
      </span>
    );
  }
  if (icon === "ranking") {
    return (
      <span className="inline-flex size-7 items-center justify-center rounded-lg bg-warning-bg text-warning">
        <BarChart3 className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="inline-flex size-7 items-center justify-center rounded-lg bg-recessed text-ink-muted">
      <Layers className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
    </span>
  );
}

function EditorialEyebrow({ label }: { label: string }) {
  return (
    <span className="inline-block text-[11px] font-medium tracking-[0.06em] text-brand-accent/90">
      {label}
    </span>
  );
}

const SCENE_COOLDOWN_MS = 650;
const INTRO_TOP_DWELL_MS = 160;
const WHEEL_DOWN_THRESHOLD = 60;
const WHEEL_UP_THRESHOLD = -75;
const WHEEL_IDLE_RESET_MS = 200;
const TOUCH_SWIPE_THRESHOLD = 56;

export function WorkspaceHome() {
  const adapter = useExecutionAdapter();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { workspaces, loadingWorkspaces, openUpload, setSidebarHidden } =
    useWorkspaceShell();
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [demoStage, setDemoStage] = useState<DuckDbLoadStage | null>(null);
  const [demoElapsedSec, setDemoElapsedSec] = useState(0);
  const [demoError, setDemoError] = useState<string | null>(null);

  useEffect(() => {
    if (!loadingDemo) {
      setDemoElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setDemoElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [loadingDemo]);

  const handleLoadDemo = useCallback(async () => {
    if (loadingDemo) return;
    setLoadingDemo(true);
    setDemoStage("engine");
    setDemoElapsedSec(0);
    setDemoError(null);
    try {
      const ws = await loadDemoRetailWorkspaceLazy((stage) =>
        setDemoStage(stage),
      );
      queryClient.setQueryData(
        queryKeys.workspace(ws.workspace_id, adapter.mode),
        ws,
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.workspaces(adapter.mode),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.health(adapter.mode),
      });
      void navigate({
        to: "/workspaces/$workspaceId",
        params: { workspaceId: ws.workspace_id },
      });
    } catch (err) {
      setDemoError(
        err instanceof Error ? err.message : "Failed to load demo dataset.",
      );
    } finally {
      setLoadingDemo(false);
      setDemoStage(null);
    }
  }, [adapter.mode, loadingDemo, navigate, queryClient]);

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

  const { defaultMode } = useDefaultAskMode();
  const userChangedModeRef = useRef(false);
  const [activeScene, setActiveScene] = useState<"chat" | "intro">("chat");
  const [question, setQuestion] = useState("");
  const [dictateError, setDictateError] = useState<string | null>(null);
  const [mode, setMode] = useState<InferenceMode>("fast");
  const [selectedWs, setSelectedWs] = useState("");
  const [isComposerDragging, setIsComposerDragging] = useState(false);

  useEffect(() => {
    if (!userChangedModeRef.current) {
      setMode(defaultMode);
    }
  }, [defaultMode]);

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
    if (typeof window === "undefined") return;
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(() => void loadHomeIntroScene());
      return () => window.cancelIdleCallback(id);
    }
    const timer = globalThis.setTimeout(() => void loadHomeIntroScene(), 1500);
    return () => globalThis.clearTimeout(timer);
  }, []);

  const prevModeRef = useRef(adapter.mode);
  useEffect(() => {
    if (prevModeRef.current !== adapter.mode) {
      prevModeRef.current = adapter.mode;
      setSelectedWs("");
    }
  }, [adapter.mode]);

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

  const activeWsId = useMemo(() => {
    if (selectedWs && workspaces.some((w) => w.workspace_id === selectedWs)) {
      return selectedWs;
    }
    return workspaces[0]?.workspace_id ?? "";
  }, [selectedWs, workspaces]);

  const activeWsSummary = useMemo(
    () => workspaces.find((w) => w.workspace_id === activeWsId) ?? null,
    [activeWsId, workspaces],
  );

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

  const activeWsQuery = useWorkspaceDetailQuery(activeWsId || null);
  const cards = useMemo(
    () =>
      activeWsQuery.data ? buildHomeSuggestionCards(activeWsQuery.data, 4) : [],
    [activeWsQuery.data],
  );
  const loadingCards = Boolean(activeWsId) && activeWsQuery.isPending;

  function navigateToAsk(promptText: string) {
    if (workspaces.length === 0) {
      openUpload();
      return;
    }
    const q = promptText.trim();
    const targetWs = activeWsId;
    if (!q || !targetWs) return;
    setSidebarHidden(false);
    void navigate({
      to: "/workspaces/$workspaceId/ask",
      params: { workspaceId: targetWs },
      search: { q, mode, from: "home" },
    });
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

  function handleComposerDragOver(e: DragEvent<HTMLFormElement>) {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    setIsComposerDragging(true);
  }

  function handleComposerDragLeave(e: DragEvent<HTMLFormElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsComposerDragging(false);
  }

  function handleComposerDrop(e: DragEvent<HTMLFormElement>) {
    if (!e.dataTransfer.files?.length) return;
    e.preventDefault();
    setIsComposerDragging(false);
    openUpload(Array.from(e.dataTransfer.files));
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
        {/* Scene 1: Crisp editorial canvas with Home-only ambient contour motion */}
        <section
          ref={chatSceneRef}
          aria-label="Ask questions on your spreadsheet workspace"
          aria-hidden={introOpen || undefined}
          inert={introOpen || undefined}
          className="chat-scrollbar relative h-full w-full overflow-y-auto overflow-x-hidden bg-canvas"
        >
          <HomeAmbientBackdrop containerRef={chatSceneRef} />
          <div
            aria-hidden="true"
            className="sp-ledger-grid pointer-events-none absolute inset-0 opacity-65"
          />

          <div className="relative z-10 flex min-h-full flex-col items-center px-4 py-5 sm:px-8">
            <div className="h-7 shrink-0" aria-hidden="true" />
            <div className="flex-1" aria-hidden="true" />

            <motion.div
              variants={staggerContainer}
              initial="hidden"
              animate="visible"
              className="w-full max-w-2xl space-y-5"
            >
              <motion.div variants={fadeUpItem} className="flex justify-center">
                <EditorialEyebrow label="Read-only DuckDB · SQL Proof" />
              </motion.div>

              <motion.h1
                variants={fadeUpItem}
                className="text-center font-serif text-3xl font-normal tracking-[-0.02em] text-ink sm:text-[40px] sm:leading-[1.14]"
              >
                What would you like to{" "}
                <em className="italic text-brand-accent">verify</em>?
              </motion.h1>

              <motion.form
                variants={fadeUpItem}
                onSubmit={handleFormSubmit}
                onDragOver={handleComposerDragOver}
                onDragLeave={handleComposerDragLeave}
                onDrop={handleComposerDrop}
                className={`rounded-2xl border bg-surface shadow-(--shadow-composer) transition-colors focus-within:border-ink/25 ${
                  isComposerDragging
                    ? "border-brand-accent/70 bg-warm-tint/35"
                    : "border-hairline"
                }`}
              >
                <label htmlFor="home-ask-input" className="sr-only">
                  Ask a question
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
                      ? "Ask in English or Vietnamese on your sales ledger…"
                      : "Upload an Excel or CSV file to start asking questions…"
                  }
                  className="w-full resize-none bg-transparent px-4 pt-4 pb-2 text-sm leading-relaxed text-ink placeholder:text-ink-subtle focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-1 pb-3">
                  {dictate.state !== "idle" ? (
                    <DictateWaveformBar dictate={dictate} />
                  ) : (
                    <>
                      <div className="flex min-w-0 items-center gap-2">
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
                          <TooltipContent side="bottom">
                            New workspace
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
                              Select workspace
                            </label>
                            <select
                              id="home-ws-select"
                              value={activeWsId}
                              onChange={(e) => setSelectedWs(e.target.value)}
                              className="max-w-40 cursor-pointer truncate bg-transparent pr-1 font-mono text-xs font-medium text-ink focus:outline-none"
                            >
                              {workspaces.map((ws) => (
                                <option
                                  key={ws.workspace_id}
                                  value={ws.workspace_id}
                                >
                                  {ws.display_name?.trim() || ws.workspace_id}
                                </option>
                              ))}
                            </select>
                            {activeWsSummary &&
                              activeWsSummary.trap_count > 0 && (
                                <span className="hidden rounded bg-recessed px-1.5 py-0.5 font-mono text-[10px] text-ink-muted tabular-nums sm:inline">
                                  {activeWsSummary.trap_count}{" "}
                                  {activeWsSummary.trap_count === 1
                                    ? "trap"
                                    : "traps"}
                                </span>
                              )}
                          </div>
                        )}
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
                                onClick={() => {
                                  userChangedModeRef.current = true;
                                  setMode(m);
                                }}
                                className={`relative cursor-pointer rounded-full px-3 py-0.5 font-medium whitespace-nowrap transition-colors ${
                                  active
                                    ? "text-ink"
                                    : "text-ink-muted hover:text-ink"
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="home-mode-pill"
                                    transition={EDITORIAL_SPRING}
                                    aria-hidden="true"
                                    className="absolute inset-0 rounded-full bg-surface shadow-(--shadow-pill)"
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
                          workspaceId={activeWsId}
                        />

                        <button
                          type="submit"
                          aria-label="Send question"
                          disabled={workspaces.length === 0 || !question.trim()}
                          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-cta text-cta-fg transition-colors hover:bg-cta/90 disabled:cursor-not-allowed disabled:bg-recessed disabled:text-ink-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              </motion.form>

              {dictateError && (
                <p
                  role="alert"
                  className="-mt-2 px-1 text-center text-xs text-danger"
                >
                  {dictateError}
                </p>
              )}

              {/* Starter cards (empty state) or 4 compact schema-grounded suggestion cards */}
              <motion.div variants={fadeUpItem} className="min-h-28 space-y-3">
                {!loadingWorkspaces && workspaces.length === 0 ? (
                  adapter.mode === "browser" ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          disabled={loadingDemo}
                          onClick={() => void handleLoadDemo()}
                          className="group flex min-h-24 cursor-pointer flex-col justify-between gap-3 rounded-xl border border-hairline bg-surface p-4 text-left shadow-(--shadow-card) transition-colors hover:border-border-strong hover:bg-surface-subtle disabled:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="flex w-full items-center justify-between">
                            <span className="inline-flex size-7 items-center justify-center rounded-lg bg-verified-bg text-verified">
                              {loadingDemo ? (
                                <Loader2
                                  className="size-3.5 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Sparkles
                                  className="size-3.5"
                                  strokeWidth={1.8}
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                            <ArrowRight
                              className="size-3.5 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </div>
                          <div className="space-y-0.5">
                            <p className="text-xs font-medium text-ink">
                              {loadingDemo
                                ? "Loading demo ledger…"
                                : "Load Demo Retail Ledger"}
                            </p>
                            <p className="text-[11px] leading-snug text-ink-muted">
                              3,370 rows · 4 built-in data traps · DuckDB-Wasm
                            </p>
                          </div>
                          {loadingDemo && (
                            <output
                              aria-live="polite"
                              className="block w-full space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-[10.5px] leading-none">
                                <span className="truncate text-ink-muted">
                                  {
                                    DUCKDB_DEMO_STAGE_LABELS[
                                      demoStage ?? "engine"
                                    ]
                                  }
                                </span>
                                <span className="shrink-0 font-mono text-ink-muted tabular-nums">
                                  {Math.floor(demoElapsedSec / 60)}:
                                  {String(demoElapsedSec % 60).padStart(2, "0")}
                                </span>
                              </div>
                              <div className="h-0.5 w-full overflow-hidden rounded-full bg-hairline/70">
                                <progress
                                  aria-label={
                                    DUCKDB_DEMO_STAGE_LABELS[
                                      demoStage ?? "engine"
                                    ]
                                  }
                                  className="sp-upload-progress sp-upload-progress-indeterminate block w-full"
                                />
                              </div>
                            </output>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => openUpload()}
                          className="group flex min-h-24 cursor-pointer flex-col justify-between gap-3 rounded-xl border border-hairline bg-surface p-4 text-left shadow-(--shadow-card) transition-colors hover:border-border-strong hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="flex w-full items-center justify-between">
                            <span className="inline-flex size-7 items-center justify-center rounded-lg bg-recessed text-ink-muted">
                              <Upload
                                className="size-3.5"
                                strokeWidth={1.8}
                                aria-hidden="true"
                              />
                            </span>
                            <ArrowRight
                              className="size-3.5 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </div>
                          <div className="space-y-0.5">
                            <p className="text-xs font-medium text-ink">
                              Upload your spreadsheets
                            </p>
                            <p className="text-[11px] leading-snug text-ink-muted">
                              .xlsx, .csv, .parquet, rulebook.md &amp; README.md
                            </p>
                          </div>
                        </button>
                      </div>

                      {demoError && (
                        <p
                          role="alert"
                          className="text-center text-xs text-danger"
                        >
                          {demoError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openUpload()}
                      className="group mx-auto flex w-full max-w-md cursor-pointer items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-4 text-left shadow-(--shadow-card) transition-colors hover:border-border-strong hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-recessed text-ink-muted">
                          <Upload
                            className="size-4"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-medium text-ink">
                            Upload your first workspace
                          </p>
                          <p className="truncate text-[11px] text-ink-muted">
                            .xlsx, .csv, .sqlite, rulebook.md &amp; README.md
                          </p>
                        </div>
                      </div>
                      <ArrowRight
                        className="size-3.5 shrink-0 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  )
                ) : loadingCards && cards.length === 0 ? (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {["s1", "s2", "s3", "s4"].map((id) => (
                      <span
                        key={id}
                        className="h-22 animate-pulse rounded-xl border border-subtle-border bg-surface/65"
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
                          className="flex min-h-22 cursor-pointer flex-col justify-between gap-2.5 rounded-xl border border-hairline bg-surface p-3.5 text-left shadow-(--shadow-card) transition-colors hover:border-border-strong hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                        Or{" "}
                        <Link
                          to="/workspaces/$workspaceId/sql"
                          params={{ workspaceId: activeWsId }}
                          className="font-medium text-brand-accent underline-offset-4 hover:underline"
                        >
                          write your own SQL
                        </Link>
                      </p>
                    )}
                  </>
                ) : null}
              </motion.div>
            </motion.div>

            <div className="flex-1" aria-hidden="true" />

            <div className="shrink-0 pt-6 pb-0.5">
              <button
                type="button"
                onPointerEnter={() => void loadHomeIntroScene()}
                onFocus={() => void loadHomeIntroScene()}
                onClick={() => switchScene("intro")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1 text-xs text-ink-muted transition-colors hover:bg-surface/80 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>See how SheetProof verifies</span>
                <ArrowDown className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center bg-canvas text-xs text-ink-muted">
              Loading overview…
            </div>
          }
        >
          <HomeIntroScene
            introOpen={introOpen}
            introSceneRef={introSceneRef}
            introHeadingRef={introHeadingRef}
            hasWorkspaces={workspaces.length > 0}
            onScroll={handleIntroScroll}
            onBackToChat={() => switchScene("chat")}
            onTryDemo={() => {
              switchScene("chat");
              void handleLoadDemo();
            }}
          />
        </Suspense>
      </div>
    </div>
  );
}
