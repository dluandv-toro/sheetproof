export const GEMINI_TRANSCRIBE_MODEL = "models/gemini-transcribe-1";
export const GEMINI_TRANSCRIBE_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-transcribe-1:generateContent";
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
export const TRANSCRIBE_TIMEOUT_MS = 30_000;

const AUDIO_MIME_ALIASES: Record<string, string> = {
  "audio/webm": "audio/webm",
  "audio/ogg": "audio/ogg",
  "audio/wav": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/mp4": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mpeg",
};

const AUDIO_EXT_TO_MIME: Record<string, string> = {
  ".webm": "audio/webm",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".mp4": "audio/mp4",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
};

const SECRET_TOKEN_RE = /\b(?:AIza[0-9A-Za-z_-]{16,}|sk-[0-9A-Za-z_-]{16,})\b/g;

export interface TranscribeTableLike {
  name?: string;
  columns?: Array<{ name?: string } | [string, ...unknown[]]>;
}

export class ByokTranscribeError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ByokTranscribeError";
    this.status = status;
  }
}

export function normalizeAudioMime(
  filename?: string | null,
  contentType?: string | null,
): string {
  const rawMime = (contentType ?? "").split(";", 1)[0].trim().toLowerCase();
  if (rawMime && rawMime in AUDIO_MIME_ALIASES) {
    return AUDIO_MIME_ALIASES[rawMime];
  }
  const normalizedName = (filename ?? "").replace(/\\/g, "/");
  const dotIdx = normalizedName.lastIndexOf(".");
  const ext = dotIdx >= 0 ? normalizedName.slice(dotIdx).toLowerCase() : "";
  if (ext && ext in AUDIO_EXT_TO_MIME) {
    return AUDIO_EXT_TO_MIME[ext];
  }
  throw new ByokTranscribeError(
    400,
    `Unsupported audio format (${filename || contentType || "unknown"}). Allowed: .webm, .ogg, .wav, .mp4, .m4a, .mp3.`,
  );
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function buildTranscribeContext(
  tables?: TranscribeTableLike[] | null,
): string {
  if (!Array.isArray(tables) || tables.length === 0) return "";
  const tableNames: string[] = [];
  const colNames: string[] = [];
  const seenCols = new Set<string>();

  for (const tbl of tables) {
    const tname = String(tbl?.name ?? "").trim();
    if (
      !tname ||
      tname.endsWith("__excluded") ||
      tname.toLowerCase() === "calendar"
    ) {
      continue;
    }
    if (tableNames.length < 6) {
      tableNames.push(tname);
    }
    for (const col of tbl?.columns ?? []) {
      const cname = String(
        Array.isArray(col) ? (col[0] ?? "") : (col?.name ?? ""),
      ).trim();
      if (!cname || cname.startsWith("_") || seenCols.has(cname)) {
        continue;
      }
      seenCols.add(cname);
      if (colNames.length < 25) {
        colNames.push(cname);
      }
    }
  }

  const parts: string[] = [];
  if (tableNames.length > 0) {
    parts.push(`Bảng: ${tableNames.join(", ")}`);
  }
  if (colNames.length > 0) {
    parts.push(`Cột: ${colNames.join(", ")}`);
  }
  const text = parts.join("; ");
  return text.length > 400 ? `${text.slice(0, 397).trimEnd()}…` : text;
}

export function extractGeminiTranscript(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const candidates = (data as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return "";
  const first = candidates[0];
  if (!first || typeof first !== "object") return "";
  const content = (first as { content?: unknown }).content;
  if (!content || typeof content !== "object") return "";
  const parts = (content as { parts?: unknown }).parts;
  if (!Array.isArray(parts)) return "";

  const texts: string[] = [];
  for (const part of parts) {
    if (
      part &&
      typeof part === "object" &&
      typeof (part as { text?: unknown }).text === "string"
    ) {
      const cleaned = (part as { text: string }).text.trim();
      if (cleaned) texts.push(cleaned);
    }
  }
  let out = texts.join(" ").trim();
  if (
    out.length >= 2 &&
    out[0] === out[out.length - 1] &&
    (out[0] === '"' || out[0] === "'")
  ) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

export function redactApiKey(text: string, apiKey: string): string {
  let out = String(text ?? "");
  const cleanedKey = apiKey.trim();
  if (cleanedKey) {
    out = out.replaceAll(cleanedKey, "***");
  }
  return out.replace(SECRET_TOKEN_RE, "***");
}

export function validateGeminiByokForDictation(config: {
  preset: string;
  apiKey: string;
}): string {
  const apiKey = (config.apiKey ?? "").trim();
  if (config.preset !== "gemini" || !apiKey) {
    throw new ByokTranscribeError(
      400,
      "Voice dictation in Browser mode requires a Gemini API key. Open Settings → BYOK LLM → Gemini to add one.",
    );
  }
  return apiKey;
}

export async function transcribeAudioWithGeminiByok({
  audioBlob,
  filename,
  apiKey,
  tables,
  fetchImpl = fetch,
  timeoutMs = TRANSCRIBE_TIMEOUT_MS,
}: {
  audioBlob: Blob;
  filename?: string | null;
  apiKey: string;
  tables?: TranscribeTableLike[] | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ text: string; model: string }> {
  const cleanedKey = apiKey.trim();
  if (!cleanedKey) {
    throw new ByokTranscribeError(
      400,
      "Voice dictation in Browser mode requires a Gemini API key. Open Settings → BYOK LLM → Gemini to add one.",
    );
  }
  if (!audioBlob || audioBlob.size === 0) {
    throw new ByokTranscribeError(
      400,
      "No audio captured. Please speak clearly and try again.",
    );
  }
  if (audioBlob.size > MAX_AUDIO_BYTES) {
    throw new ByokTranscribeError(
      413,
      "Audio clip exceeds the 8 MB limit. Please record a shorter question.",
    );
  }

  const mimeType = normalizeAudioMime(filename, audioBlob.type);
  const bytes = new Uint8Array(await audioBlob.arrayBuffer());
  const base64Audio = bytesToBase64(bytes);

  const schemaCtx = buildTranscribeContext(tables);
  let instruction =
    "Phiên âm chính xác câu hỏi bán lẻ tiếng Việt trong đoạn âm thanh sau. " +
    "Chỉ trả về đúng nội dung đã nói, không giải thích, không thêm dấu ngoặc kép. " +
    "Nếu đoạn âm thanh im lặng hoặc không có giọng nói, trả về chuỗi rỗng.";
  if (schemaCtx) {
    instruction += `\nNgữ cảnh tên bảng/cột gợi ý (chỉ để viết đúng chính tả): ${schemaCtx}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(GEMINI_TRANSCRIBE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": cleanedKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: instruction },
              {
                inlineData: {
                  mimeType,
                  data: base64Audio,
                },
              },
            ],
          },
        ],
        generationConfig: { temperature: 0, maxOutputTokens: 256 },
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new ByokTranscribeError(
        504,
        "Voice transcription timed out. Please try a shorter clip.",
      );
    }
    throw new ByokTranscribeError(
      502,
      "Could not reach Gemini transcription service. Check your connection and try again.",
    );
  } finally {
    clearTimeout(timeoutId);
  }

  if (response.status >= 400) {
    if (response.status === 401 || response.status === 403) {
      throw new ByokTranscribeError(
        response.status,
        "Gemini API key was rejected or lacks access to gemini-transcribe-1. Check your key in Settings → BYOK LLM → Gemini.",
      );
    }
    if (response.status === 429) {
      throw new ByokTranscribeError(
        429,
        "Gemini rate limit reached. Wait a moment and try again.",
      );
    }
    if (response.status === 400) {
      throw new ByokTranscribeError(
        400,
        "Gemini rejected the audio clip. Please try recording again.",
      );
    }
    // Consume error body safely only if needed for non-standard codes without leaking secrets.
    let safeSnippet = "";
    try {
      const rawText = await response.text();
      if (rawText) {
        safeSnippet = redactApiKey(rawText, cleanedKey).slice(0, 140).trim();
      }
    } catch {
      safeSnippet = "";
    }
    throw new ByokTranscribeError(
      502,
      safeSnippet
        ? `Gemini transcription failed (HTTP ${response.status}): ${safeSnippet}`
        : `Gemini transcription failed (HTTP ${response.status}).`,
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new ByokTranscribeError(
      502,
      "Invalid response from Gemini transcription service.",
    );
  }

  return {
    text: extractGeminiTranscript(data),
    model: GEMINI_TRANSCRIBE_MODEL,
  };
}
