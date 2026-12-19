"use client";

import {
  AlertTriangle,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { type DragEvent, type FormEvent, useId, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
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
  const [advancedOpen, setAdvancedOpen] = useState(false);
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
    setAdvancedOpen(false);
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
      <DialogContent className="max-h-[88vh] overflow-y-auto border-hairline bg-surface p-5 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-ink">
            Tải sổ dữ liệu mới
          </DialogTitle>
          <DialogDescription className="text-ink-muted">
            Hệ thống nạp dữ liệu phi phá hủy, giữ nguyên vết dòng nguồn và tự
            quét bẫy 0-LLM ngay khi tải lên.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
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
            <label
              htmlFor={`${baseId}-files`}
              className="block text-sm font-medium text-ink"
            >
              File dữ liệu bán hàng <span className="text-danger">*</span>
            </label>
            <p id={`${baseId}-files-hint`} className="text-xs text-ink-muted">
              Hỗ trợ <code className="font-mono text-[11px]">.xlsx</code>,{" "}
              <code className="font-mono text-[11px]">.csv</code>,{" "}
              <code className="font-mono text-[11px]">.sqlite</code>/
              <code className="font-mono text-[11px]">.db</code> (và{" "}
              <code className="font-mono text-[11px]">README.md</code> đi kèm).
              Tổng dung lượng tối đa 50 MB.
            </p>
            <button
              type="button"
              onClick={() => dataInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-4 py-5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                showFilesError
                  ? "border-danger bg-danger-bg/50"
                  : isDragging
                    ? "border-verified bg-verified-bg/60"
                    : "border-hairline bg-recessed/40 hover:bg-recessed/70"
              }`}
            >
              <Upload
                className="size-5 text-ink-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="text-sm font-medium text-ink">
                Kéo thả file vào đây hoặc nhấn để chọn
              </span>
              <span className="text-xs text-ink-muted">
                Có thể chọn nhiều file cùng lúc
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
              aria-describedby={
                showFilesError
                  ? `${baseId}-files-hint ${baseId}-files-error`
                  : `${baseId}-files-hint`
              }
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />

            {files.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs text-ink-muted tabular-nums">
                  <span>{files.length} file đã chọn</span>
                  <span
                    className={
                      totalBytes > MAX_UPLOAD_BYTES
                        ? "font-medium text-danger"
                        : ""
                    }
                  >
                    Tổng: {formatBytes(totalBytes)} / 50 MB
                  </span>
                </div>
                <ul className="max-h-32 space-y-1 overflow-y-auto rounded-md border border-hairline bg-canvas p-2">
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
              </div>
            )}

            {showFilesError && (
              <p
                id={`${baseId}-files-error`}
                className="flex items-center gap-1 text-xs font-medium text-danger"
              >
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
            <label
              htmlFor={`${baseId}-ws-id`}
              className="block text-sm font-medium text-ink"
            >
              Mã sổ dữ liệu (tùy chọn)
            </label>
            <p id={`${baseId}-ws-id-hint`} className="text-xs text-ink-muted">
              Để trống để tự sinh mã. Chỉ gồm chữ, số, &apos;.&apos;,
              &apos;-&apos;, &apos;_&apos; (không dùng &apos;..&apos;).
            </p>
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
              aria-describedby={
                showWsIdError
                  ? `${baseId}-ws-id-hint ${baseId}-ws-id-error`
                  : `${baseId}-ws-id-hint`
              }
            />
            {showWsIdError && (
              <p
                id={`${baseId}-ws-id-error`}
                className="flex items-center gap-1 text-xs font-medium text-danger"
              >
                <AlertTriangle
                  className="size-3.5 shrink-0"
                  aria-hidden="true"
                />
                {wsIdError}
              </p>
            )}
          </div>

          {/* Rulebook (file OR text, never both) */}
          <div className="space-y-2 rounded-md border border-hairline bg-recessed/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-ink">
                Rulebook nghiệp vụ (tùy chọn)
              </span>
              <div className="inline-flex rounded-md border border-hairline bg-surface p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setRulebookMode("file")}
                  className={`cursor-pointer rounded px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                    rulebookMode === "file"
                      ? "bg-primary text-primary-foreground"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Tải file (.md/.txt)
                </button>
                <button
                  type="button"
                  onClick={() => setRulebookMode("text")}
                  className={`cursor-pointer rounded px-2 py-1 font-medium whitespace-nowrap transition-colors ${
                    rulebookMode === "text"
                      ? "bg-primary text-primary-foreground"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Dán nội dung
                </button>
              </div>
            </div>
            <p className="text-xs text-ink-muted">
              Hệ thống lưu nguyên văn chỉ đọc — không tự ý sửa quy tắc nghiệp vụ
              của bạn.
            </p>

            {rulebookMode === "file" ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => rbInputRef.current?.click()}
                  className="cursor-pointer bg-surface"
                >
                  <FileText
                    className="size-3.5 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  {rulebookFile ? "Đổi file rulebook" : "Chọn file rulebook"}
                </Button>
                <input
                  ref={rbInputRef}
                  id={`${baseId}-rb-file`}
                  type="file"
                  accept=".md,.txt"
                  className="sr-only"
                  onChange={(e) => {
                    setRulebookFile(e.target.files?.[0] ?? null);
                  }}
                />
                {rulebookFile && (
                  <span className="flex min-w-0 items-center gap-1.5 rounded border border-hairline bg-surface px-2 py-1 text-xs font-mono text-ink">
                    <span className="truncate">{rulebookFile.name}</span>
                    <button
                      type="button"
                      aria-label="Bỏ file rulebook"
                      onClick={() => {
                        setRulebookFile(null);
                        if (rbInputRef.current) rbInputRef.current.value = "";
                      }}
                      className="cursor-pointer text-ink-muted hover:text-danger"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <label htmlFor={`${baseId}-rb-text`} className="sr-only">
                  Nội dung rulebook
                </label>
                <Textarea
                  id={`${baseId}-rb-text`}
                  value={rulebookText}
                  onChange={(e) => setRulebookText(e.target.value)}
                  rows={4}
                  placeholder="# Quy tắc cửa hàng&#10;- Chỉ tính đơn Hoàn thành."
                  className="bg-surface font-mono text-xs"
                />
              </div>
            )}
          </div>

          {/* Advanced options */}
          <Collapsible
            open={advancedOpen}
            onOpenChange={setAdvancedOpen}
            className="rounded-md border border-hairline bg-surface"
          >
            <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between px-3 py-2.5 text-sm font-medium text-ink hover:bg-recessed/40">
              <span>Tùy chọn nâng cao (Lịch, ngày chốt, ghi đè, view)</span>
              <ChevronDown
                className={`size-4 text-ink-muted transition-transform ${
                  advancedOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-3 border-t border-hairline px-3 py-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor={`${baseId}-as-of`}
                    className="block text-xs font-medium text-ink"
                  >
                    Ngày chốt số liệu (as_of_date)
                  </label>
                  <Input
                    id={`${baseId}-as-of`}
                    type="date"
                    value={asOfDate}
                    onChange={(e) => setAsOfDate(e.target.value)}
                    className="bg-surface font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor={`${baseId}-cal`}
                    className="block text-xs font-medium text-ink"
                  >
                    File lịch ngày lễ (.csv)
                  </label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => calInputRef.current?.click()}
                      className="cursor-pointer bg-surface"
                    >
                      {calendarFile ? "Đổi file lịch" : "Chọn calendar.csv"}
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
                        className="cursor-pointer text-xs text-ink-muted hover:text-danger"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <input
                    ref={calInputRef}
                    id={`${baseId}-cal`}
                    type="file"
                    accept=".csv"
                    className="sr-only"
                    onChange={(e) =>
                      setCalendarFile(e.target.files?.[0] ?? null)
                    }
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={overwrite}
                  onChange={(e) => setOverwrite(e.target.checked)}
                  className="mt-0.5 size-3.5 accent-ink"
                />
                <span>Ghi đè nếu mã sổ dữ liệu đã tồn tại</span>
              </label>

              <label className="flex cursor-pointer items-start gap-2 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={buildViews}
                  onChange={(e) => setBuildViews(e.target.checked)}
                  className="mt-0.5 size-3.5 accent-ink"
                />
                <span>
                  Dựng sẵn view ngữ nghĩa (tốn LLM, mặc định tắt)
                  {!llmConfigured && (
                    <span className="mt-0.5 block text-warning">
                      Chưa cấu hình LLM trong{" "}
                      <code className="font-mono text-[11px]">.env</code> — nếu
                      bật tùy chọn này máy chủ sẽ trả HTTP 503.
                    </span>
                  )}
                </span>
              </label>
            </CollapsibleContent>
          </Collapsible>

          <DialogFooter className="-mx-5 -mb-5 border-t border-hairline bg-recessed/50 px-5 py-3.5">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className="cursor-pointer bg-surface"
            >
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2
                    className="size-4 animate-spin"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Đang nạp &amp; quét bẫy…
                </>
              ) : (
                "Tạo sổ & quét bẫy"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
