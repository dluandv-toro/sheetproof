"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CornerDownLeft,
  Database,
  Layers,
  Loader2,
  Lock,
  Plus,
  Scale,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { animate, motion, useReducedMotion } from "motion/react";
import {
  type FormEvent,
  type KeyboardEvent,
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
import { SheetProofLogo } from "@/components/layout/sheetproof-logo";
import { useWorkspaceShell } from "@/components/layout/workspace-shell";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  EDITORIAL_EASE,
  EDITORIAL_SPRING,
  fadeUpItem,
  staggerContainer,
} from "@/lib/motion";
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

/** SSR-safe animated count-up strictly for Scene 2 static benchmark KPIs (never live answers). */
function CountUpMetric({
  target,
  active,
  prefix = "",
  suffix = "",
  format = false,
}: {
  target: number;
  active: boolean;
  prefix?: string;
  suffix?: string;
  format?: boolean;
}) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    if (!active) return;
    if (reduced || target === 0) {
      setDisplay(target);
      return;
    }
    const controls = animate(0, target, {
      duration: 0.75,
      ease: EDITORIAL_EASE,
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });
    return () => controls.stop();
  }, [active, reduced, target]);

  const text = format
    ? new Intl.NumberFormat("en-US").format(display)
    : String(display);
  return (
    <>
      {prefix}
      {text}
      {suffix}
    </>
  );
}

const CONTOUR_PATHS = [
  "M-40 175 C 160 110, 360 225, 580 140 S 940 70, 1240 135",
  "M-40 148 C 190 85, 380 198, 610 114 S 970 48, 1240 110",
  "M-40 120 C 210 60, 410 170, 640 88 S 995 26, 1240 86",
  "M-40 94 C 240 36, 445 142, 680 62 S 1020 8, 1240 62",
  "M-40 68 C 265 14, 480 115, 720 38 S 1045 -8, 1240 40",
  "M-40 44 C 290 -6, 515 88, 760 18 S 1070 -20, 1240 20",
];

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
        {/* Scene 1: Warm parchment/espresso canvas with Home-only ambient contour motion */}
        <section
          ref={chatSceneRef}
          aria-label="Ask questions on your spreadsheet workspace"
          aria-hidden={introOpen || undefined}
          inert={introOpen || undefined}
          className="chat-scrollbar relative h-full w-full overflow-y-auto overflow-x-hidden bg-canvas"
        >
          <HomeAmbientBackdrop containerRef={chatSceneRef} />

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
                className="rounded-2xl border border-hairline bg-surface shadow-(--shadow-composer) transition-colors focus-within:border-brand-accent/45"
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
                  className="w-full resize-none bg-transparent px-4 pt-4 pb-2 text-sm leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none"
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
                          disabled={workspaces.length > 0 && !question.trim()}
                          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-recessed disabled:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

              {/* 4 compact schema-grounded suggestion cards */}
              <motion.div variants={fadeUpItem} className="min-h-28 space-y-3">
                {!loadingWorkspaces && workspaces.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 pt-2">
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      {adapter.mode === "browser" && (
                        <button
                          type="button"
                          disabled={loadingDemo}
                          onClick={() => void handleLoadDemo()}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-verified px-5 py-2 text-xs font-medium text-verified-fg shadow-xs transition-colors hover:bg-verified/90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {loadingDemo ? (
                            <Loader2
                              className="size-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Sparkles className="size-3.5" aria-hidden="true" />
                          )}
                          {loadingDemo
                            ? "Loading demo ledger…"
                            : "Load Demo Retail Ledger"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={openUpload}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-5 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          adapter.mode === "browser"
                            ? "border border-hairline bg-surface text-ink hover:bg-recessed"
                            : "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90"
                        }`}
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        {adapter.mode === "browser"
                          ? "Upload CSV / Parquet"
                          : "Upload your first Excel/CSV"}
                      </button>
                    </div>
                    {loadingDemo && (
                      <output
                        aria-live="polite"
                        className="mt-1 w-full max-w-sm space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-3 text-[11px] leading-none">
                          <span className="truncate text-ink-muted">
                            {DUCKDB_DEMO_STAGE_LABELS[demoStage ?? "engine"]}
                          </span>
                          <span className="shrink-0 font-mono text-ink-muted tabular-nums">
                            {Math.floor(demoElapsedSec / 60)}:
                            {String(demoElapsedSec % 60).padStart(2, "0")}
                          </span>
                        </div>
                        <div className="h-0.5 w-full overflow-hidden rounded-full bg-hairline/70">
                          <progress
                            aria-label={
                              DUCKDB_DEMO_STAGE_LABELS[demoStage ?? "engine"]
                            }
                            className="sp-upload-progress sp-upload-progress-indeterminate block w-full"
                          />
                        </div>
                      </output>
                    )}
                    {demoError && (
                      <p role="alert" className="text-xs text-danger">
                        {demoError}
                      </p>
                    )}
                  </div>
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
                          className="flex min-h-22 cursor-pointer flex-col justify-between gap-2 rounded-xl border border-hairline bg-surface p-3 text-left transition-colors hover:border-brand-accent/40 hover:bg-warm-tint/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                onClick={() => switchScene("intro")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1 text-xs text-ink-muted transition-colors hover:bg-surface/80 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>See how SheetProof verifies</span>
                <ArrowDown className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* Scene 2: Full-width editorial intro with animated contour SVG & KPI count-up */}
        <section
          id="how-it-works"
          ref={introSceneRef}
          aria-label="How SheetProof verifies answers"
          aria-hidden={!introOpen || undefined}
          inert={!introOpen || undefined}
          onScroll={handleIntroScroll}
          className="chat-scrollbar h-full w-full overflow-y-auto bg-canvas"
        >
          <div className="sticky top-0 z-10 border-b border-subtle-border/80 bg-canvas/90 backdrop-blur-sm">
            <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-3 px-4 sm:px-8">
              <button
                type="button"
                onClick={() => switchScene("chat")}
                className="hidden cursor-pointer items-center gap-2 rounded-md text-ink transition-colors hover:text-brand-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex"
              >
                <SheetProofLogo className="size-4.5 shrink-0" />
                <span className="font-serif text-[16px] font-medium tracking-[-0.015em]">
                  SheetProof
                </span>
              </button>

              <span className="truncate text-xs font-medium text-ink-muted lg:hidden">
                How SheetProof verifies
              </span>

              <button
                type="button"
                onClick={() => switchScene("chat")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-primary px-3.5 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowUp className="size-3.5" aria-hidden="true" />
                <span>Back to Q&amp;A</span>
              </button>
            </div>
          </div>

          <div className="relative overflow-x-clip">
            {/* Subtle inline topographic contour SVG behind Scene 2 header */}
            <svg
              viewBox="0 0 1200 220"
              fill="none"
              preserveAspectRatio="xMidYMin slice"
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-56 w-full select-none text-brand-accent/18"
            >
              {CONTOUR_PATHS.map((d, idx) => (
                <motion.path
                  key={d}
                  d={d}
                  stroke="currentColor"
                  strokeWidth="1"
                  initial={{ pathLength: 0, opacity: 0 }}
                  animate={
                    introOpen
                      ? { pathLength: 1, opacity: 1 }
                      : { pathLength: 0, opacity: 0 }
                  }
                  transition={{
                    pathLength: {
                      duration: 1.1,
                      delay: idx * 0.08,
                      ease: EDITORIAL_EASE,
                    },
                    opacity: { duration: 0.4, delay: idx * 0.08 },
                  }}
                />
              ))}
            </svg>

            <motion.div
              variants={staggerContainer}
              initial="hidden"
              animate={introOpen ? "visible" : "hidden"}
              className="relative mx-auto max-w-4xl space-y-14 px-4 py-12 sm:px-8 sm:py-16"
            >
              {/* 1. Verification pipeline */}
              <motion.section variants={fadeUpItem} className="space-y-6">
                <div className="space-y-2.5">
                  <EditorialEyebrow label="Verification pipeline" />
                  <h2
                    ref={introHeadingRef}
                    tabIndex={-1}
                    className="font-serif text-2xl font-normal tracking-[-0.015em] text-ink outline-none sm:text-[32px] sm:leading-tight"
                  >
                    From raw spreadsheets to{" "}
                    <em className="italic text-brand-accent">auditable</em>{" "}
                    numbers
                  </h2>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <motion.article
                    variants={fadeUpItem}
                    className="space-y-2.5 rounded-xl border border-hairline bg-surface p-5"
                  >
                    <div className="inline-flex size-8 items-center justify-center rounded-full bg-verified-bg text-verified">
                      <ShieldCheck className="size-4" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-semibold text-ink">
                      1. Ingest &amp; 0-LLM trap scan
                    </h3>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      Non-destructively isolates totals, footers, and duplicate
                      rows into{" "}
                      <code className="font-mono text-[11px]">__excluded</code>{" "}
                      with full file, sheet, and row provenance.
                    </p>
                  </motion.article>

                  <motion.article
                    variants={fadeUpItem}
                    className="space-y-2.5 rounded-xl border border-hairline bg-surface p-5"
                  >
                    <div className="inline-flex size-8 items-center justify-center rounded-full bg-info-bg text-info">
                      <Scale className="size-4" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-semibold text-ink">
                      2. Multi-run SQL &amp; voting
                    </h3>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      Generates independent DuckDB queries, repairs syntax
                      errors, and checks strict consensus; abstains rather than
                      guessing when streams disagree.
                    </p>
                  </motion.article>

                  <motion.article
                    variants={fadeUpItem}
                    className="space-y-2.5 rounded-xl border border-hairline bg-surface p-5"
                  >
                    <div className="inline-flex size-8 items-center justify-center rounded-full bg-warm-tint text-brand-accent">
                      <Database className="size-4" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-semibold text-ink">
                      3. SQL proof &amp; evidence table
                    </h3>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      Every answer ships with exact read-only SQL, an exportable
                      UTF-8 BOM CSV table, and one-click handoff to the SQL
                      Playground.
                    </p>
                  </motion.article>
                </div>
              </motion.section>

              {/* 2. Verified metrics (static benchmarks with count-up) */}
              <motion.section variants={fadeUpItem} className="space-y-6">
                <div className="space-y-2.5">
                  <EditorialEyebrow label="Verified benchmarks" />
                  <h2 className="font-serif text-2xl font-normal tracking-[-0.015em] text-ink sm:text-[32px] sm:leading-tight">
                    Measured speed and data integrity
                  </h2>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                      <CountUpMetric
                        target={10}
                        active={introOpen}
                        prefix="<"
                        suffix="ms"
                      />
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      DuckDB query execution on 90K-row ledgers
                    </p>
                  </div>
                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                      <CountUpMetric target={3000} active={introOpen} format />
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Formatted outputs verified through{" "}
                      <code className="font-mono text-[10px]">answer.ts</code>
                    </p>
                  </div>
                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                      <CountUpMetric
                        target={100}
                        active={introOpen}
                        suffix="%"
                      />
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Answers paired with executable SQL &amp; provenance
                    </p>
                  </div>
                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="font-mono text-2xl font-semibold text-ink tabular-nums">
                      <CountUpMetric target={0} active={introOpen} />
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Silent edits to source sheets or rulebooks
                    </p>
                  </div>
                </div>
              </motion.section>

              {/* 3. Safety guardrails */}
              <motion.section variants={fadeUpItem} className="space-y-6">
                <div className="space-y-2.5">
                  <EditorialEyebrow label="Safety guardrails" />
                  <h2 className="font-serif text-2xl font-normal tracking-[-0.015em] text-ink sm:text-[32px] sm:leading-tight">
                    Hard budgets and read-only execution
                  </h2>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5 rounded-xl border border-hairline bg-surface p-5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <Lock
                        className="size-4 text-verified"
                        aria-hidden="true"
                      />
                      <span>Guard 1 — Hard call &amp; timeout caps</span>
                    </div>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      Fast mode enforces strict caps on LLM calls, SQL repair
                      retries, and wall-clock timeouts so interactive sessions
                      stay predictable.
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-xl border border-hairline bg-surface p-5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                      <ShieldCheck
                        className="size-4 text-verified"
                        aria-hidden="true"
                      />
                      <span>Guard 2 — DuckDB 2.0 read-only sandbox</span>
                    </div>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      Opens databases strictly read-only, blocking writes,{" "}
                      <code className="font-mono text-[11px]">ATTACH</code>,{" "}
                      <code className="font-mono text-[11px]">COPY</code>,{" "}
                      <code className="font-mono text-[11px]">LOAD</code>, and
                      direct filesystem scans.
                    </p>
                  </div>
                </div>
              </motion.section>
            </motion.div>
          </div>
        </section>
      </div>
    </div>
  );
}
