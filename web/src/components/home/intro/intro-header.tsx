"use client";

import { ArrowUp, Moon, Sun } from "lucide-react";
import { motion } from "motion/react";
import { SheetProofLogo } from "@/components/layout/sheetproof-logo";
import { GitHubMarkIcon } from "@/components/shared/brand-icons";
import { EDITORIAL_SPRING } from "@/lib/motion";
import { useThemePreference } from "@/lib/theme";

export const INTRO_NAV_ITEMS = [
  { id: "intro-showcase", label: "Showcase" },
  { id: "intro-pipeline", label: "Pipeline" },
  { id: "intro-benchmarks", label: "Benchmarks" },
  { id: "intro-architecture", label: "Architecture" },
] as const;

export type IntroSectionId = (typeof INTRO_NAV_ITEMS)[number]["id"];

/** Fixed-height sticky header with centered pill rail matching WorkspaceTopbar's control language. */
export function IntroHeader({
  scrolled,
  activeSection,
  onJumpToSection,
  onBackToChat,
}: {
  scrolled: boolean;
  activeSection: IntroSectionId;
  onJumpToSection: (id: IntroSectionId) => void;
  onBackToChat: () => void;
}) {
  const { resolvedTheme, setPreference } = useThemePreference();
  const isDark = resolvedTheme === "dark";

  return (
    <header
      className={`relative z-20 shrink-0 border-b transition-colors duration-200 ${
        scrolled
          ? "border-subtle-border bg-canvas/85 backdrop-blur-xl"
          : "border-transparent bg-canvas/70 backdrop-blur-md"
      }`}
    >
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-6 sm:px-10">
        <div className="flex min-w-0 items-center gap-2">
          <SheetProofLogo className="size-4.5 shrink-0" />
          <span className="truncate font-serif text-[17px] font-medium tracking-[-0.015em] text-ink">
            SheetProof
          </span>
        </div>

        <nav
          aria-label="Overview sections"
          className="hidden items-center rounded-full border border-subtle-border bg-recessed/75 p-0.5 md:inline-flex"
        >
          {INTRO_NAV_ITEMS.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "location" : undefined}
                onClick={() => onJumpToSection(item.id)}
                className={`relative cursor-pointer rounded-full px-3.5 py-1 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "font-medium text-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="intro-nav-pill"
                    transition={EDITORIAL_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-surface shadow-(--shadow-pill)"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5">
          <a
            href="https://github.com/dluandv-toro/sheetproof"
            target="_blank"
            rel="noreferrer"
            aria-label="View on GitHub"
            title="View on GitHub"
            className="inline-flex size-8 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <GitHubMarkIcon className="size-4" />
          </a>

          <button
            type="button"
            onClick={() => setPreference(isDark ? "light" : "dark")}
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-recessed hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {isDark ? (
              <Sun className="size-4" strokeWidth={1.7} aria-hidden="true" />
            ) : (
              <Moon className="size-4" strokeWidth={1.7} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onBackToChat}
            className="ml-0.5 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-cta px-3.5 py-1.5 text-xs font-medium text-cta-fg whitespace-nowrap transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowUp className="size-3.5" aria-hidden="true" />
            <span>Back to Q&amp;A</span>
          </button>
        </div>
      </div>
    </header>
  );
}
