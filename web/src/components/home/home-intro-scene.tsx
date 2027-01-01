"use client";

import { motion, useReducedMotion } from "motion/react";
import {
  type RefObject,
  type UIEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { IntroArchitectureBento } from "@/components/home/intro/intro-architecture-bento";
import { IntroBenchmarks } from "@/components/home/intro/intro-benchmarks";
import { IntroClosingCta } from "@/components/home/intro/intro-closing-cta";
import { IntroFlowDiagram } from "@/components/home/intro/intro-flow-diagram";
import {
  INTRO_NAV_ITEMS,
  IntroHeader,
  type IntroSectionId,
} from "@/components/home/intro/intro-header";
import { IntroHeroStage } from "@/components/home/intro/intro-hero-stage";
import { staggerContainer } from "@/lib/motion";

export function HomeIntroScene({
  introOpen,
  introSceneRef,
  introHeadingRef,
  hasWorkspaces = false,
  onScroll,
  onBackToChat,
  onTryDemo,
}: {
  introOpen: boolean;
  introSceneRef: RefObject<HTMLDivElement | null>;
  introHeadingRef: RefObject<HTMLHeadingElement | null>;
  hasWorkspaces?: boolean;
  onScroll: (e: UIEvent<HTMLDivElement>) => void;
  onBackToChat: () => void;
  onTryDemo?: () => void;
}) {
  const reduced = useReducedMotion();
  const [scrolled, setScrolled] = useState(false);
  const [activeSection, setActiveSection] =
    useState<IntroSectionId>("intro-showcase");
  const scrollLockRef = useRef<{
    target: IntroSectionId;
    timer: number | null;
    hardUntil: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (scrollLockRef.current?.timer) {
        window.clearTimeout(scrollLockRef.current.timer);
      }
    };
  }, []);

  function clearScrollLock() {
    if (scrollLockRef.current?.timer) {
      window.clearTimeout(scrollLockRef.current.timer);
    }
    scrollLockRef.current = null;
  }

  function handleJumpToSection(id: IntroSectionId) {
    const el = document.getElementById(id);
    const scroller = introSceneRef.current;
    if (!el || !scroller) return;

    clearScrollLock();
    setActiveSection(id);

    const timer = window.setTimeout(
      () => {
        clearScrollLock();
      },
      reduced ? 40 : 180,
    );
    scrollLockRef.current = {
      target: id,
      timer,
      hardUntil: Date.now() + (reduced ? 120 : 900),
    };

    const targetTop = Math.max(
      0,
      scroller.scrollTop +
        (el.getBoundingClientRect().top - scroller.getBoundingClientRect().top),
    );
    scroller.scrollTo({
      top: targetTop,
      behavior: reduced ? "auto" : "smooth",
    });
  }

  function handleContainerScroll(e: UIEvent<HTMLDivElement>) {
    onScroll(e);
    const scroller = e.currentTarget;
    setScrolled(scroller.scrollTop > 16);

    const lock = scrollLockRef.current;
    if (lock) {
      if (Date.now() < lock.hardUntil) {
        if (lock.timer) window.clearTimeout(lock.timer);
        lock.timer = window.setTimeout(() => {
          clearScrollLock();
        }, 150);
        return;
      }
      clearScrollLock();
    }

    if (
      scroller.scrollTop + scroller.clientHeight >=
      scroller.scrollHeight - 24
    ) {
      setActiveSection(INTRO_NAV_ITEMS[INTRO_NAV_ITEMS.length - 1].id);
      return;
    }

    const scrollerTop = scroller.getBoundingClientRect().top;
    const threshold = 140;
    let current: IntroSectionId = INTRO_NAV_ITEMS[0].id;
    for (const item of INTRO_NAV_ITEMS) {
      const el = document.getElementById(item.id);
      if (!el) continue;
      if (el.getBoundingClientRect().top - scrollerTop <= threshold) {
        current = item.id;
      }
    }
    setActiveSection(current);
  }

  return (
    <section
      aria-label="How SheetProof verifies answers"
      aria-hidden={!introOpen || undefined}
      inert={!introOpen || undefined}
      className="relative flex h-full w-full flex-col overflow-hidden bg-canvas"
    >
      <IntroHeader
        scrolled={scrolled}
        activeSection={activeSection}
        onJumpToSection={handleJumpToSection}
        onBackToChat={onBackToChat}
      />

      <div
        ref={introSceneRef}
        onScroll={handleContainerScroll}
        className="chat-scrollbar relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-canvas"
      >
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate={introOpen ? "visible" : "hidden"}
          className="relative z-10"
        >
          <IntroHeroStage
            introHeadingRef={introHeadingRef}
            hasWorkspaces={hasWorkspaces}
            onBackToChat={onBackToChat}
            onTryDemo={onTryDemo}
          />
          <IntroFlowDiagram />
          <IntroBenchmarks introOpen={introOpen} />
          <IntroArchitectureBento />
          <IntroClosingCta
            hasWorkspaces={hasWorkspaces}
            onBackToChat={onBackToChat}
            onTryDemo={onTryDemo}
          />
        </motion.div>
      </div>
    </section>
  );
}
