"use client";

import { ArrowUp, ArrowUpRight, Sparkles } from "lucide-react";
import { motion } from "motion/react";
import { useExecutionAdapter } from "@/adapters/context";
import { GitHubMarkIcon } from "@/components/shared/brand-icons";
import { fadeUpItem } from "@/lib/motion";

/** Minimal Notion + Linear editorial closing CTA. */
export function IntroClosingCta({
  hasWorkspaces,
  onBackToChat,
  onTryDemo,
}: {
  hasWorkspaces: boolean;
  onBackToChat: () => void;
  onTryDemo?: () => void;
}) {
  const adapter = useExecutionAdapter();
  const isBrowserDemoReady = adapter.mode === "browser" && !hasWorkspaces;

  return (
    <motion.div
      variants={fadeUpItem}
      className="mx-auto max-w-5xl px-6 pb-16 sm:px-10 sm:pb-20"
    >
      <div className="space-y-6 border-t border-hairline pt-16 text-center sm:pt-20">
        <div className="space-y-2">
          <h2 className="font-serif text-3xl font-normal tracking-[-0.02em] text-ink sm:text-4xl">
            Verify your{" "}
            <em className="italic text-brand-accent">spreadsheets</em>
            .
            <br />
            Not just your prompts.
          </h2>
          <p className="mx-auto max-w-md text-[13px] leading-relaxed text-ink-muted">
            Launch instantly in Browser Wasm mode with zero uploads, or run the
            FastAPI + DuckDB 2.0 stack locally.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (isBrowserDemoReady && onTryDemo) {
                onTryDemo();
                return;
              }
              onBackToChat();
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-cta px-5 py-2.5 text-xs font-medium text-cta-fg transition-colors hover:bg-cta/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {isBrowserDemoReady ? (
              <>
                <Sparkles className="size-3.5" aria-hidden="true" />
                Try Demo in Browser
              </>
            ) : (
              <>
                <ArrowUp className="size-3.5" aria-hidden="true" />
                Open SheetProof
              </>
            )}
          </button>

          <a
            href="https://github.com/dluandv-toro/sheetproof"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-5 py-2.5 text-xs font-medium text-ink transition-colors hover:border-border-strong hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <GitHubMarkIcon className="size-3.5" />
            GitHub
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>
        </div>

        <footer className="pt-8 text-xs text-ink-muted">
          MIT License · Reproduce benchmarks locally with{" "}
          <code className="font-mono text-[11px] text-ink">
            scripts/eval_benchmark.py
          </code>
          .
        </footer>
      </div>
    </motion.div>
  );
}
