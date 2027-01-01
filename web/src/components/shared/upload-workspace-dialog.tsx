"use client";

import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarDays,
  Check,
  ChevronDown,
  CornerDownLeft,
  FileSpreadsheet,
  FileText,
  Info,
  Loader2,
  Plus,
  Upload,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  type DragEvent,
  type FormEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  DUCKDB_DEMO_STAGE_LABELS,
  DUCKDB_UPLOAD_STAGE_LABELS,
  type DuckDbLoadStage,
  loadDemoRetailWorkspaceLazy,
} from "@/adapters/browser-stages";
import { useExecutionAdapter } from "@/adapters/context";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, UploadAbortedError } from "@/lib/api";
import { EDITORIAL_EASE } from "@/lib/motion";
import type { WorkspaceDetail } from "@/lib/types";
import {
  classifyUploadFileRole,
  getUploadFileExt,
  toMarkdownFilename,
  type UploadFileRole,
} from "@/lib/upload-files";
import { computePerFileProgress } from "@/lib/upload-progress";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const WORKSPACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SERVER_TABULAR_EXTS = new Set([
  ".xlsx",
  ".csv",
  ".db",
  ".sqlite",
  ".sqlite3",
]);
const BROWSER_TABULAR_EXTS = new Set([".xlsx", ".csv", ".parquet"]);
const SERVER_ONLY_BROWSER_EXTS = new Set([
  ".xls",
  ".db",
  ".sqlite",
  ".sqlite3",
]);

type FileRole = UploadFileRole;

const ROLE_META: Record<FileRole, { label: string; dotClass: string }> = {
  data: {
    label: "Sales data",
    dotClass: "bg-verified",
  },
  rulebook: {
    label: "Rulebook",
    dotClass: "bg-info",
  },
  calendar: {
    label: "Calendar",
    dotClass: "bg-warning",
  },
  readme: {
    label: "Notes",
    dotClass: "bg-ink-muted/60",
  },
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const getExt = getUploadFileExt;

function classifyFileRole(file: File): FileRole | null {
  return classifyUploadFileRole(file.name);
}

function slugifyWorkspaceId(fileName: string): string {
  const dotIdx = fileName.lastIndexOf(".");
  const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const ascii = stem
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const trimmed = ascii.slice(0, 64).replace(/_+$/g, "");
  if (!trimmed) return "";
  return /^[a-z0-9]/.test(trimmed) ? trimmed : `s_${trimmed}`.slice(0, 64);
}

function fileKey(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export function UploadWorkspaceDialog({
  open,
  onOpenChange,
  initialFiles,
  onInitialFilesConsumed,
  llmConfigured,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialFiles?: File[];
  onInitialFilesConsumed?: () => void;
  llmConfigured: boolean;
  onCreated: (ws: WorkspaceDetail) => void;
}) {
  const adapter = useExecutionAdapter();
  const isBrowserMode = adapter.mode === "browser";
  const baseId = useId();
  const dropInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [dataFiles, setDataFiles] = useState<File[]>([]);
  const [readmeFiles, setReadmeFiles] = useState<File[]>([]);
  const [rulebookFile, setRulebookFile] = useState<File | null>(null);
  const [calendarFile, setCalendarFile] = useState<File | null>(null);
  const [showRulebookPaste, setShowRulebookPaste] = useState(false);
  const [rulebookText, setRulebookText] = useState("");
  const [showNotesPaste, setShowNotesPaste] = useState(false);
  const [notesText, setNotesText] = useState("");
  const [dropNotices, setDropNotices] = useState<string[]>([]);

  const [workspaceId, setWorkspaceId] = useState("");
  const [wsIdManuallyEdited, setWsIdManuallyEdited] = useState(false);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [asOfDate, setAsOfDate] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [buildViews, setBuildViews] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadPhase, setUploadPhase] = useState<
    "idle" | "uploading" | "processing"
  >("idle");
  const [wasmStage, setWasmStage] = useState<DuckDbLoadStage | null>(null);
  const [wasmSource, setWasmSource] = useState<"demo" | "upload">("upload");
  const [processingElapsedSec, setProcessingElapsedSec] = useState(0);
  const [uploadBytes, setUploadBytes] = useState({ loaded: 0, total: 0 });
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (uploadPhase !== "processing") {
      setProcessingElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setProcessingElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [uploadPhase]);

  const effectiveRulebookText = rulebookFile ? "" : rulebookText;
  const allEntries: Array<{ role: FileRole; file: File; index: number }> = [
    ...dataFiles.map((file, index) => ({ role: "data" as const, file, index })),
    ...(rulebookFile
      ? [{ role: "rulebook" as const, file: rulebookFile, index: 0 }]
      : []),
    ...(calendarFile
      ? [{ role: "calendar" as const, file: calendarFile, index: 0 }]
      : []),
    ...readmeFiles.map((file, index) => ({
      role: "readme" as const,
      file,
      index,
    })),
  ];

  const totalFileCount = allEntries.length;
  const totalBytes = allEntries.reduce(
    (sum, entry) => sum + entry.file.size,
    0,
  );
  const progressSnapshot = computePerFileProgress(
    allEntries.map((e) => e.file.size),
    uploadBytes.loaded,
    uploadBytes.total || totalBytes,
  );
  const exceedsSizeLimit = totalBytes > MAX_UPLOAD_BYTES;

  const hasTabular = dataFiles.some((f) =>
    (isBrowserMode ? BROWSER_TABULAR_EXTS : SERVER_TABULAR_EXTS).has(
      getExt(f.name),
    ),
  );
  const wsIdTrimmed = workspaceId.trim();
  const wsIdError =
    wsIdTrimmed.length > 0 &&
    (wsIdTrimmed.includes("..") || !WORKSPACE_ID_RE.test(wsIdTrimmed))
      ? "Use letters, digits, '.', '-', or '_' (max 64 chars, no '..')."
      : null;

  const filesError = !hasTabular
    ? isBrowserMode
      ? "Attach at least one data file (.xlsx, .csv, or .parquet)."
      : "Attach at least one data file (.xlsx, .csv, .db, .sqlite)."
    : exceedsSizeLimit
      ? `Total size ${formatBytes(totalBytes)} exceeds the 50 MB limit.`
      : null;

  const showFilesError = Boolean((submitted || touched.files) && filesError);
  const showWsIdError = Boolean(
    (submitted || touched.workspaceId) && wsIdError,
  );

  function ingestIncomingFiles(incoming: FileList | File[]) {
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const nextData = [...dataFiles];
    const nextReadmes = [...readmeFiles];
    const existingDataKeys = new Set(nextData.map(fileKey));
    const existingReadmeKeys = new Set(nextReadmes.map(fileKey));
    let nextRulebook = rulebookFile;
    let nextCalendar = calendarFile;
    let firstAddedDataFile: File | null = null;
    const notices: string[] = [];

    for (const file of list) {
      const ext = getExt(file.name);
      if (isBrowserMode && SERVER_ONLY_BROWSER_EXTS.has(ext)) {
        notices.push(
          `Browser Wasm mode supports .xlsx, .csv, and .parquet — switch to Server mode in Settings for '${file.name}'.`,
        );
        continue;
      }
      if (!isBrowserMode && ext === ".parquet") {
        notices.push(
          `Parquet ingest is enabled in Browser Wasm mode — switch engine in Settings for '${file.name}'.`,
        );
        continue;
      }
      const role = classifyFileRole(file);
      if (!role) {
        notices.push(`Skipped unsupported file type: ${file.name}`);
        continue;
      }
      if (role === "data") {
        const key = fileKey(file);
        if (!existingDataKeys.has(key)) {
          existingDataKeys.add(key);
          nextData.push(file);
          if (!firstAddedDataFile) firstAddedDataFile = file;
        }
      } else if (role === "readme") {
        const key = fileKey(file);
        if (!existingReadmeKeys.has(key)) {
          existingReadmeKeys.add(key);
          nextReadmes.push(file);
        }
      } else if (role === "rulebook") {
        if (nextRulebook && nextRulebook.name !== file.name) {
          notices.push(
            `Only one rulebook file supported — kept latest: ${file.name}`,
          );
        }
        nextRulebook = file;
      } else if (role === "calendar") {
        if (nextCalendar && nextCalendar.name !== file.name) {
          notices.push(
            `Only one calendar file supported — kept latest: ${file.name}`,
          );
        }
        nextCalendar = file;
      }
    }

    setDataFiles(nextData);
    setReadmeFiles(nextReadmes);
    setRulebookFile(nextRulebook);
    if (nextRulebook) {
      setShowRulebookPaste(false);
    }
    setCalendarFile(nextCalendar);
    setDropNotices(notices);
    setTouched((prev) => ({ ...prev, files: true }));
    setServerError(null);

    if (!wsIdManuallyEdited && !workspaceId.trim() && firstAddedDataFile) {
      const suggested = slugifyWorkspaceId(firstAddedDataFile.name);
      if (suggested) setWorkspaceId(suggested);
    }
  }

  // Auto-ingest files dropped onto the Scene 1 composer when dialog opens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: ingestIncomingFiles intentionally runs once per incoming drop batch.
  useEffect(() => {
    if (!open || !initialFiles || initialFiles.length === 0) return;
    ingestIncomingFiles(initialFiles);
    onInitialFilesConsumed?.();
  }, [open, initialFiles]);

  function toggleDocRole(entry: { role: FileRole; file: File; index: number }) {
    if (submitting) return;
    if (entry.role === "readme") {
      const prevRulebook = rulebookFile;
      setReadmeFiles((prev) => {
        const next = prev.filter((_, i) => i !== entry.index);
        if (prevRulebook) next.push(prevRulebook);
        return next;
      });
      setRulebookFile(entry.file);
      setShowRulebookPaste(false);
    } else if (entry.role === "rulebook") {
      setRulebookFile(null);
      setReadmeFiles((prev) => [...prev, entry.file]);
    }
    setDropNotices([]);
    setServerError(null);
  }

  function removeEntry(role: FileRole, index: number) {
    if (role === "data") {
      setDataFiles((prev) => prev.filter((_, i) => i !== index));
    } else if (role === "readme") {
      setReadmeFiles((prev) => prev.filter((_, i) => i !== index));
    } else if (role === "rulebook") {
      setRulebookFile(null);
    } else if (role === "calendar") {
      setCalendarFile(null);
    }
    setDropNotices([]);
    setServerError(null);
  }

  function handleDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      ingestIncomingFiles(e.dataTransfer.files);
    }
  }

  function resetForm() {
    setDataFiles([]);
    setReadmeFiles([]);
    setRulebookFile(null);
    setCalendarFile(null);
    setShowRulebookPaste(false);
    setRulebookText("");
    setShowNotesPaste(false);
    setNotesText("");
    setDropNotices([]);
    setWorkspaceId("");
    setWsIdManuallyEdited(false);
    setAdvancedOpen(false);
    setAsOfDate("");
    setOverwrite(false);
    setBuildViews(false);
    setTouched({});
    setSubmitted(false);
    setUploadPhase("idle");
    setWasmStage(null);
    setProcessingElapsedSec(0);
    setUploadBytes({ loaded: 0, total: 0 });
    setServerError(null);
    if (dropInputRef.current) dropInputRef.current.value = "";
  }

  function handleCancelOrClose(nextOpen: boolean) {
    if (nextOpen) {
      onOpenChange(true);
      return;
    }
    if (submitting) {
      abortRef.current?.abort();
      abortRef.current = null;
      setSubmitting(false);
      setUploadPhase("idle");
      setWasmStage(null);
      setUploadBytes({ loaded: 0, total: 0 });
    }
    setServerError(null);
    onOpenChange(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);

    if (filesError || wsIdError) return;

    const fd = new FormData();
    for (const f of dataFiles) {
      fd.append("files", f);
    }
    if (rulebookFile) {
      fd.append("rulebook_file", rulebookFile);
    } else if (effectiveRulebookText.trim()) {
      fd.append("rulebook_text", effectiveRulebookText);
    }
    if (calendarFile) {
      fd.append("calendar_file", calendarFile);
    }
    for (const f of readmeFiles) {
      if (!isBrowserMode && getExt(f.name) === ".txt") {
        const text = await f.text();
        fd.append(
          "files",
          new File([text], toMarkdownFilename(f.name), {
            type: "text/markdown",
          }),
        );
      } else {
        fd.append("files", f);
      }
    }
    if (notesText.trim()) {
      fd.append(
        "files",
        new File([notesText], "README.md", { type: "text/markdown" }),
      );
    }
    if (wsIdTrimmed) {
      fd.append("workspace_id", wsIdTrimmed);
    }
    if (asOfDate.trim()) {
      fd.append("as_of_date", asOfDate.trim());
    }
    fd.append("overwrite", overwrite ? "true" : "false");
    fd.append("build_views", buildViews ? "true" : "false");
    fd.append("build_debts", "false");

    const controller = new AbortController();
    abortRef.current = controller;
    setSubmitting(true);
    setUploadPhase("uploading");
    setUploadBytes({ loaded: 0, total: totalBytes });

    try {
      setWasmSource("upload");
      setWasmStage(null);
      const created = await adapter.createWorkspace(fd, {
        signal: controller.signal,
        onStage: (stage) => {
          setUploadPhase("processing");
          setWasmStage(stage);
        },
        onProgress: (loaded, total) => {
          setUploadBytes({ loaded, total });
          if (total > 0 && loaded >= total) {
            setUploadPhase("processing");
          }
        },
      });
      resetForm();
      onOpenChange(false);
      onCreated(created);
    } catch (err) {
      if (err instanceof UploadAbortedError) {
        return;
      }
      console.error("[SheetProof Upload]", err);
      if (err instanceof ApiError) {
        setServerError(err.detail);
      } else if (err instanceof Error && err.message.trim()) {
        const msg = err.message.trim();
        setServerError(msg.length > 240 ? `${msg.slice(0, 237)}…` : msg);
      } else {
        setServerError("Failed to upload workspace. Please try again.");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setSubmitting(false);
      setUploadPhase("idle");
      setWasmStage(null);
      setUploadBytes({ loaded: 0, total: 0 });
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleCancelOrClose}>
      <DialogContent className="max-h-[90vh] min-w-0 gap-0 overflow-hidden border-hairline p-0 sm:max-w-lg">
        <DialogHeader className="border-b border-subtle-border px-5 py-3.5">
          <DialogTitle className="font-serif text-lg font-medium tracking-[-0.015em] text-ink">
            Create workspace
          </DialogTitle>
          <DialogDescription className="text-xs text-ink-muted">
            Drop sales spreadsheets, rulebooks, README notes, or holiday
            calendars together — roles are detected automatically.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          className="flex min-w-0 flex-col overflow-x-hidden"
          noValidate
        >
          <div className="max-h-[64vh] space-y-5 overflow-y-auto px-5 py-4">
            {serverError && (
              <Alert className="border-danger-border bg-danger-bg text-danger">
                <AlertTriangle
                  className="size-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <AlertTitle>Unable to create workspace</AlertTitle>
                <AlertDescription className="wrap-break-word text-danger/90">
                  {serverError}
                </AlertDescription>
              </Alert>
            )}

            {/* Unified Smart Import Dropzone */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => dropInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed px-4 py-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  showFilesError
                    ? "border-danger bg-danger-bg/50"
                    : isDragging
                      ? "border-brand-accent/60 bg-warm-tint"
                      : "border-hairline bg-surface-subtle hover:border-brand-accent/45 hover:bg-warm-tint/55"
                }`}
              >
                <Upload
                  className="size-5 text-ink-muted"
                  strokeWidth={1.65}
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-ink">
                  Drop files here or click to browse
                </span>
                <span className="text-[11px] text-ink-muted">
                  {isBrowserMode
                    ? ".xlsx (≤15 MB) · .csv · .parquet · rulebook.md · README.md · calendar.csv"
                    : ".xlsx · .csv · .sqlite / .db · rulebook.md · README.md · calendar.csv (max 50 MB)"}
                </span>
              </button>

              <input
                ref={dropInputRef}
                id={`${baseId}-smart-files`}
                type="file"
                multiple
                accept={
                  isBrowserMode
                    ? ".xlsx,.csv,.parquet,.md,.txt"
                    : ".xlsx,.csv,.db,.sqlite,.sqlite3,.md,.txt"
                }
                className="sr-only"
                aria-invalid={showFilesError}
                onChange={(e) => {
                  if (e.target.files) ingestIncomingFiles(e.target.files);
                  e.target.value = "";
                }}
              />

              {allEntries.length > 0 && (
                <ul className="chat-scrollbar max-h-56 divide-y divide-subtle-border overflow-y-auto border-y border-subtle-border">
                  <AnimatePresence initial={false}>
                    {allEntries.map((entry, idx) => {
                      const meta = ROLE_META[entry.role];
                      const fp = progressSnapshot.files[idx] ?? {
                        percent: 0,
                        status: "queued" as const,
                      };
                      const RoleIcon =
                        entry.role === "data"
                          ? FileSpreadsheet
                          : entry.role === "calendar"
                            ? CalendarDays
                            : FileText;
                      const key = `${entry.role}-${entry.file.name}-${entry.file.size}-${entry.index}`;
                      return (
                        <motion.li
                          key={key}
                          layout="position"
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                          className="group relative flex items-center justify-between gap-3 py-2 pr-1 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <RoleIcon
                              className={`size-3.5 shrink-0 ${
                                entry.role === "data"
                                  ? "text-verified"
                                  : "text-ink-muted"
                              }`}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span className="truncate font-mono text-ink">
                              {entry.file.name}
                            </span>
                            {entry.role === "readme" ||
                            entry.role === "rulebook" ? (
                              <button
                                type="button"
                                disabled={submitting}
                                title="Click to switch between Notes (README) and Rulebook"
                                onClick={() => toggleDocRole(entry)}
                                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-subtle-border bg-recessed/60 px-1.5 py-0.5 text-[10.5px] text-ink-muted transition-colors hover:border-hairline hover:bg-recessed hover:text-ink disabled:cursor-default disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <span
                                  className={`size-1.5 rounded-full ${meta.dotClass}`}
                                  aria-hidden="true"
                                />
                                <span>{meta.label}</span>
                                {!submitting && (
                                  <ArrowLeftRight
                                    className="size-2.5 opacity-60"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            ) : (
                              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-ink-muted">
                                <span
                                  className={`size-1.5 rounded-full ${meta.dotClass}`}
                                  aria-hidden="true"
                                />
                                {meta.label}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-ink-muted tabular-nums">
                            <span>{formatBytes(entry.file.size)}</span>
                            {submitting ? (
                              fp.status === "done" ? (
                                <Check
                                  className="size-3.5 shrink-0 text-verified"
                                  strokeWidth={2.2}
                                  aria-label={`Uploaded ${entry.file.name}`}
                                />
                              ) : (
                                <span className="w-8 text-right font-mono text-[11px] text-verified tabular-nums">
                                  {fp.percent}%
                                </span>
                              )
                            ) : (
                              <button
                                type="button"
                                aria-label={`Remove ${entry.file.name}`}
                                onClick={() =>
                                  removeEntry(entry.role, entry.index)
                                }
                                className="cursor-pointer rounded p-0.5 text-ink-muted transition-opacity hover:bg-recessed hover:text-danger focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                              >
                                <X className="size-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>

                          {submitting && (
                            <progress
                              value={fp.percent}
                              max={100}
                              aria-label={`Upload progress for ${entry.file.name}`}
                              className="sp-upload-progress pointer-events-none absolute inset-x-0 bottom-0 block w-full"
                            />
                          )}
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>
              )}

              {dropNotices.length > 0 && (
                <div className="space-y-1 text-[11px] text-warning">
                  {dropNotices.map((msg) => (
                    <p key={msg} className="flex items-start gap-1.5">
                      <Info
                        className="mt-0.5 size-3 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{msg}</span>
                    </p>
                  ))}
                </div>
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

              <div className="space-y-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-4">
                  {!rulebookFile ? (
                    <button
                      type="button"
                      onClick={() => setShowRulebookPaste((prev) => !prev)}
                      className="inline-flex cursor-pointer items-center gap-1 text-xs text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {showRulebookPaste ? (
                        <>
                          <X className="size-3" aria-hidden="true" />
                          <span>Hide rulebook editor</span>
                        </>
                      ) : (
                        <>
                          <Plus className="size-3" aria-hidden="true" />
                          <span>Paste rulebook text</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <p className="text-[11px] text-ink-muted">
                      Rulebook attached ({rulebookFile.name}) — switch role or
                      remove to paste.
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowNotesPaste((prev) => !prev)}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showNotesPaste ? (
                      <>
                        <X className="size-3" aria-hidden="true" />
                        <span>Hide notes editor</span>
                      </>
                    ) : (
                      <>
                        <Plus className="size-3" aria-hidden="true" />
                        <span>Add notes (README)</span>
                      </>
                    )}
                  </button>
                </div>

                {!rulebookFile && showRulebookPaste && (
                  <Textarea
                    id={`${baseId}-rb-text`}
                    value={rulebookText}
                    onChange={(e) => setRulebookText(e.target.value)}
                    rows={3}
                    placeholder="# Business Rules&#10;- Only count Completed orders in net revenue."
                    className="rounded-lg border border-hairline bg-surface-subtle font-mono text-xs transition-colors focus:border-brand-accent/60 focus:bg-surface focus:ring-2 focus:ring-ring/20"
                  />
                )}

                {showNotesPaste && (
                  <Textarea
                    id={`${baseId}-notes-text`}
                    value={notesText}
                    onChange={(e) => setNotesText(e.target.value)}
                    rows={3}
                    placeholder="# Workspace Notes (README.md)&#10;- Describe data export dates, sheet quirks, or store context."
                    className="rounded-lg border border-hairline bg-surface-subtle font-mono text-xs transition-colors focus:border-brand-accent/60 focus:bg-surface focus:ring-2 focus:ring-ring/20"
                  />
                )}
              </div>
            </div>

            {/* Workspace ID */}
            <div className="space-y-1.5">
              <label
                htmlFor={`${baseId}-ws-id`}
                className="block text-xs font-medium text-ink"
              >
                Workspace ID
              </label>
              <Input
                id={`${baseId}-ws-id`}
                value={workspaceId}
                onChange={(e) => {
                  setWorkspaceId(e.target.value);
                  setWsIdManuallyEdited(true);
                  setServerError(null);
                }}
                onBlur={() =>
                  setTouched((prev) => ({ ...prev, workspaceId: true }))
                }
                placeholder="e.g. shop_july (auto-filled from filename)"
                className="h-9 rounded-lg border border-hairline bg-surface-subtle font-mono text-sm transition-colors focus:border-brand-accent/60 focus:bg-surface focus:ring-2 focus:ring-ring/20"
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

            {/* Flat border-t accordion for advanced settings */}
            <div className="border-t border-subtle-border pt-3">
              <button
                type="button"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between text-xs font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>Advanced options</span>
                <ChevronDown
                  className={`size-4 transition-transform ${
                    advancedOpen ? "rotate-180" : ""
                  }`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>

              {advancedOpen && (
                <div className="mt-3 space-y-3.5">
                  <div className="flex items-center justify-between gap-4">
                    <label
                      htmlFor={`${baseId}-as-of`}
                      className="text-xs text-ink"
                    >
                      Default as-of date
                    </label>
                    <Input
                      id={`${baseId}-as-of`}
                      type="date"
                      value={asOfDate}
                      onChange={(e) => setAsOfDate(e.target.value)}
                      className="h-8 w-44 rounded-lg border border-hairline bg-surface-subtle font-mono text-xs transition-colors focus:border-brand-accent/60 focus:bg-surface focus:ring-2 focus:ring-ring/20"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <label
                      htmlFor={`${baseId}-overwrite`}
                      className="cursor-pointer text-xs text-ink"
                    >
                      Overwrite if ID already exists
                    </label>
                    <Switch
                      id={`${baseId}-overwrite`}
                      checked={overwrite}
                      onCheckedChange={setOverwrite}
                    />
                  </div>

                  {adapter.capabilities.semanticBuild && (
                    <div className="flex items-start justify-between gap-4">
                      <label
                        htmlFor={`${baseId}-build-views`}
                        className="cursor-pointer text-xs text-ink"
                      >
                        <span>Pre-build canonical query views</span>
                        {!llmConfigured && (
                          <span className="mt-0.5 block text-[11px] text-warning">
                            No LLM configured in <code>.env</code> — enabling
                            this will return HTTP 503.
                          </span>
                        )}
                      </label>
                      <Switch
                        id={`${baseId}-build-views`}
                        checked={buildViews}
                        onCheckedChange={setBuildViews}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Fixed summary footer with 2px indeterminate shimmer during DuckDB build */}
          <div className="relative flex items-center justify-between gap-3 border-t border-subtle-border bg-surface-subtle px-5 py-3">
            {uploadPhase === "processing" && (
              <progress
                aria-label="Creating workspace"
                className="sp-upload-progress sp-upload-progress-indeterminate pointer-events-none absolute inset-x-0 top-0 block w-full"
              />
            )}

            <output
              aria-live="polite"
              className={`inline-flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-xs tabular-nums ${
                exceedsSizeLimit && !submitting
                  ? "font-medium text-danger"
                  : submitting
                    ? "font-medium text-verified"
                    : "text-ink-muted"
              }`}
            >
              {uploadPhase === "processing" ? (
                isBrowserMode && wasmStage ? (
                  <>
                    <span className="min-w-0 truncate font-normal text-ink-muted">
                      {wasmSource === "demo"
                        ? DUCKDB_DEMO_STAGE_LABELS[wasmStage]
                        : DUCKDB_UPLOAD_STAGE_LABELS[wasmStage]}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] font-normal text-ink-muted tabular-nums">
                      {Math.floor(processingElapsedSec / 60)}:
                      {String(processingElapsedSec % 60).padStart(2, "0")}
                    </span>
                  </>
                ) : (
                  "Creating workspace…"
                )
              ) : uploadPhase === "uploading" ? (
                `Uploading · ${progressSnapshot.overallPercent}%`
              ) : totalFileCount === 0 ? (
                "0 files"
              ) : (
                `${totalFileCount} ${totalFileCount === 1 ? "file" : "files"} · ${formatBytes(totalBytes)}`
              )}
            </output>

            <div className="flex shrink-0 items-center gap-2">
              {isBrowserMode && !submitting && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    setSubmitting(true);
                    setWasmSource("demo");
                    setWasmStage("engine");
                    setProcessingElapsedSec(0);
                    setUploadPhase("processing");
                    setServerError(null);
                    try {
                      const created = await loadDemoRetailWorkspaceLazy(
                        (stage) => setWasmStage(stage),
                      );
                      resetForm();
                      onOpenChange(false);
                      onCreated(created);
                    } catch (err) {
                      console.error("[SheetProof Upload]", err);
                      const msg =
                        err instanceof Error ? err.message.trim() : "";
                      setServerError(
                        msg
                          ? msg.length > 240
                            ? `${msg.slice(0, 237)}…`
                            : msg
                          : "Failed to load demo dataset.",
                      );
                    } finally {
                      setSubmitting(false);
                      setUploadPhase("idle");
                      setWasmStage(null);
                    }
                  }}
                  className="h-8 cursor-pointer rounded-full text-xs text-brand-accent hover:bg-warm-tint hover:text-brand-accent"
                >
                  Load demo
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleCancelOrClose(false)}
                className="h-8 cursor-pointer rounded-full bg-surface text-xs text-ink-muted hover:text-ink"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting}
                className="h-8 cursor-pointer gap-1.5 rounded-full bg-cta px-4 text-xs text-cta-fg hover:bg-cta/90"
              >
                {submitting ? (
                  <>
                    <Loader2
                      className="size-3.5 animate-spin"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    Creating…
                  </>
                ) : (
                  <>
                    <span>Create workspace</span>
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
