"use client";

import { Check, Code2, Copy, FileText, Lock } from "lucide-react";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function RulebookViewer({
  rulebook,
  rulebookSha256,
}: {
  rulebook: string;
  rulebookSha256?: string | null;
}) {
  const [viewMode, setViewMode] = useState<"formatted" | "raw">("formatted");
  const [copied, setCopied] = useState(false);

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

  if (!rulebook || !rulebook.trim()) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-hairline bg-surface px-6 py-12 text-center">
        <FileText
          className="size-8 text-ink-muted/60"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <h2 className="text-sm font-semibold text-ink">
          Sổ này chưa đính kèm rulebook
        </h2>
        <p className="max-w-md text-xs leading-relaxed text-ink-muted">
          Khi tải sổ mới, bạn có thể đính kèm file{" "}
          <code className="font-mono text-[11px]">.md</code>/
          <code className="font-mono text-[11px]">.txt</code> hoặc dán quy tắc
          nghiệp vụ. SheetProof luôn lưu nguyên văn chỉ đọc và không tự ý ghi
          đè.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hairline bg-surface px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="gap-1 whitespace-nowrap border-info-border bg-info-bg text-info"
          >
            <Lock
              className="size-3 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Chỉ đọc 100% — giữ nguyên văn
          </Badge>
          {rulebookSha256 && (
            <span className="font-mono text-xs text-ink-muted tabular-nums">
              sha256: {rulebookSha256.slice(0, 10)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-hairline bg-recessed/60 p-0.5 text-xs">
            <button
              type="button"
              aria-pressed={viewMode === "formatted"}
              onClick={() => setViewMode("formatted")}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                viewMode === "formatted"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <FileText
                className="size-3"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Bản định dạng
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "raw"}
              onClick={() => setViewMode("raw")}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                viewMode === "raw"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              <Code2 className="size-3" strokeWidth={1.75} aria-hidden="true" />
              Văn bản thô
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleCopy()}
            className="cursor-pointer bg-surface whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check
                  className="size-3.5 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Đã sao chép
              </>
            ) : (
              <>
                <Copy
                  className="size-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Sao chép
              </>
            )}
          </Button>
        </div>
      </div>

      {viewMode === "formatted" ? (
        <div className="rounded-lg border border-hairline bg-surface p-5 text-sm leading-relaxed text-ink">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
              h1: ({ children }) => (
                <h1 className="mb-3 border-b border-hairline pb-2 text-lg font-semibold text-ink">
                  {children}
                </h1>
              ),
              h2: ({ children }) => (
                <h2 className="mt-5 mb-2 text-base font-semibold text-ink">
                  {children}
                </h2>
              ),
              h3: ({ children }) => (
                <h3 className="mt-4 mb-1.5 text-sm font-semibold text-ink">
                  {children}
                </h3>
              ),
              p: ({ children }) => (
                <p className="mb-2.5 text-sm leading-relaxed text-ink">
                  {children}
                </p>
              ),
              ul: ({ children }) => (
                <ul className="mb-3 list-disc space-y-1 pl-5 text-sm text-ink">
                  {children}
                </ul>
              ),
              ol: ({ children }) => (
                <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-ink">
                  {children}
                </ol>
              ),
              blockquote: ({ children }) => (
                <blockquote className="my-3 border-l-2 border-info bg-info-bg/50 px-3 py-2 text-sm text-ink">
                  {children}
                </blockquote>
              ),
              code: ({ children, className }) => {
                const isBlock = Boolean(className);
                if (isBlock) {
                  return (
                    <code className="block overflow-x-auto rounded-md border border-hairline bg-recessed/60 p-3 font-mono text-xs text-ink">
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
                  aria-label="Bảng quy tắc trong rulebook"
                  className="my-3 overflow-x-auto rounded-md border border-hairline"
                >
                  <table className="w-full border-collapse text-sm">
                    {children}
                  </table>
                </section>
              ),
              thead: ({ children }) => (
                <thead className="bg-recessed">{children}</thead>
              ),
              th: ({ children }) => (
                <th className="border-b border-hairline px-3 py-2 text-left text-xs font-semibold text-ink">
                  {children}
                </th>
              ),
              td: ({ children }) => (
                <td className="border-b border-hairline/70 px-3 py-2 text-xs text-ink-muted">
                  {children}
                </td>
              ),
            }}
          >
            {rulebook}
          </ReactMarkdown>
        </div>
      ) : (
        <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-hairline bg-recessed/50 p-4 font-mono text-xs leading-relaxed text-ink">
          {rulebook}
        </pre>
      )}
    </div>
  );
}
