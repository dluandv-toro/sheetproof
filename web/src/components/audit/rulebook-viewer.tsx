"use client";

import { Check, ChevronDown, Code2, Copy, FileText, Lock } from "lucide-react";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";

function ReadmeNotesSection({ readme }: { readme: string }) {
  return (
    <details className="group rounded-lg border border-hairline bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-ink select-none hover:bg-surface-subtle/60">
        <span className="inline-flex items-center gap-2">
          <FileText
            className="size-3.5 shrink-0 text-ink-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          Workspace notes (README)
        </span>
        <ChevronDown
          className="size-3.5 text-ink-muted transition-transform duration-150 group-open:rotate-180"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </summary>
      <div className="border-t border-subtle-border px-5 py-4 text-xs leading-relaxed text-ink">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: ({ children }) => (
              <h3 className="mb-2 font-serif text-base font-medium text-ink">
                {children}
              </h3>
            ),
            h2: ({ children }) => (
              <h4 className="mt-3 mb-1.5 font-serif text-sm font-medium text-ink">
                {children}
              </h4>
            ),
            p: ({ children }) => (
              <p className="mb-2 text-xs leading-relaxed text-ink">
                {children}
              </p>
            ),
            ul: ({ children }) => (
              <ul className="mb-2 list-disc space-y-1 pl-4 text-xs text-ink">
                {children}
              </ul>
            ),
            ol: ({ children }) => (
              <ol className="mb-2 list-decimal space-y-1 pl-4 text-xs text-ink">
                {children}
              </ol>
            ),
            code: ({ children, className }) =>
              className ? (
                <code className="block overflow-x-auto rounded-md border border-subtle-border bg-surface-subtle p-2.5 font-mono text-[11px] text-ink">
                  {children}
                </code>
              ) : (
                <code className="rounded bg-recessed px-1 py-0.5 font-mono text-[11px] text-ink">
                  {children}
                </code>
              ),
          }}
        >
          {readme}
        </ReactMarkdown>
      </div>
    </details>
  );
}

export function RulebookViewer({
  rulebook,
  rulebookSha256,
  readme,
}: {
  rulebook: string;
  rulebookSha256?: string | null;
  readme?: string | null;
}) {
  const [viewMode, setViewMode] = useState<"formatted" | "raw">("formatted");
  const [copied, setCopied] = useState(false);
  const trimmedReadme = readme?.trim() ?? "";

  async function handleCopy() {
    if (!rulebook) return;
    try {
      await navigator.clipboard.writeText(rulebook);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  if (!rulebook?.trim()) {
    return (
      <div className="space-y-3">
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-hairline bg-surface px-6 py-12 text-center">
          <FileText
            className="size-8 text-ink-muted/60"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <h2 className="font-serif text-lg font-medium text-ink">
            No rulebook attached
          </h2>
          <p className="max-w-md text-xs leading-relaxed text-ink-muted">
            Attach a <code className="font-mono text-[11px]">.md</code> or{" "}
            <code className="font-mono text-[11px]">.txt</code> file — or paste
            business definitions — when creating a workspace. SheetProof
            preserves your rulebook verbatim as read-only.
          </p>
        </div>
        {trimmedReadme && <ReadmeNotesSection readme={trimmedReadme} />}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Quiet editorial toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-ink-muted">
          <Lock
            className="size-3.5 shrink-0 text-info"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="font-medium text-ink">
            Read-only — preserved verbatim
          </span>
          {rulebookSha256 && (
            <span className="font-mono text-[11px] tabular-nums">
              · sha256: {rulebookSha256.slice(0, 10)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-full border border-subtle-border bg-recessed/75 p-0.5 text-xs">
            <button
              type="button"
              aria-pressed={viewMode === "formatted"}
              onClick={() => setViewMode("formatted")}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 font-medium whitespace-nowrap transition-colors ${
                viewMode === "formatted"
                  ? "bg-surface text-ink shadow-(--shadow-pill)"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <FileText
                className="size-3"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Formatted
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "raw"}
              onClick={() => setViewMode("raw")}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 font-medium whitespace-nowrap transition-colors ${
                viewMode === "raw"
                  ? "bg-surface text-ink shadow-(--shadow-pill)"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Code2 className="size-3" strokeWidth={1.75} aria-hidden="true" />
              Raw
            </button>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void handleCopy()}
            className="h-7 cursor-pointer rounded-full text-xs text-ink-muted hover:bg-recessed hover:text-ink whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check
                  className="size-3.5 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Copied
              </>
            ) : (
              <>
                <Copy
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Copy
              </>
            )}
          </Button>
        </div>
      </div>

      {viewMode === "formatted" ? (
        <div className="w-full rounded-lg border border-hairline bg-surface px-6 py-7 sm:px-10">
          <div className="mx-auto w-full max-w-4xl text-sm leading-relaxed text-ink">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                h1: ({ children }) => (
                  <h1 className="mb-3 border-b border-subtle-border pb-2 font-serif text-2xl font-medium tracking-tight text-ink">
                    {children}
                  </h1>
                ),
                h2: ({ children }) => (
                  <h2 className="mt-6 mb-2 font-serif text-lg font-medium text-ink">
                    {children}
                  </h2>
                ),
                h3: ({ children }) => (
                  <h3 className="mt-4 mb-1.5 text-sm font-semibold text-ink">
                    {children}
                  </h3>
                ),
                p: ({ children }) => (
                  <p className="mb-3 text-sm leading-relaxed text-ink">
                    {children}
                  </p>
                ),
                ul: ({ children }) => (
                  <ul className="mb-3 list-disc space-y-1.5 pl-5 text-sm text-ink">
                    {children}
                  </ul>
                ),
                ol: ({ children }) => (
                  <ol className="mb-3 list-decimal space-y-1.5 pl-5 text-sm text-ink">
                    {children}
                  </ol>
                ),
                blockquote: ({ children }) => (
                  <blockquote className="my-3.5 border-l-2 border-brand-accent bg-warm-tint/60 px-3.5 py-2 text-sm text-ink">
                    {children}
                  </blockquote>
                ),
                code: ({ children, className }) => {
                  const isBlock = Boolean(className);
                  if (isBlock) {
                    return (
                      <code className="block overflow-x-auto rounded-md border border-subtle-border bg-surface-subtle p-3 font-mono text-xs text-ink">
                        {children}
                      </code>
                    );
                  }
                  return (
                    <code className="rounded bg-recessed px-1 py-0.5 font-mono text-xs text-ink">
                      {children}
                    </code>
                  );
                },
                table: ({ children }) => (
                  <section
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for markdown tables
                    tabIndex={0}
                    aria-label="Rulebook table"
                    className="my-4 overflow-x-auto rounded-md border border-hairline"
                  >
                    <table className="w-full border-collapse text-sm">
                      {children}
                    </table>
                  </section>
                ),
                thead: ({ children }) => (
                  <thead className="bg-surface-subtle">{children}</thead>
                ),
                th: ({ children }) => (
                  <th className="border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="border-b border-subtle-border px-3 py-2 text-xs text-ink-muted">
                    {children}
                  </td>
                ),
              }}
            >
              {rulebook}
            </ReactMarkdown>
          </div>
        </div>
      ) : (
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-hairline bg-surface p-5 font-mono text-xs leading-relaxed text-ink">
          {rulebook}
        </pre>
      )}
      {trimmedReadme && <ReadmeNotesSection readme={trimmedReadme} />}
    </div>
  );
}
