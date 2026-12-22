/** Zero-dependency ReadableStream SSE parser for Anytime Wave Voting. */
import type {
  AskStreamEvent,
  ProofResponse,
  RewriteEventData,
  SampleDoneEventData,
  StreamErrorEventData,
  VoteUpdateEventData,
  WaveStartEventData,
} from "./types.ts";

export interface SseFrame {
  event: string;
  data: string;
}

function parseBlock(rawBlock: string): SseFrame | null {
  const lines = rawBlock.split("\n");
  let eventName = "message";
  const dataLines: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (!line || line.startsWith(":")) continue;

    const colonIdx = line.indexOf(":");
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    let value = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
    if (value.startsWith(" ")) value = value.slice(1);

    if (field === "event") {
      eventName = value || "message";
    } else if (field === "data") {
      dataLines.push(value);
    }
  }

  if (dataLines.length === 0) return null;
  return { event: eventName, data: dataLines.join("\n") };
}

export async function readSseStream(
  stream: ReadableStream<Uint8Array>,
  onFrame: (frame: SseFrame) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  if (signal) {
    if (signal.aborted) {
      await reader.cancel().catch(() => {});
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
  }

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replaceAll("\r\n", "\n");

      let sepIdx = buffer.indexOf("\n\n");
      while (sepIdx !== -1) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        const frame = parseBlock(block);
        if (frame) onFrame(frame);
        sepIdx = buffer.indexOf("\n\n");
      }
    }

    buffer += decoder.decode();
    buffer = buffer.replaceAll("\r\n", "\n");
    if (buffer.trim()) {
      const frame = parseBlock(buffer);
      if (frame) onFrame(frame);
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}

export function parseAskStreamFrame(frame: SseFrame): AskStreamEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(frame.data);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;

  switch (frame.event) {
    case "rewrite":
      return { event: "rewrite", data: parsed as RewriteEventData };
    case "wave_start":
      return { event: "wave_start", data: parsed as WaveStartEventData };
    case "sample_done":
      return { event: "sample_done", data: parsed as SampleDoneEventData };
    case "vote_update":
      return { event: "vote_update", data: parsed as VoteUpdateEventData };
    case "final":
      return { event: "final", data: parsed as ProofResponse };
    case "error":
      return { event: "error", data: parsed as StreamErrorEventData };
    default:
      return null;
  }
}
