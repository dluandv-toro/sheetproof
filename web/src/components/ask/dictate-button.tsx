"use client";

import { Loader2, Mic, Square, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { readByokConfig, useByokConfig } from "@/adapters/browser/byok-config";
import { useExecutionAdapter } from "@/adapters/context";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api";

const MAX_RECORDING_SECONDS = 60;
const WAVEFORM_BARS = 36;
const WAVEFORM_FRAME_MS = 50;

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

export type DictateState = "idle" | "recording" | "transcribing";

export interface UseDictateResult {
  state: DictateState;
  elapsed: number;
  levels: number[];
  supported: boolean;
  reducedMotion: boolean;
  startRecording: () => Promise<void>;
  stopRecording: () => void;
  cancelRecording: () => void;
}

const ZERO_LEVELS: number[] = Array.from({ length: WAVEFORM_BARS }, () => 0);

/**
 * Shared microphone dictation hook with live Web Audio API RMS waveform levels.
 * - Resets `unmountedRef` inside `useEffect` for React Strict Mode (`next dev`).
 * - Guards rapid double-clicks via `startingRef` so only one MediaStream opens.
 * - Never auto-submits transcripts; always inserts text for user review.
 */
export function useDictate({
  workspaceId,
  onTranscript,
  onError,
}: {
  workspaceId: string;
  onTranscript: (text: string) => void;
  onError?: (message: string | null) => void;
}): UseDictateResult {
  const adapter = useExecutionAdapter();
  const [state, setState] = useState<DictateState>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>(ZERO_LEVELS);
  const [supported, setSupported] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const unmountedRef = useRef(false);
  const startingRef = useRef(false);

  const cleanupMedia = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      const ctx = audioCtxRef.current;
      audioCtxRef.current = null;
      if (ctx.state !== "closed") {
        ctx.close().catch(() => {
          // Ignore close errors if already closed.
        });
      }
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
    // Critical for React Strict Mode (next dev): reset after simulated unmount/remount.
    unmountedRef.current = false;
    startingRef.current = false;

    const canRecord =
      adapter.capabilities.voiceDictation &&
      typeof window !== "undefined" &&
      typeof MediaRecorder !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia);
    setSupported(canRecord);

    const mq =
      typeof window !== "undefined"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    setReducedMotion(Boolean(mq?.matches));
    const onMqChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq?.addEventListener("change", onMqChange);

    return () => {
      unmountedRef.current = true;
      cancelledRef.current = true;
      startingRef.current = false;
      mq?.removeEventListener("change", onMqChange);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore stop errors on unmount.
        }
      }
      cleanupMedia();
    };
  }, [adapter.capabilities.voiceDictation, cleanupMedia]);

  const stopRecording = useCallback(() => {
    cancelledRef.current = false;
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        cleanupMedia();
        if (!unmountedRef.current) {
          setState("idle");
          setElapsed(0);
          setLevels(ZERO_LEVELS);
        }
      }
    }
  }, [cleanupMedia]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    startingRef.current = false;
    chunksRef.current = [];
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        // Fall through to cleanup.
      }
    }
    cleanupMedia();
    if (!unmountedRef.current) {
      setState("idle");
      setElapsed(0);
      setLevels(ZERO_LEVELS);
    }
  }, [cleanupMedia]);

  const startRecording = useCallback(async () => {
    // Lock against rapid double-clicks opening duplicate MediaStreams.
    if (startingRef.current || recorderRef.current) return;
    startingRef.current = true;
    onError?.(null);

    if (!workspaceId) {
      startingRef.current = false;
      onError?.("Select or upload a workspace before using voice dictation.");
      return;
    }
    if (adapter.mode === "browser") {
      const cfg = readByokConfig();
      if (cfg.preset !== "gemini" || !cfg.apiKey.trim()) {
        startingRef.current = false;
        onError?.(
          "Voice dictation in Browser mode requires a Gemini API key. Open Settings → BYOK LLM → Gemini to add one.",
        );
        return;
      }
    }
    if (
      typeof MediaRecorder === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      startingRef.current = false;
      onError?.("This browser does not support microphone recording.");
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      startingRef.current = false;
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        onError?.(
          "Microphone permission denied. Allow mic access in your browser and try again.",
        );
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        onError?.("No microphone device found.");
      } else {
        onError?.("Could not start the microphone. Please try again.");
      }
      return;
    }

    if (unmountedRef.current) {
      startingRef.current = false;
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
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        startingRef.current = false;
        for (const track of stream.getTracks()) track.stop();
        onError?.("Could not initialize the audio recorder.");
        return;
      }
    }

    cancelledRef.current = false;
    streamRef.current = stream;
    recorderRef.current = recorder;
    startingRef.current = false;
    chunksRef.current = [];
    setElapsed(0);
    setLevels(ZERO_LEVELS);
    setState("recording");

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!prefersReduced && typeof window.AudioContext !== "undefined") {
      try {
        const audioCtx = new window.AudioContext();
        audioCtxRef.current = audioCtx;
        if (audioCtx.state === "suspended") {
          audioCtx.resume().catch(() => {
            // Browser may resume automatically once stream runs.
          });
        }
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);

        const data = new Uint8Array(analyser.fftSize);
        let lastFrame = 0;
        const tick = (now: number) => {
          if (unmountedRef.current || !audioCtxRef.current) return;
          if (now - lastFrame >= WAVEFORM_FRAME_MS) {
            lastFrame = now;
            analyser.getByteTimeDomainData(data);
            let sumSq = 0;
            for (let i = 0; i < data.length; i += 1) {
              const centered = (data[i] - 128) / 128;
              sumSq += centered * centered;
            }
            const rms = Math.sqrt(sumSq / data.length);
            const norm = rms < 0.015 ? 0 : Math.min(1, (rms - 0.015) / 0.22);
            setLevels((prev) => [...prev.slice(1), norm]);
          }
          rafRef.current = window.requestAnimationFrame(tick);
        };
        rafRef.current = window.requestAnimationFrame(tick);
      } catch {
        // Waveform is progressive enhancement; recording continues if AudioContext fails.
      }
    }

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onstop = () => {
      const wasCancelled = cancelledRef.current;
      const mimeType = recorder.mimeType || picked.mime || "audio/webm";
      const blob = new Blob(chunksRef.current, { type: mimeType });
      chunksRef.current = [];
      cleanupMedia();

      if (unmountedRef.current || wasCancelled) return;
      setLevels(ZERO_LEVELS);
      if (blob.size === 0) {
        setState("idle");
        onError?.("No audio captured. Please speak clearly and try again.");
        return;
      }

      setState("transcribing");
      if (!adapter.transcribeAudio) {
        setState("idle");
        onError?.("Voice transcription is not available in this mode.");
        return;
      }
      adapter
        .transcribeAudio(workspaceId, blob, `dictate.${picked.ext}`)
        .then((res) => {
          if (unmountedRef.current) return;
          const text = (res.text ?? "").trim();
          if (!text) {
            onError?.("No clear speech detected. Please try again.");
            return;
          }
          onTranscript(text);
        })
        .catch((err) => {
          if (unmountedRef.current) return;
          if (err instanceof ApiError) {
            onError?.(err.detail);
          } else {
            onError?.("Unable to transcribe audio right now.");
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
  }, [
    adapter,
    cleanupMedia,
    onError,
    onTranscript,
    stopRecording,
    workspaceId,
  ]);

  return {
    state,
    elapsed,
    levels,
    supported,
    reducedMotion,
    startRecording,
    stopRecording,
    cancelRecording,
  };
}

export function DictateMicTrigger({
  dictate,
  workspaceId,
  disabled = false,
}: {
  dictate: UseDictateResult;
  workspaceId: string;
  disabled?: boolean;
}) {
  const adapter = useExecutionAdapter();
  const { config: byok } = useByokConfig();
  const missingGeminiKey =
    adapter.mode === "browser" &&
    (byok.preset !== "gemini" || !byok.apiKey.trim());
  const isDisabled = disabled || !dictate.supported || !workspaceId;
  const tooltipLabel = !adapter.capabilities.voiceDictation
    ? "Voice dictation requires Server mode"
    : !dictate.supported
      ? "Browser does not support mic"
      : !workspaceId
        ? "Select a workspace first"
        : missingGeminiKey
          ? "Add a Gemini API key in Settings to use voice dictation"
          : "Dictate question (Vietnamese or English)";

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            disabled={isDisabled}
            aria-label="Dictate question by voice"
            onClick={() => void dictate.startRecording()}
            className={`inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-subtle-border text-ink-muted transition-colors hover:bg-recessed hover:text-ink disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              missingGeminiKey ? "opacity-55" : ""
            }`}
          />
        }
      >
        <Mic className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="top">{tooltipLabel}</TooltipContent>
    </Tooltip>
  );
}

const BAR_IDS = Array.from({ length: WAVEFORM_BARS }, (_, i) => `wb-${i}`);

export function DictateWaveformBar({ dictate }: { dictate: UseDictateResult }) {
  if (dictate.state === "transcribing") {
    return (
      <output
        aria-live="polite"
        className="flex h-7 w-full items-center justify-between gap-3 px-1"
      >
        <span className="inline-flex items-center gap-2 text-xs text-ink-muted">
          <Loader2
            className="size-3.5 shrink-0 animate-spin text-verified"
            aria-hidden="true"
          />
          <span>Transcribing audio…</span>
        </span>
        <span className="font-mono text-[11px] text-ink-muted/75 tabular-nums">
          {formatTimer(dictate.elapsed)}
        </span>
      </output>
    );
  }

  return (
    <div className="flex h-7 w-full items-center gap-2.5 px-1">
      <span
        aria-live="polite"
        className="inline-flex shrink-0 items-center gap-1.5 text-xs text-ink"
      >
        <span
          className={`size-2 rounded-full bg-danger ${
            dictate.reducedMotion ? "" : "animate-pulse"
          }`}
          aria-hidden="true"
        />
        <span className="font-mono text-[11px] font-medium tabular-nums">
          {formatTimer(dictate.elapsed)}
        </span>
      </span>

      <div
        aria-hidden="true"
        className="flex h-6 min-w-0 flex-1 items-center justify-center gap-0.75 overflow-hidden"
      >
        {BAR_IDS.map((id, i) => {
          const level = dictate.reducedMotion ? 0 : (dictate.levels[i] ?? 0);
          const heightPx =
            level <= 0.02 ? 3 : Math.round(4 + Math.min(1, level) * 18);
          return (
            <span
              key={id}
              style={{ height: `${heightPx}px` }}
              className={`w-0.5 shrink-0 rounded-full transition-[height,background-color] duration-75 ${
                level > 0.02 ? "bg-verified" : "bg-ink-muted/35"
              }`}
            />
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label="Cancel recording"
                onClick={dictate.cancelRecording}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-subtle-border text-ink-muted transition-colors hover:bg-recessed hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            }
          >
            <X className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="top">Cancel</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label="Stop and transcribe"
                onClick={dictate.stopRecording}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full bg-verified text-verified-fg transition-colors hover:bg-verified/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            }
          >
            <Square className="size-2.5 fill-current" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="top">Stop &amp; transcribe</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

/** Back-compat inline export if a caller only wants the compact mic trigger. */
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
  const dictate = useDictate({ workspaceId, onTranscript, onError });
  if (dictate.state === "idle") {
    return (
      <DictateMicTrigger
        dictate={dictate}
        workspaceId={workspaceId}
        disabled={disabled}
      />
    );
  }
  return <DictateWaveformBar dictate={dictate} />;
}
