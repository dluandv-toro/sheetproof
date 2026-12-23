/** Typed HTTP client calling FastAPI via `/api/*` proxy (or direct `VITE_API_BASE_URL`). */

const API_BASE = (
  (typeof import.meta !== "undefined"
    ? import.meta.env?.VITE_API_BASE_URL
    : "") ?? ""
).replace(/\/+$/, "");

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

import { parseAskStreamFrame, readSseStream } from "./sse";
import type {
  AskRequest,
  AskStreamEvent,
  BuildSemanticRequest,
  ConversationMessagesResponse,
  ConversationSummary,
  HealthResponse,
  ProofResponse,
  SqlExecutionProof,
  SqlPlaygroundResult,
  SqlRequest,
  TranscribeResponse,
  WorkspaceDetail,
  WorkspaceHistoryResponse,
  WorkspaceSummary,
} from "./types";

const STATUS_FALLBACK_EN: Record<number, string> = {
  400: "Invalid request. Please check your input and try again.",
  404: "Workspace not found.",
  409: "A workspace with that ID already exists. Pick another ID or enable overwrite.",
  413: "Total upload size exceeds the allowed limit (max 50 MB).",
  502: "Upstream LLM provider returned an error. Check your configuration or retry.",
  503: "LLM provider is not configured. Data auditing and SQL Playground remain available.",
  504: "Timed out waiting for a response from the LLM provider.",
};

/** Normalize known Vietnamese backend messages from `/transcribe` into English. */
function normalizeBackendDetail(detail: string): string {
  const s = detail.trim();
  if (s.startsWith("File âm thanh vượt giới hạn")) {
    return "Audio clip exceeds the maximum allowed size (8 MB).";
  }
  if (s === "File âm thanh rỗng.") {
    return "Recorded audio clip is empty.";
  }
  if (s.startsWith("Chưa cấu hình OPENAI_API_KEY")) {
    return "OPENAI_API_KEY is not configured for voice transcription.";
  }
  if (s.startsWith("Quá thời gian chờ khi chuyển giọng nói")) {
    return "Voice transcription timed out. Please try again.";
  }
  if (s.startsWith("Lỗi kết nối máy chủ phiên âm")) {
    return "Could not reach the transcription service. Please retry.";
  }
  if (s.startsWith("Máy chủ phiên âm Gemini trả lỗi HTTP")) {
    const match = s.match(/HTTP\s+(\d+)/);
    return match
      ? `Transcription service returned HTTP ${match[1]}.`
      : "Transcription service returned an error.";
  }
  if (s.startsWith("Phản hồi không hợp lệ từ máy chủ phiên âm")) {
    return "Received an invalid response from the transcription service.";
  }
  return s;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly proof?: SqlExecutionProof;

  constructor(status: number, detail: string, proof?: SqlExecutionProof) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.proof = proof;
  }
}

async function parseJsonSafe(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function extractDetail(payload: unknown, status: number): string {
  if (payload && typeof payload === "object" && "detail" in payload) {
    const raw = (payload as { detail: unknown }).detail;
    if (typeof raw === "string" && raw.trim()) {
      return normalizeBackendDetail(raw);
    }
    if (Array.isArray(raw) && raw.length > 0) {
      const first = raw[0];
      if (first && typeof first === "object" && "msg" in first) {
        return normalizeBackendDetail(String((first as { msg: unknown }).msg));
      }
    }
  }
  return (
    STATUS_FALLBACK_EN[status] ??
    `Unable to reach server (HTTP ${status}). Please try again.`
  );
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      0,
      "Unable to reach backend API. Verify FastAPI is running on port 8000.",
    );
  }
  const payload = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(res.status, extractDetail(payload, res.status));
  }
  return payload as T;
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>(apiUrl("/api/health"));
}

export async function listWorkspaces(): Promise<WorkspaceSummary[]> {
  const data = await requestJson<{ workspaces: WorkspaceSummary[] }>(
    apiUrl("/api/workspaces"),
  );
  return data.workspaces;
}

export function getWorkspace(workspaceId: string): Promise<WorkspaceDetail> {
  return requestJson<WorkspaceDetail>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}`),
  );
}

export class UploadAbortedError extends Error {
  constructor() {
    super("Upload cancelled.");
    this.name = "UploadAbortedError";
  }
}

export interface UploadProgressOptions {
  onProgress?: (loaded: number, total: number) => void;
  onStage?: (stage: "engine" | "data" | "traps") => void;
  signal?: AbortSignal;
}

export function createWorkspace(
  formData: FormData,
  options?: UploadProgressOptions,
): Promise<WorkspaceDetail> {
  return new Promise((resolve, reject) => {
    if (options?.signal?.aborted) {
      reject(new UploadAbortedError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/workspaces"), true);

    const onAbortSignal = () => {
      xhr.abort();
    };
    const cleanupSignal = () => {
      options?.signal?.removeEventListener("abort", onAbortSignal);
    };

    options?.signal?.addEventListener("abort", onAbortSignal, { once: true });

    xhr.upload.onprogress = (event: ProgressEvent) => {
      if (event.lengthComputable && event.total > 0) {
        options?.onProgress?.(event.loaded, event.total);
      }
    };

    xhr.onabort = () => {
      cleanupSignal();
      reject(new UploadAbortedError());
    };

    xhr.onerror = () => {
      cleanupSignal();
      reject(
        new ApiError(
          0,
          "Unable to reach backend API. Verify FastAPI is running on port 8000.",
        ),
      );
    };

    xhr.onload = () => {
      cleanupSignal();
      let payload: unknown = null;
      const text = xhr.responseText ?? "";
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          payload = null;
        }
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new ApiError(xhr.status, extractDetail(payload, xhr.status)));
        return;
      }
      resolve(payload as WorkspaceDetail);
    };

    xhr.send(formData);
  });
}

export function renameWorkspace(
  workspaceId: string,
  displayName: string,
): Promise<WorkspaceSummary> {
  return requestJson<WorkspaceSummary>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}`),
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ display_name: displayName }),
    },
  );
}

export function deleteWorkspace(
  workspaceId: string,
): Promise<{ workspace_id: string; deleted: boolean }> {
  return requestJson<{ workspace_id: string; deleted: boolean }>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}`),
    { method: "DELETE" },
  );
}

export function buildWorkspaceSemantic(
  workspaceId: string,
  body: BuildSemanticRequest,
): Promise<WorkspaceDetail> {
  return requestJson<WorkspaceDetail>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}/build-semantic`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

export function getWorkspaceHistory(
  workspaceId: string,
): Promise<WorkspaceHistoryResponse> {
  return requestJson<WorkspaceHistoryResponse>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}/history`),
  );
}

export function clearWorkspaceHistory(
  workspaceId: string,
): Promise<{ workspace_id: string; deleted: boolean }> {
  return requestJson<{ workspace_id: string; deleted: boolean }>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}/history`),
    { method: "DELETE" },
  );
}

export function askWorkspace(
  workspaceId: string,
  body: AskRequest,
): Promise<ProofResponse> {
  return requestJson<ProofResponse>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}/ask`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

export class StreamAbortedError extends Error {
  constructor() {
    super("Stream cancelled.");
    this.name = "StreamAbortedError";
  }
}

export interface AskStreamOptions {
  onEvent?: (event: AskStreamEvent) => void;
  onConversationId?: (conversationId: string) => void;
  signal?: AbortSignal;
}

export async function askWorkspaceStream(
  workspaceId: string,
  body: AskRequest,
  options?: AskStreamOptions,
): Promise<ProofResponse | null> {
  let res: Response;
  try {
    res = await fetch(
      apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}/ask/stream`),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(body),
        signal: options?.signal,
        cache: "no-store",
      },
    );
  } catch (err) {
    if (
      options?.signal?.aborted ||
      (err instanceof DOMException && err.name === "AbortError")
    ) {
      throw new StreamAbortedError();
    }
    throw new ApiError(
      0,
      "Unable to reach backend API. Verify FastAPI is running on port 8000.",
    );
  }

  if (!res.ok) {
    const payload = await parseJsonSafe(res);
    throw new ApiError(res.status, extractDetail(payload, res.status));
  }

  const convIdHeader = res.headers.get("X-Conversation-Id");
  if (convIdHeader) {
    options?.onConversationId?.(convIdHeader);
  }

  if (!res.body) {
    throw new ApiError(502, "Server did not return an event stream.");
  }

  let finalResponse: ProofResponse | null = null;
  let streamError: ApiError | null = null;

  try {
    await readSseStream(
      res.body,
      (frame) => {
        const event = parseAskStreamFrame(frame);
        if (!event) return;
        options?.onEvent?.(event);
        if (event.event === "final") {
          finalResponse = event.data;
        } else if (event.event === "error") {
          streamError = new ApiError(
            event.data.status_code || 502,
            normalizeBackendDetail(event.data.detail),
          );
        }
      },
      options?.signal,
    );
  } catch (err) {
    if (
      options?.signal?.aborted ||
      (err instanceof DOMException && err.name === "AbortError")
    ) {
      throw new StreamAbortedError();
    }
    throw new ApiError(0, "Connection interrupted while streaming proof.");
  }

  if (options?.signal?.aborted) {
    throw new StreamAbortedError();
  }
  if (streamError) {
    throw streamError;
  }
  return finalResponse;
}

export async function listConversations(
  workspaceId: string,
): Promise<ConversationSummary[]> {
  const data = await requestJson<{
    workspace_id: string;
    conversations: ConversationSummary[];
  }>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}/conversations`),
  );
  return data.conversations;
}

export function createConversation(
  workspaceId: string,
  title = "",
): Promise<ConversationSummary> {
  return requestJson<ConversationSummary>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}/conversations`),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    },
  );
}

export function listConversationMessages(
  conversationId: string,
): Promise<ConversationMessagesResponse> {
  return requestJson<ConversationMessagesResponse>(
    apiUrl(`/api/conversations/${encodeURIComponent(conversationId)}/messages`),
  );
}

export function deleteConversation(
  conversationId: string,
): Promise<{ conversation_id: string; deleted: boolean }> {
  return requestJson<{ conversation_id: string; deleted: boolean }>(
    apiUrl(`/api/conversations/${encodeURIComponent(conversationId)}`),
    { method: "DELETE" },
  );
}

export function transcribeWorkspaceAudio(
  workspaceId: string,
  audioBlob: Blob,
  filename: string,
): Promise<TranscribeResponse> {
  const formData = new FormData();
  formData.append("audio", audioBlob, filename);
  return requestJson<TranscribeResponse>(
    apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}/transcribe`),
    {
      method: "POST",
      body: formData,
    },
  );
}

/**
 * Execute read-only SQL in DuckDB sandbox.
 * Distinguishes Guard 2 HTTP 400 (`blocked: true`) from DuckDB runtime errors (`HTTP 200`, `proof.error`).
 */
export async function runWorkspaceSql(
  workspaceId: string,
  body: SqlRequest,
): Promise<SqlPlaygroundResult> {
  let res: Response;
  try {
    res = await fetch(
      apiUrl(`/api/workspaces/${encodeURIComponent(workspaceId)}/sql`),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
      },
    );
  } catch {
    throw new ApiError(
      0,
      "Unable to reach backend API. Verify FastAPI is running on port 8000.",
    );
  }

  const payload = await parseJsonSafe(res);
  if (res.status === 400 && payload && typeof payload === "object") {
    const obj = payload as { detail?: unknown; proof?: SqlExecutionProof };
    if (obj.proof) {
      return {
        blocked: true,
        detail:
          typeof obj.detail === "string"
            ? normalizeBackendDetail(obj.detail)
            : STATUS_FALLBACK_EN[400],
        proof: obj.proof,
      };
    }
  }
  if (!res.ok) {
    throw new ApiError(res.status, extractDetail(payload, res.status));
  }
  return {
    blocked: false,
    proof: payload as SqlExecutionProof,
  };
}
