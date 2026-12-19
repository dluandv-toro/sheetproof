"use client";

import {
  ArrowRight,
  CornerDownLeft,
  Database,
  Plus,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useWorkspaceShell } from "@/components/sheetproof/workspace-shell";
import { formatNumber } from "@/lib/format";
import type { InferenceMode } from "@/lib/types";

export function WorkspaceHome() {
  const router = useRouter();
  const { workspaces, loadingWorkspaces, openUpload, requestDelete } =
    useWorkspaceShell();

  const isComposingRef = useRef(false);
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<InferenceMode>("fast");
  const [selectedWs, setSelectedWs] = useState("");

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

  function submitPrompt() {
    if (workspaces.length === 0) {
      openUpload();
      return;
    }
    const q = question.trim();
    const targetWs = selectedWs || workspaces[0]?.workspace_id;
    if (!q || !targetWs) return;
    router.push(
      `/workspaces/${encodeURIComponent(targetWs)}/ask?q=${encodeURIComponent(q)}&mode=${mode}`,
    );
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
      submitPrompt();
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    submitPrompt();
  }

  const activeWsId = selectedWs || workspaces[0]?.workspace_id || "";

  return (
    <div className="bg-ledger-grid min-h-screen px-4 py-12 sm:px-8 sm:py-20">
      <div className="mx-auto max-w-2xl space-y-6">
        {/* Centered headline */}
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Bạn muốn kiểm chứng số liệu gì?
          </h1>
        </div>

        {/* Hex-inspired floating prompt box */}
        <form
          onSubmit={handleFormSubmit}
          className="rounded-xl border border-hairline bg-surface shadow-[0_2px_16px_rgba(19,42,46,0.06)] transition-colors focus-within:border-ink/35"
        >
          <label htmlFor="home-ask-input" className="sr-only">
            Câu hỏi tiếng Việt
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
                ? "Đặt câu hỏi tiếng Việt trên sổ bán hàng…"
                : "Tải lên file Excel/CSV bán hàng để bắt đầu hỏi đáp…"
            }
            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-sm leading-relaxed text-ink placeholder:text-ink-muted/70 focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-1 pb-2.5">
            {/* Left segmented mode toggle */}
            <fieldset className="inline-flex items-center rounded-md border border-subtle-border bg-recessed/70 p-0.5 text-xs">
              <legend className="sr-only">Chế độ suy luận</legend>
              <button
                type="button"
                aria-pressed={mode === "fast"}
                onClick={() => setMode("fast")}
                className={`cursor-pointer rounded px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                  mode === "fast"
                    ? "bg-surface text-ink shadow-[0_1px_2px_rgba(19,42,46,0.08)]"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Nhanh
              </button>
              <button
                type="button"
                aria-pressed={mode === "thorough"}
                onClick={() => setMode("thorough")}
                className={`cursor-pointer rounded px-2.5 py-1 font-medium whitespace-nowrap transition-colors ${
                  mode === "thorough"
                    ? "bg-surface text-ink shadow-[0_1px_2px_rgba(19,42,46,0.08)]"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Sâu
              </button>
            </fieldset>

            {/* Right workspace selector + arrow submit */}
            <div className="flex items-center gap-2">
              {workspaces.length > 0 ? (
                <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                  <Database
                    className="size-3.5 shrink-0 text-verified"
                    strokeWidth={1.6}
                    aria-hidden="true"
                  />
                  <label htmlFor="home-ws-select" className="sr-only">
                    Chọn sổ dữ liệu
                  </label>
                  <select
                    id="home-ws-select"
                    value={activeWsId}
                    onChange={(e) => setSelectedWs(e.target.value)}
                    className="cursor-pointer bg-transparent pr-1 font-mono text-xs font-medium text-ink focus:outline-none"
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.workspace_id} value={ws.workspace_id}>
                        {ws.workspace_id}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={openUpload}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-verified hover:underline"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  Tải sổ mới
                </button>
              )}

              <button
                type="submit"
                aria-label="Gửi câu hỏi"
                disabled={workspaces.length > 0 && !question.trim()}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-recessed disabled:text-ink-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CornerDownLeft
                  className="size-3.5"
                  strokeWidth={1.9}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
        </form>

        {/* Dashed hairline trust note */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-hairline bg-surface/80 px-4 py-3 text-xs text-ink-muted">
          <p className="min-w-0 leading-relaxed">
            <span className="font-medium text-ink">
              Kết quả luôn đối chiếu bằng chứng SQL &amp; cảnh báo bẫy dữ liệu
            </span>{" "}
            — mọi truy vấn chạy trong DuckDB chỉ đọc.
          </p>
          {activeWsId && (
            <Link
              href={`/workspaces/${encodeURIComponent(activeWsId)}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink whitespace-nowrap hover:bg-recessed/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Kiểm tra bẫy dữ liệu
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          )}
        </div>

        {/* Clean divider + flat workspace directory */}
        <div className="pt-4 space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-hairline/80" />
            <span className="text-[11px] font-medium tracking-wider text-ink-muted uppercase">
              Sổ dữ liệu
            </span>
            <div className="h-px flex-1 bg-hairline/80" />
          </div>

          {loadingWorkspaces && workspaces.length === 0 ? (
            <div className="h-14 animate-pulse rounded-lg border border-hairline bg-surface" />
          ) : workspaces.length === 0 ? (
            <div className="rounded-lg border border-hairline bg-surface px-4 py-5 text-center text-xs text-ink-muted">
              Chưa có sổ dữ liệu nào.{" "}
              <button
                type="button"
                onClick={openUpload}
                className="cursor-pointer font-medium text-verified underline underline-offset-2"
              >
                Tải sổ dữ liệu đầu tiên
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-subtle-border overflow-hidden rounded-lg border border-hairline bg-surface">
              {workspaces.map((ws) => (
                <li
                  key={ws.workspace_id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-recessed/35"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Database
                      className="size-4 shrink-0 text-verified"
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <Link
                      href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
                      className="truncate font-mono text-sm font-semibold text-ink hover:text-verified focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {ws.workspace_id}
                    </Link>
                    <span className="text-xs text-ink-muted tabular-nums whitespace-nowrap">
                      {formatNumber(ws.table_count)} bảng
                    </span>
                    {ws.trap_count > 0 && (
                      <span
                        className={`inline-flex items-center gap-1 text-xs tabular-nums whitespace-nowrap ${
                          ws.high_trap_count > 0
                            ? "text-danger"
                            : "text-warning"
                        }`}
                      >
                        <span
                          className={`size-1.5 rounded-full ${
                            ws.high_trap_count > 0 ? "bg-danger" : "bg-warning"
                          }`}
                          aria-hidden="true"
                        />
                        {formatNumber(ws.trap_count)} cảnh báo
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <Link
                      href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
                      className="font-medium text-ink-muted hover:text-ink"
                    >
                      Kiểm tra
                    </Link>
                    <Link
                      href={`/workspaces/${encodeURIComponent(ws.workspace_id)}/ask`}
                      className="font-medium text-verified hover:underline"
                    >
                      Hỏi đáp
                    </Link>
                    <button
                      type="button"
                      aria-label={`Xóa sổ ${ws.workspace_id}`}
                      onClick={() => requestDelete(ws.workspace_id)}
                      className="cursor-pointer rounded p-1 text-ink-muted/70 hover:bg-danger-bg hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Trash2
                        className="size-3.5"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
