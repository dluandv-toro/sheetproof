"use client";

import {
  AlertTriangle,
  ArrowRight,
  Database,
  FileSearch,
  Lock,
  Plus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { SemanticLayerBadge } from "@/components/sheetproof/status-badge";
import { useWorkspaceShell } from "@/components/sheetproof/workspace-shell";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

export function WorkspaceHome() {
  const { workspaces, loadingWorkspaces, openUpload, requestDelete } =
    useWorkspaceShell();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Kiểm toán &amp; Bẫy dữ liệu bán lẻ
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            Chọn một sổ dữ liệu để rà soát bẫy tự động (0 LLM), đối chiếu dấu
            vết nhãn trạng thái và đọc rulebook nguyên văn trước khi đặt câu
            hỏi.
          </p>
        </div>

        <Button
          type="button"
          onClick={openUpload}
          className="cursor-pointer whitespace-nowrap"
        >
          <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Tải sổ mới
        </Button>
      </div>

      {loadingWorkspaces && workspaces.length === 0 ? (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="h-32 animate-pulse rounded-lg border border-hairline bg-surface" />
          <div className="h-32 animate-pulse rounded-lg border border-hairline bg-surface" />
        </div>
      ) : workspaces.length === 0 ? (
        <div className="space-y-6 rounded-lg border border-hairline bg-surface p-6">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-ink">
              Chưa có sổ dữ liệu nào
            </h2>
            <p className="max-w-xl text-sm text-ink-muted">
              Tải lên file Excel{" "}
              <code className="font-mono text-xs text-ink">.xlsx</code>, CSV
              hoặc SQLite bán hàng. SheetProof sẽ nạp phi phá hủy vào DuckDB 2.0
              và quét cảnh báo ngay trong vài giây.
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-md border border-hairline bg-canvas p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <FileSearch
                  className="size-4 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Quét bẫy 0-LLM
              </div>
              <p className="text-xs leading-relaxed text-ink-muted">
                Tách dòng tổng cộng/footer sang bảng{" "}
                <code className="font-mono text-[11px] text-ink">
                  __excluded
                </code>{" "}
                và phát hiện nhãn trạng thái mơ hồ.
              </p>
            </div>
            <div className="rounded-md border border-hairline bg-canvas p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Database
                  className="size-4 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Bằng chứng SQL
              </div>
              <p className="text-xs leading-relaxed text-ink-muted">
                Mỗi câu trả lời đều kèm SQL thực thi thật, bảng kết quả và quy
                tắc áp dụng.
              </p>
            </div>
            <div className="rounded-md border border-hairline bg-canvas p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Lock
                  className="size-4 text-verified"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Sandbox chỉ đọc
              </div>
              <p className="text-xs leading-relaxed text-ink-muted">
                Chặn tuyệt đối lệnh ghi, ATTACH, COPY, đọc file và không tự sửa
                rulebook của bạn.
              </p>
            </div>
          </div>

          <div>
            <Button
              type="button"
              onClick={openUpload}
              className="cursor-pointer"
            >
              <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Tải sổ dữ liệu đầu tiên
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {workspaces.map((ws) => (
            <article
              key={ws.workspace_id}
              className="flex flex-col justify-between gap-4 rounded-lg border border-hairline bg-surface p-4 transition-colors hover:border-verified-border"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Database
                      className="size-4 shrink-0 text-verified"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <Link
                      href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
                      className="truncate font-mono text-base font-semibold text-ink hover:text-verified focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {ws.workspace_id}
                    </Link>
                  </div>

                  <button
                    type="button"
                    aria-label={`Xóa sổ ${ws.workspace_id}`}
                    onClick={() => requestDelete(ws.workspace_id)}
                    className="shrink-0 cursor-pointer rounded p-1 text-ink-muted hover:bg-danger-bg hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2
                      className="size-4"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted tabular-nums">
                  <span>{formatNumber(ws.table_count)} bảng chính</span>
                  <span>
                    {ws.has_rulebook ? "Có rulebook" : "Không có rulebook"}
                  </span>
                  {ws.high_trap_count > 0 && (
                    <span className="inline-flex items-center gap-1 font-medium text-danger whitespace-nowrap">
                      <ShieldAlert
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      {formatNumber(ws.high_trap_count)} cần xử lý
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${
                      ws.trap_count > 0 ? "text-warning" : "text-verified"
                    }`}
                  >
                    {ws.trap_count > 0 && (
                      <AlertTriangle
                        className="size-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    {formatNumber(ws.trap_count)} cảnh báo
                  </span>
                </div>

                <SemanticLayerBadge semantic={ws.semantic_layer} />
              </div>

              <div className="flex items-center justify-end border-t border-hairline/80 pt-3">
                <Link
                  href={`/workspaces/${encodeURIComponent(ws.workspace_id)}`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink hover:text-verified focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Mở kiểm tra dữ liệu
                  <ArrowRight
                    className="size-3.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
