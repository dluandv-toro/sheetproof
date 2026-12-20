"use client";

import { Loader2, Mic, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError, transcribeWorkspaceAudio } from "@/lib/api";

const MAX_RECORDING_SECONDS = 60;

const MIME_CANDIDATES: Array<{ mime: string; ext: string }> = [
  { mime: "audio/webm;codecs=opus", ext: "webm" },
  { mime: "audio/webm", ext: "webm" },
  { mime: "audio/ogg;codecs=opus", ext: "ogg" },
  { mime: "audio/mp4", ext: "mp4" },
];

function pickSupportedMime(): { mime?: string; ext: string } {
  if (typeof MediaRecorder === "undefined") return { ext: "webm" };
  for (const cand of MIME_CANDIDATES) {
    if (
      typeof MediaRecorder.isTypeSupported === "function" &&
      MediaRecorder.isTypeSupported(cand.mime)
    ) {
      return cand;
    }
  }
  return { ext: "webm" };
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function DictateButton({
  workspaceId,
  disabled = false,
  onTranscript,
  onError,
}: {
  workspaceId: string;
  disabled?: boolean;
  onTranscript: (text: string) => void;
  onError?: (message: string | null) => void;
}) {
  const [state, setState] = useState<"idle" | "recording" | "transcribing">(
    "idle",
  );
  const [elapsed, setElapsed] = useState(0);
  const [supported, setSupported] = useState(true);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  const cleanupMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    recorderRef.current = null;
  }, []);

  useEffect(() => {
    const canRecord =
      typeof window !== "undefined" &&
      typeof MediaRecorder !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia);
    setSupported(canRecord);
    return () => {
      unmountedRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore stop errors on unmount.
        }
      }
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const stopRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        cleanupMedia();
        if (!unmountedRef.current) setState("idle");
      }
    }
  }, [cleanupMedia]);

  const startRecording = useCallback(async () => {
    onError?.(null);
    if (!workspaceId) {
      onError?.("Hãy chọn hoặc tải lên một sổ dữ liệu trước khi dùng micro.");
      return;
    }
    if (
      typeof MediaRecorder === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      onError?.("Trình duyệt hiện tại không hỗ trợ ghi âm micro.");
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        onError?.(
          "Chưa cấp quyền micro. Hãy cho phép truy cập micro trên trình duyệt rồi thử lại.",
        );
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        onError?.("Không tìm thấy thiết bị micro trên máy.");
      } else {
        onError?.("Không thể khởi động micro. Vui lòng thử lại.");
      }
      return;
    }

    if (unmountedRef.current) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }

    const picked = pickSupportedMime();
    let recorder: MediaRecorder;
    try {
      recorder = picked.mime
        ? new MediaRecorder(stream, { mimeType: picked.mime })
        : new MediaRecorder(stream);
    } catch {
      recorder = new MediaRecorder(stream);
    }

    streamRef.current = stream;
    recorderRef.current = recorder;
    chunksRef.current = [];
    setElapsed(0);
    setState("recording");

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onstop = () => {
      const mimeType = recorder.mimeType || picked.mime || "audio/webm";
      const blob = new Blob(chunksRef.current, { type: mimeType });
      chunksRef.current = [];
      cleanupMedia();

      if (unmountedRef.current) return;
      if (blob.size === 0) {
        setState("idle");
        onError?.("Không thu được âm thanh. Vui lòng nói rõ hơn rồi thử lại.");
        return;
      }

      setState("transcribing");
      transcribeWorkspaceAudio(workspaceId, blob, `dictate.${picked.ext}`)
        .then((res) => {
          if (unmountedRef.current) return;
          const text = (res.text ?? "").trim();
          if (!text) {
            onError?.(
              "Không nghe rõ giọng nói tiếng Việt. Bạn thử nói lại nhé.",
            );
            return;
          }
          onTranscript(text);
        })
        .catch((err) => {
          if (unmountedRef.current) return;
          if (err instanceof ApiError) {
            onError?.(err.detail);
          } else {
            onError?.("Không thể chuyển giọng nói thành văn bản lúc này.");
          }
        })
        .finally(() => {
          if (!unmountedRef.current) {
            setState("idle");
            setElapsed(0);
          }
        });
    };

    recorder.start();
    const startedAt = Date.now();
    timerRef.current = window.setInterval(() => {
      const secs = Math.min(
        MAX_RECORDING_SECONDS,
        Math.floor((Date.now() - startedAt) / 1000),
      );
      setElapsed(secs);
      if (secs >= MAX_RECORDING_SECONDS) {
        stopRecording();
      }
    }, 250);
  }, [cleanupMedia, onError, onTranscript, stopRecording, workspaceId]);

  if (state === "recording") {
    return (
      <button
        type="button"
        onClick={stopRecording}
        aria-label={`Dừng ghi âm (${formatTimer(elapsed)})`}
        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-danger-border bg-danger-bg px-2 text-[11px] font-medium text-danger whitespace-nowrap transition-colors hover:bg-danger/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Square className="size-3 fill-current" aria-hidden="true" />
        <span className="hidden sm:inline">Đang nghe…</span>
        <span className="font-mono tabular-nums">{formatTimer(elapsed)}</span>
      </button>
    );
  }

  if (state === "transcribing") {
    return (
      <span
        aria-live="polite"
        className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-subtle-border bg-recessed px-2 text-[11px] text-ink-muted whitespace-nowrap"
      >
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
        <span className="hidden sm:inline">Đang chuyển giọng nói…</span>
      </span>
    );
  }

  const isDisabled = disabled || !supported || !workspaceId;
  const tooltipLabel = !supported
    ? "Trình duyệt không hỗ trợ micro"
    : !workspaceId
      ? "Cần chọn sổ dữ liệu trước"
      : "Nhập câu hỏi bằng giọng nói";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            disabled={isDisabled}
            aria-label="Nhập câu hỏi bằng giọng nói"
            onClick={() => void startRecording()}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-subtle-border text-ink-muted transition-colors hover:bg-recessed hover:text-ink disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        <Mic className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="top">{tooltipLabel}</TooltipContent>
    </Tooltip>
  );
}
