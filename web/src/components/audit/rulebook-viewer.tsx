"use client";

import { Check, Code2, Copy, FileText, Lock } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import {
  createHeadingIdFactory,
  extractMarkdownHeadings,
  isSafeMarkdownHref,
} from "@/lib/markdown-doc";

function extractNodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join("");
  }
  if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return props?.children ? extractNodeText(props.children) : "";
  }
  return "";
}

function CodeBlockWithCopy({ children }: { children: ReactNode }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const raw = extractNodeText(children).replace(/\n$/, "");
    if (!raw) return;
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="group/pre relative my-4">
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={copied ? "Copied code block" : "Copy code block"}
        className="absolute top-2.5 right-2.5 inline-flex cursor-pointer items-center gap-1 rounded-md border border-subtle-border bg-surface/90 px-2 py-1 text-[10.5px] font-medium text-ink-muted opacity-0 backdrop-blur-sm transition-opacity hover:border-hairline hover:text-ink focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover/pre:opacity-100"
      >
        {copied ? (
          <>
            <Check className="size-3 text-verified" aria-hidden="true" />
            <span>Copied</span>
          </>
        ) : (
          <>
            <Copy className="size-3" aria-hidden="true" />
            <span>Copy</span>
          </>
        )}
      </button>
      <pre className="overflow-x-auto rounded-lg border border-hairline bg-code p-4 pr-16 font-mono text-xs leading-relaxed text-ink [&_code]:border-0 [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-inherit">
        {children}
      </pre>
    </div>
  );
}

export function MarkdownDocument({ content }: { content: string }) {
  const nextHeadingId = createHeadingIdFactory();

  return (
    <div className="mx-auto w-full max-w-[68ch] text-ink">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="mb-4 border-b border-subtle-border pb-2.5 font-serif text-2xl font-medium tracking-[-0.015em] text-ink">
              {children}
            </h1>
          ),
          h2: ({ children }) => {
            const id = nextHeadingId(extractNodeText(children));
            return (
              <h2
                id={id}
                className="mt-7 mb-2.5 scroll-mt-20 border-b border-subtle-border/60 pb-1.5 font-serif text-[1.2rem] font-medium tracking-[-0.01em] text-ink first:mt-0"
              >
                {children}
              </h2>
            );
          },
          h3: ({ children }) => {
            const id = nextHeadingId(extractNodeText(children));
            return (
              <h3
                id={id}
                className="mt-5 mb-1.5 scroll-mt-20 font-serif text-[1.02rem] font-medium text-ink"
              >
                {children}
              </h3>
            );
          },
          p: ({ children }) => (
            <p className="mb-3.5 text-[14px] leading-[1.7] text-ink/95">
              {children}
            </p>
          ),
          ul: ({ children }) => (
            <ul className="mb-3.5 list-disc space-y-1.5 pl-5 text-[14px] leading-[1.68] text-ink/95">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-3.5 list-decimal space-y-1.5 pl-5 text-[14px] leading-[1.68] text-ink/95">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="pl-0.5">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="my-4 rounded-r-md border-l-2 border-brand-accent bg-warm-tint/55 px-4 py-2.5 text-sm leading-relaxed text-ink [&>p:last-child]:mb-0">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-6 border-subtle-border" />,
          a: ({ href, children }) => {
            if (!isSafeMarkdownHref(href)) {
              return <span>{children}</span>;
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-brand-accent underline decoration-brand-accent/40 underline-offset-2 transition-colors hover:decoration-brand-accent"
              >
                {children}
              </a>
            );
          },
          pre: ({ children }) => (
            <CodeBlockWithCopy>{children}</CodeBlockWithCopy>
          ),
          code: ({ children }) => (
            <code className="rounded-sm border border-subtle-border bg-code px-1.5 py-0.5 font-mono text-[12.5px] text-ink">
              {children}
            </code>
          ),
          table: ({ children }) => (
            <section
              // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard scrolling region for markdown tables
              tabIndex={0}
              aria-label="Markdown table"
              className="my-4 overflow-x-auto rounded-md border border-hairline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <table className="w-full border-collapse text-sm">
                {children}
              </table>
            </section>
          ),
          thead: ({ children }) => (
            <thead className="bg-surface-subtle">{children}</thead>
          ),
          tbody: ({ children }) => (
            <tbody className="divide-y divide-subtle-border">{children}</tbody>
          ),
          tr: ({ children }) => (
            <tr className="transition-colors hover:bg-recessed/25">
              {children}
            </tr>
          ),
          th: ({ children }) => (
            <th className="border-b border-subtle-border px-3 py-2 text-left text-[11px] font-medium tracking-wider text-ink-muted uppercase whitespace-nowrap">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="px-3 py-2 text-xs leading-relaxed text-ink/90 tabular-nums">
              {children}
            </td>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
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
  const hasRulebook = Boolean(rulebook?.trim());
  const hasReadme = Boolean(readme?.trim());

  const [activeDoc, setActiveDoc] = useState<"rulebook" | "readme">(
    hasRulebook ? "rulebook" : "readme",
  );
  const [viewMode, setViewMode] = useState<"formatted" | "raw">("formatted");
  const [copied, setCopied] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);

  const effectiveDoc: "rulebook" | "readme" =
    (activeDoc === "readme" && hasReadme) || !hasRulebook
      ? "readme"
      : "rulebook";
  const activeContent = effectiveDoc === "rulebook" ? rulebook : (readme ?? "");

  const headings = useMemo(
    () => extractMarkdownHeadings(activeContent),
    [activeContent],
  );
  const showToc = viewMode === "formatted" && headings.length >= 2;
  const effectiveActiveHeadingId = activeHeadingId ?? headings[0]?.id ?? null;

  useEffect(() => {
    if (!showToc || typeof IntersectionObserver === "undefined") return;
    const elements = headings
      .map((h) => document.getElementById(h.id))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveHeadingId(visible[0].target.id);
        }
      },
      { rootMargin: "-80px 0px -70% 0px", threshold: 0 },
    );

    for (const el of elements) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [headings, showToc]);

  async function handleCopyContent() {
    if (!activeContent) return;
    try {
      await navigator.clipboard.writeText(activeContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  async function handleCopyHash() {
    if (!rulebookSha256) return;
    try {
      await navigator.clipboard.writeText(rulebookSha256);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      setCopiedHash(false);
    }
  }

  function handleSelectDoc(next: "rulebook" | "readme") {
    setActiveDoc(next);
    setCopied(false);
    setActiveHeadingId(null);
  }

  function handleTocClick(
    event: React.MouseEvent<HTMLAnchorElement>,
    id: string,
  ) {
    event.preventDefault();
    setActiveHeadingId(id);
    const el = document.getElementById(id);
    if (!el) return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "start",
    });
  }

  if (!hasRulebook && !hasReadme) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-hairline bg-surface px-6 py-12 text-center">
        <FileText
          className="size-8 text-ink-subtle"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <h2 className="font-serif text-lg font-medium text-ink">
          No rulebook or notes attached
        </h2>
        <p className="max-w-md text-xs leading-relaxed text-ink-muted">
          Attach a <code className="font-mono text-[11px]">.md</code> or{" "}
          <code className="font-mono text-[11px]">.txt</code> file — or paste
          business definitions — when creating a workspace. SheetProof preserves
          your documents verbatim as read-only.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Unified rounded-2xl toolbar matching Data Traps & Schema */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 text-xs shadow-(--shadow-card)">
        <div className="flex flex-wrap items-center gap-2.5">
          {hasRulebook && hasReadme && (
            <div className="inline-flex items-center rounded-lg border border-hairline bg-recessed p-0.5">
              <button
                type="button"
                aria-pressed={effectiveDoc === "rulebook"}
                onClick={() => handleSelectDoc("rulebook")}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  effectiveDoc === "rulebook"
                    ? "bg-surface font-medium text-ink shadow-(--shadow-pill)"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Rulebook
              </button>
              <button
                type="button"
                aria-pressed={effectiveDoc === "readme"}
                onClick={() => handleSelectDoc("readme")}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  effectiveDoc === "readme"
                    ? "bg-surface font-medium text-ink shadow-(--shadow-pill)"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Notes (README)
              </button>
            </div>
          )}

          {effectiveDoc === "rulebook" ? (
            <div className="flex flex-wrap items-center gap-1.5 text-ink-muted">
              <Lock
                className="size-3.5 shrink-0 text-info"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="font-medium text-ink">Read-only</span>
              {rulebookSha256 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyHash()}
                    title="Click to copy full SHA-256 hash"
                    className="inline-flex cursor-pointer items-center gap-1 rounded font-mono text-[11px] text-ink-subtle tabular-nums transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {copiedHash ? (
                      <>
                        <Check
                          className="size-3 text-verified"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        <span className="font-sans text-verified">
                          Copied hash
                        </span>
                      </>
                    ) : (
                      <span>sha256: {rulebookSha256.slice(0, 10)}</span>
                    )}
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-ink-muted">
              <FileText
                className="size-3.5 shrink-0 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Workspace notes · read-only</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-hairline bg-recessed p-0.5 text-xs">
            <button
              type="button"
              aria-pressed={viewMode === "formatted"}
              onClick={() => setViewMode("formatted")}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewMode === "formatted"
                  ? "bg-surface font-medium text-ink shadow-(--shadow-pill)"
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
              className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewMode === "raw"
                  ? "bg-surface font-medium text-ink shadow-(--shadow-pill)"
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
            onClick={() => void handleCopyContent()}
            className="h-7 cursor-pointer rounded-md border border-subtle-border px-2.5 text-xs text-ink-muted hover:border-hairline hover:bg-recessed hover:text-ink whitespace-nowrap"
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
        showToc ? (
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_220px] lg:items-start lg:gap-8">
            <article className="min-w-0 rounded-2xl border border-hairline bg-surface px-6 py-7 shadow-(--shadow-card) sm:px-10">
              <MarkdownDocument content={activeContent} />
            </article>

            <nav
              aria-label="On this page"
              className="hidden lg:sticky lg:top-20 lg:block"
            >
              <p className="mb-2.5 text-[11px] font-medium tracking-wider text-ink-muted uppercase">
                On this page
              </p>
              <ul className="space-y-1 border-l border-subtle-border">
                {headings.map((h) => {
                  const isActive = effectiveActiveHeadingId === h.id;
                  return (
                    <li key={h.id}>
                      <a
                        href={`#${h.id}`}
                        onClick={(e) => handleTocClick(e, h.id)}
                        className={`-ml-px block border-l py-1 pr-1 leading-snug transition-colors ${
                          h.level === 3
                            ? "pl-5 text-[11.5px]"
                            : "pl-3 text-xs font-medium"
                        } ${
                          isActive
                            ? "border-brand-accent text-ink"
                            : "border-transparent text-ink-muted hover:border-hairline hover:text-ink"
                        }`}
                      >
                        {h.text}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>
        ) : (
          <article className="w-full rounded-2xl border border-hairline bg-surface px-6 py-7 shadow-(--shadow-card) sm:px-10">
            <MarkdownDocument content={activeContent} />
          </article>
        )
      ) : (
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-2xl border border-hairline bg-surface p-5 font-mono text-xs leading-relaxed text-ink shadow-(--shadow-card)">
          {activeContent}
        </pre>
      )}
    </div>
  );
}
