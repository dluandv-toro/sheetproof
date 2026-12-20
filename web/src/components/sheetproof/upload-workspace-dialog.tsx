"use client";

import {
  AlertTriangle,
  Calendar,
  CornerDownLeft,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Loader2,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import { type DragEvent, type FormEvent, useId, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError, createWorkspace } from "@/lib/api";
import type { WorkspaceDetail } from "@/lib/types";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const WORKSPACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ALLOWED_DATA_EXTS = new Set([
  ".xlsx",
  ".csv",
  ".db",
  ".sqlite",
  ".sqlite3",
  ".md",
]);

type OptionPanel = "rulebook" | "calendar" | "advanced" | null;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
}

function InfoHelp({ label, content }: { label: string; content: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-muted/70 transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        <HelpCircle
          className="size-3.5"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs leading-relaxed">
        {content}
      </TooltipContent>
    </Tooltip>
  );
}

export function UploadWorkspaceDialog({
  open,
  onOpenChange,
  llmConfigured,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  llmConfigured: boolean;
  onCreated: (ws: WorkspaceDetail) => void;
}) {
  const baseId = useId();
  const dataInputRef = useRef<HTMLInputElement>(null);
  const rbInputRef = useRef<HTMLInputElement>(null);
  const calInputRef = useRef<HTMLInputElement>(null);

  const [files, setFiles] = useState<File[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [rulebookMode, setRulebookMode] = useState<"file" | "text">("file");
  const [rulebookFile, setRulebookFile] = useState<File | null>(null);
  const [rulebookText, setRulebookText] = useState("");
  const [calendarFile, setCalendarFile] = useState<File | null>(null);
  const [asOfDate, setAsOfDate] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [buildViews, setBuildViews] = useState(false);
  const [activePanel, setActivePanel] = useState<OptionPanel>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const totalBytes =
    files.reduce((sum, f) => sum + f.size, 0) +
    (rulebookMode === "file" && rulebookFile ? rulebookFile.size : 0) +
    (calendarFile ? calendarFile.size : 0);

  const hasTabular = files.some((f) => {
    const ext = getExt(f.name);
    return ext !== ".md" && ALLOWED_DATA_EXTS.has(ext);
  });

  const wsIdTrimmed = workspaceId.trim();
  const wsIdError =
    wsIdTrimmed.length > 0 &&
    (wsIdTrimmed.includes("..") || !WORKSPACE_ID_RE.test(wsIdTrimmed))
      ? "Mã sổ chỉ gồm chữ, số, '.', '-', '_' (tối đa 64 ký tự, không chứa '..')."
      : null;

  const filesError =
    files.length === 0
      ? "Vui lòng chọn ít nhất một file dữ liệu (.xlsx, .csv, .sqlite)."
      : !hasTabular
        ? "Cần ít nhất một file bảng dữ liệu (.xlsx, .csv, .db, .sqlite, .sqlite3)."
        : totalBytes > MAX_UPLOAD_BYTES
          ? `Tổng dung lượng ${formatBytes(totalBytes)} vượt giới hạn 50 MB.`
          : null;

  const showFilesError = Boolean((submitted || touched.files) && filesError);
  const showWsIdError = Boolean(
    (submitted || touched.workspaceId) && wsIdError,
  );

  const hasRulebook = Boolean(
    (rulebookMode === "file" && rulebookFile) ||
      (rulebookMode === "text" && rulebookText.trim()),
  );
  const hasCalendar = Boolean(asOfDate.trim() || calendarFile);
  const hasAdvanced = overwrite || buildViews;

  function togglePanel(panel: Exclude<OptionPanel, null>) {
    setActivePanel((prev) => (prev === panel ? null : panel));
  }

  function addFiles(incoming: FileList | File[]) {
    const next = Array.from(incoming);
    if (next.length === 0) return;
    setFiles((prev) => [...prev, ...next]);
    setTouched((prev) => ({ ...prev, files: true }));
    setServerError(null);
  }

  function handleDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  }

  function resetForm() {
    setFiles([]);
    setWorkspaceId("");
    setRulebookMode("file");
    setRulebookFile(null);
    setRulebookText("");
    setCalendarFile(null);
    setAsOfDate("");
    setOverwrite(false);
    setBuildViews(false);
    setActivePanel(null);
    setTouched({});
    setSubmitted(false);
    setServerError(null);
    if (dataInputRef.current) dataInputRef.current.value = "";
    if (rbInputRef.current) rbInputRef.current.value = "";
    if (calInputRef.current) calInputRef.current.value = "";
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);

    if (filesError || wsIdError) return;

    const fd = new FormData();
    for (const f of files) {
      fd.append("files", f);
    }
    if (wsIdTrimmed) {
      fd.append("workspace_id", wsIdTrimmed);
    }
    if (rulebookMode === "file" && rulebookFile) {
      fd.append("rulebook_file", rulebookFile);
    } else if (rulebookMode === "text" && rulebookText.trim()) {
      fd.append("rulebook_text", rulebookText);
    }
    if (calendarFile) {
      fd.append("calendar_file", calendarFile);
    }
    if (asOfDate.trim()) {
      fd.append("as_of_date", asOfDate.trim());
    }
    fd.append("overwrite", overwrite ? "true" : "false");
    fd.append("build_views", buildViews ? "true" : "false");
    fd.append("build_debts", "false");

    setSubmitting(true);
    try {
      const created = await createWorkspace(fd);
      resetForm();
      onOpenChange(false);
      onCreated(created);
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.detail);
      } else {
        setServerError("Không thể tải sổ dữ liệu lên. Vui lòng thử lại.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!submitting) {
          if (!nextOpen) setServerError(null);
          onOpenChange(nextOpen);
        }
      }}
    >
      {/* Dub.co–inspired clean compact modal */}
      <DialogContent className="max-h-[88vh] gap-0 overflow-hidden border-hairline bg-surface p-0 sm:max-w-lg">
        <DialogHeader className="border-b border-subtle-border px-5 py-4">
          <DialogTitle className="text-base font-semibold text-ink">
            Tải sổ dữ liệu mới
          </DialogTitle>
          <DialogDescription className="text-xs text-ink-muted">
            Hỗ trợ Excel (.xlsx), CSV và SQLite — tự động kiểm tra lỗi dữ liệu
            sau khi tải lên.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col" noValidate>
          <div className="max-h-[60vh] space-y-4 overflow-y-auto px-5 py-4">
            {serverError && (
              <Alert className="border-danger-border bg-danger-bg text-danger">
                <AlertTriangle
                  className="size-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <AlertTitle>Không thể tạo sổ dữ liệu</AlertTitle>
                <AlertDescription className="text-danger/90">
                  {serverError}
                </AlertDescription>
              </Alert>
            )}

            {/* Data files */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor={`${baseId}-files`}
                  className="text-sm font-medium text-ink"
                >
                  File dữ liệu <span className="text-danger">*</span>
                </label>
                <InfoHelp
                  label="Thông tin định dạng file"
                  content="Chấp nhận .xlsx, .csv, .sqlite, .db (kèm README.md nếu có). Có thể chọn nhiều file, tối đa 50 MB."
                />
              </div>

              <button
                type="button"
                onClick={() => dataInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-dashed px-4 py-4 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  showFilesError
                    ? "border-danger bg-danger-bg/50"
                    : isDragging
                      ? "border-verified bg-verified-bg/60"
                      : "border-hairline bg-[#fafaf8] hover:bg-recessed/55"
                }`}
              >
                <Upload
                  className="size-4 shrink-0 text-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-xs font-medium text-ink">
                  Kéo thả file vào đây hoặc nhấn để chọn
                </span>
              </button>

              <input
                ref={dataInputRef}
                id={`${baseId}-files`}
                type="file"
                multiple
                accept=".xlsx,.csv,.db,.sqlite,.sqlite3,.md"
                className="sr-only"
                aria-invalid={showFilesError}
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files);
                  e.target.value = "";
                }}
              />

              {files.length > 0 && (
                <ul className="max-h-28 space-y-1 overflow-y-auto rounded-md border border-subtle-border bg-[#fafaf8] p-2">
                  {files.map((f, idx) => (
                    <li
                      key={`${f.name}-${f.size}-${idx}`}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 text-ink">
                        <FileSpreadsheet
                          className="size-3.5 shrink-0 text-verified"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="truncate font-mono">{f.name}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-ink-muted tabular-nums">
                        <span>{formatBytes(f.size)}</span>
                        <button
                          type="button"
                          aria-label={`Bỏ file ${f.name}`}
                          onClick={() =>
                            setFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="cursor-pointer rounded p-0.5 text-ink-muted hover:bg-recessed hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {showFilesError && (
                <p className="flex items-center gap-1 text-xs font-medium text-danger">
                  <AlertTriangle
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  {filesError}
                </p>
              )}
            </div>

            {/* Workspace ID */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor={`${baseId}-ws-id`}
                  className="text-sm font-medium text-ink"
                >
                  Tên sổ{" "}
                  <span className="text-ink-muted font-normal">(tùy chọn)</span>
                </label>
                <InfoHelp
                  label="Quy tắc đặt tên sổ"
                  content="Để trống để hệ thống tự đặt tên. Chỉ dùng chữ, số, '.', '-', '_' (tối đa 64 ký tự, không chứa '..')."
                />
              </div>

              <Input
                id={`${baseId}-ws-id`}
                value={workspaceId}
                onChange={(e) => {
                  setWorkspaceId(e.target.value);
                  setServerError(null);
                }}
                onBlur={() =>
                  setTouched((prev) => ({ ...prev, workspaceId: true }))
                }
                placeholder="Ví dụ: shop_thang_07"
                className="bg-surface font-mono text-sm"
                aria-invalid={showWsIdError}
              />

              {showWsIdError && (
                <p className="flex items-center gap-1 text-xs font-medium text-danger">
                  <AlertTriangle
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  {wsIdError}
                </p>
              )}
            </div>

            {/* Dynamic compact option drawer opened via bottom Dub.co pills */}
            {activePanel === "rulebook" && (
              <div className="space-y-2.5 rounded-lg border border-subtle-border bg-[#fafaf8] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-ink">
                      Rulebook nghiệp vụ
                    </span>
                    <InfoHelp
                      label="Thông tin rulebook"
                      content="Lưu nguyên văn chỉ đọc để đối chiếu khi trả lời câu hỏi."
                    />
                  </div>
                  <div className="inline-flex rounded-md border border-subtle-border bg-recessed/70 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setRulebookMode("file")}
                      className={`cursor-pointer rounded px-2 py-0.5 font-medium transition-colors ${
                        rulebookMode === "file"
                          ? "bg-surface text-ink shadow-[0_1px_2px_rgba(19,42,46,0.08)]"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      File
                    </button>
                    <button
                      type="button"
                      onClick={() => setRulebookMode("text")}
                      className={`cursor-pointer rounded px-2 py-0.5 font-medium transition-colors ${
                        rulebookMode === "text"
                          ? "bg-surface text-ink shadow-[0_1px_2px_rgba(19,42,46,0.08)]"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      Dán
                    </button>
                  </div>
                </div>

                {rulebookMode === "file" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => rbInputRef.current?.click()}
                      className="h-7 cursor-pointer bg-surface text-xs"
                    >
                      <FileText className="size-3.5" aria-hidden="true" />
                      {rulebookFile ? "Đổi file (.md/.txt)" : "Chọn .md / .txt"}
                    </Button>
                    <input
                      ref={rbInputRef}
                      type="file"
                      accept=".md,.txt"
                      className="sr-only"
                      onChange={(e) =>
                        setRulebookFile(e.target.files?.[0] ?? null)
                      }
                    />
                    {rulebookFile && (
                      <span className="inline-flex items-center gap-1.5 rounded border border-hairline bg-surface px-2 py-0.5 font-mono text-[11px] text-ink">
                        <span className="max-w-[180px] truncate">
                          {rulebookFile.name}
                        </span>
                        <button
                          type="button"
                          aria-label="Bỏ file rulebook"
                          onClick={() => {
                            setRulebookFile(null);
                            if (rbInputRef.current)
                              rbInputRef.current.value = "";
                          }}
                          className="cursor-pointer text-ink-muted hover:text-danger"
                        >
                          <X className="size-3" aria-hidden="true" />
                        </button>
                      </span>
                    )}
                  </div>
                ) : (
                  <Textarea
                    value={rulebookText}
                    onChange={(e) => setRulebookText(e.target.value)}
                    rows={3}
                    placeholder="# Quy tắc cửa hàng&#10;- Chỉ tính đơn Hoàn thành."
                    className="bg-surface font-mono text-xs"
                  />
                )}
              </div>
            )}

            {activePanel === "calendar" && (
              <div className="grid gap-3 rounded-lg border border-subtle-border bg-[#fafaf8] p-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor={`${baseId}-as-of`}
                    className="block text-xs font-medium text-ink"
                  >
                    Ngày chốt số liệu
                  </label>
                  <Input
                    id={`${baseId}-as-of`}
                    type="date"
                    value={asOfDate}
                    onChange={(e) => setAsOfDate(e.target.value)}
                    className="h-8 bg-surface font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <span className="block text-xs font-medium text-ink">
                    Lịch ngày lễ (.csv)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => calInputRef.current?.click()}
                      className="h-8 cursor-pointer bg-surface text-xs"
                    >
                      {calendarFile ? calendarFile.name : "Chọn calendar.csv"}
                    </Button>
                    {calendarFile && (
                      <button
                        type="button"
                        aria-label="Bỏ file lịch"
                        onClick={() => {
                          setCalendarFile(null);
                          if (calInputRef.current) {
                            calInputRef.current.value = "";
                          }
                        }}
                        className="cursor-pointer text-ink-muted hover:text-danger"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <input
                    ref={calInputRef}
                    type="file"
                    accept=".csv"
                    className="sr-only"
                    onChange={(e) =>
                      setCalendarFile(e.target.files?.[0] ?? null)
                    }
                  />
                </div>
              </div>
            )}

            {activePanel === "advanced" && (
              <div className="space-y-2.5 rounded-lg border border-subtle-border bg-[#fafaf8] p-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={overwrite}
                    onChange={(e) => setOverwrite(e.target.checked)}
                    className="size-3.5 accent-ink"
                  />
                  <span>Ghi đè nếu tên sổ đã tồn tại</span>
                </label>

                <label className="flex cursor-pointer items-start gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={buildViews}
                    onChange={(e) => setBuildViews(e.target.checked)}
                    className="mt-0.5 size-3.5 accent-ink"
                  />
                  <span>
                    Tạo sẵn bảng tối ưu truy vấn (dùng LLM, mặc định tắt)
                    {!llmConfigured && (
                      <span className="mt-0.5 block text-[11px] text-warning">
                        Chưa cấu hình LLM trong <code>.env</code> — bật sẽ trả
                        lỗi 503.
                      </span>
                    )}
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* Dub.co–style bottom option pills + primary submit */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle-border bg-[#fafaf8] px-5 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={activePanel === "rulebook"}
                onClick={() => togglePanel("rulebook")}
                className={`relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  activePanel === "rulebook"
                    ? "border-ink/30 bg-surface font-medium text-ink shadow-xs"
                    : "border-hairline bg-surface/80 text-ink-muted hover:text-ink"
                }`}
              >
                <FileText className="size-3" aria-hidden="true" />
                Rulebook
                {hasRulebook && (
                  <span
                    className="size-1.5 rounded-full bg-verified"
                    aria-hidden="true"
                  />
                )}
              </button>

              <button
                type="button"
                aria-pressed={activePanel === "calendar"}
                onClick={() => togglePanel("calendar")}
                className={`relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  activePanel === "calendar"
                    ? "border-ink/30 bg-surface font-medium text-ink shadow-xs"
                    : "border-hairline bg-surface/80 text-ink-muted hover:text-ink"
                }`}
              >
                <Calendar className="size-3" aria-hidden="true" />
                Lịch
                {hasCalendar && (
                  <span
                    className="size-1.5 rounded-full bg-verified"
                    aria-hidden="true"
                  />
                )}
              </button>

              <button
                type="button"
                aria-pressed={activePanel === "advanced"}
                onClick={() => togglePanel("advanced")}
                className={`relative inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  activePanel === "advanced"
                    ? "border-ink/30 bg-surface font-medium text-ink shadow-xs"
                    : "border-hairline bg-surface/80 text-ink-muted hover:text-ink"
                }`}
              >
                <SlidersHorizontal className="size-3" aria-hidden="true" />
                Nâng cao
                {hasAdvanced && (
                  <span
                    className="size-1.5 rounded-full bg-verified"
                    aria-hidden="true"
                  />
                )}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onClick={() => onOpenChange(false)}
                className="h-7 cursor-pointer text-xs text-ink-muted hover:bg-recessed hover:text-ink"
              >
                Hủy
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting}
                className="h-7 cursor-pointer gap-1 px-3 text-xs"
              >
                {submitting ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    Đang tải…
                  </>
                ) : (
                  <>
                    <span>Tải lên</span>
                    <CornerDownLeft className="size-3" aria-hidden="true" />
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
