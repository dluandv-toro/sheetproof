"use client";

import { ArrowUp, Moon, Sun } from "lucide-react";
import { SheetProofLogo } from "@/components/layout/sheetproof-logo";
import { useThemePreference } from "@/lib/theme";

export const INTRO_NAV_ITEMS = [
  { id: "intro-showcase", label: "Showcase" },
  { id: "intro-pipeline", label: "Pipeline" },
  { id: "intro-benchmarks", label: "Benchmarks" },
  { id: "intro-architecture", label: "Architecture" },
] as const;

export type IntroSectionId = (typeof INTRO_NAV_ITEMS)[number]["id"];

/** Notion + Linear calm sticky header with scroll-triggered border and scrollspy. */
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
          className="hidden h-full items-center gap-6 md:flex"
        >
          {INTRO_NAV_ITEMS.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "location" : undefined}
                onClick={() => onJumpToSection(item.id)}
                className={`relative flex h-full cursor-pointer items-center text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? "font-medium text-ink"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <span>{item.label}</span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[1.5px] bg-brand-accent"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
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
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-surface px-3.5 py-1.5 text-xs font-medium text-ink whitespace-nowrap transition-colors hover:border-border-strong hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowUp className="size-3.5" aria-hidden="true" />
            <span>Back to Q&amp;A</span>
          </button>
        </div>
      </div>
    </header>
  );
}
