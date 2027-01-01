"use client";

import { Lock, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import {
  DuckDbIcon,
  PythonIcon,
  WebAssemblyIcon,
} from "@/components/shared/brand-icons";
import { fadeUpItem } from "@/lib/motion";

/** Linear-style 2-column Bento architecture comparison with cropped UI/API previews. */
export function IntroArchitectureBento() {
  return (
    <motion.section
      id="intro-architecture"
      variants={fadeUpItem}
      className="mx-auto max-w-5xl scroll-mt-20 space-y-12 px-6 py-16 sm:px-10 sm:py-20"
    >
      <div className="max-w-2xl space-y-2">
        <span className="inline-block font-mono text-[11px] font-medium tracking-[0.06em] text-brand-accent uppercase">
          Dual-engine architecture
        </span>
        <h2 className="text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-[38px] sm:leading-[1.12]">
          One interface, two engines.{" "}
          <span className="text-ink-muted">
            Zero-cost in browser or full Python scale.
          </span>
        </h2>
      </div>

      {/* 2-Column Linear Bento */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Browser Wasm Bento */}
        <article className="flex flex-col justify-between gap-5 overflow-hidden rounded-2xl border border-hairline bg-surface p-6 shadow-(--shadow-card)">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold text-ink">
                  Browser Wasm Mode
                </h3>
                <span className="inline-flex items-center gap-1 text-ink-muted">
                  <DuckDbIcon className="size-3.5" />
                  <WebAssemblyIcon className="size-3.5" />
                </span>
              </div>
              <span className="rounded-full bg-verified-bg px-2.5 py-0.5 text-[10.5px] font-medium text-verified">
                $0 static hosting
              </span>
            </div>
            <p className="text-xs leading-relaxed text-ink-muted">
              Runs single-threaded DuckDB-Wasm entirely inside your tab with
              OPFS persistence. Spreadsheets stay local; optional BYOK keys stay
              strictly in{" "}
              <code className="font-mono text-[11px] text-ink">
                sessionStorage
              </code>
              .
            </p>
          </div>

          {/* Cropped UI preview */}
          <div className="space-y-2 rounded-xl border border-subtle-border bg-code p-4 font-mono text-[11px]">
            <div className="flex items-center justify-between gap-2 text-ink">
              <span className="truncate">opfs://sheetproof_ws_demo.duckdb</span>
              <span className="shrink-0 text-verified">PERSISTED</span>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 text-[10.5px] text-ink-muted">
              <div className="rounded-lg border border-subtle-border bg-surface px-2.5 py-1.5">
                <p className="text-ink">.xlsx lazy</p>
                <p>≤15 MB · 12 sheets</p>
              </div>
              <div className="rounded-lg border border-subtle-border bg-surface px-2.5 py-1.5">
                <p className="text-ink">Voice STT</p>
                <p>Direct Gemini BYOK</p>
              </div>
            </div>
            <p className="border-t border-subtle-border pt-2 text-[10.5px] text-ink-muted">
              IndexedDB v2 fallback · offline demo ledger · 0 backend required
            </p>
          </div>
        </article>

        {/* Server Mode Bento */}
        <article className="flex flex-col justify-between gap-5 overflow-hidden rounded-2xl border border-hairline bg-surface p-6 shadow-(--shadow-card)">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold text-ink">
                  Server Mode
                </h3>
                <span className="inline-flex items-center gap-1 text-ink-muted">
                  <DuckDbIcon className="size-3.5" />
                  <PythonIcon className="size-3.5" />
                </span>
              </div>
              <span className="rounded-full bg-recessed px-2.5 py-0.5 text-[10.5px] font-medium text-ink-muted">
                Self-hosted
              </span>
            </div>
            <p className="text-xs leading-relaxed text-ink-muted">
              FastAPI backend wrapping DuckDB 2.0,{" "}
              <code className="font-mono text-[11px] text-ink">sqlglot</code>{" "}
              AST validation, SQLite WAL conversations, and SSE{" "}
              <code className="font-mono text-[11px] text-ink">
                /ask/stream
              </code>{" "}
              for heavy workbooks or private vLLM deployments.
            </p>
          </div>

          {/* Cropped API/Terminal preview */}
          <div className="space-y-2 rounded-xl border border-subtle-border bg-code p-4 font-mono text-[11px]">
            <div className="flex items-center justify-between gap-2 text-ink">
              <span className="truncate">
                POST /api/workspaces/…/ask/stream
              </span>
              <span className="shrink-0 text-info">SSE 200</span>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 text-[10.5px] text-ink-muted">
              <div className="rounded-lg border border-subtle-border bg-surface px-2.5 py-1.5">
                <p className="text-ink">Storage</p>
                <p>shop.duckdb + app.db</p>
              </div>
              <div className="rounded-lg border border-subtle-border bg-surface px-2.5 py-1.5">
                <p className="text-ink">LLM backend</p>
                <p>OpenAI-compat / vLLM</p>
              </div>
            </div>
            <p className="border-t border-subtle-border pt-2 text-[10.5px] text-ink-muted">
              .xlsx, .csv, .sqlite/.db · Python calamine · semantic view builder
            </p>
          </div>
        </article>
      </div>

      {/* Compact Guard 1 & Guard 2 Strip */}
      <div className="grid gap-8 border-t border-hairline pt-8 sm:grid-cols-2 lg:gap-14">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Lock className="size-4 text-verified" aria-hidden="true" />
            <span>Guard 1 — Hard call &amp; timeout caps</span>
          </div>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            Fast mode enforces bounded LLM calls, repair retries, and wall-clock
            deadlines so interactive sessions stay predictable.
          </p>
          <p className="font-mono text-[11px] text-ink-subtle tabular-nums">
            wave1=2 · wave2=+2 · max_calls=6 · max_repairs=1 · cap=90s
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <ShieldCheck className="size-4 text-verified" aria-hidden="true" />
            <span>Guard 2 — Read-only SQL sandbox</span>
          </div>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            Blocks writes,{" "}
            <code className="font-mono text-[11.5px] text-ink">ATTACH</code>,{" "}
            <code className="font-mono text-[11.5px] text-ink">COPY</code>,{" "}
            <code className="font-mono text-[11.5px] text-ink">LOAD</code>, and
            direct filesystem scans via fail-closed validation.
          </p>
          <p className="font-mono text-[11px] text-ink-subtle">
            read_only=True · sqlglot AST · 0 silent source edits
          </p>
        </div>
      </div>
    </motion.section>
  );
}
