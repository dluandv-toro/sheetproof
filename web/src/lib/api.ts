/** Typed HTTP client calling FastAPI through Next.js `/api/*` rewrite proxy. */

import type {
  AskRequest,
  BuildSemanticRequest,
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

const STATUS_FALLBACK_VI: Record<number, string> = {
  400: "Yêu cầu không hợp lệ. Vui lòng kiểm tra lại dữ liệu đầu vào.",
  404: "Không tìm thấy sổ dữ liệu yêu cầu.",
  409: "Mã sổ dữ liệu đã tồn tại. Hãy đổi mã khác hoặc chọn ghi đè.",
  413: "Tổng dung lượng file vượt giới hạn cho phép (tối đa 50 MB).",
  502: "Máy chủ LLM trả lỗi. Vui lòng kiểm tra cấu hình hoặc thử lại.",
  503: "Chưa cấu hình mô hình LLM. Bạn vẫn xem bẫy dữ liệu và chạy SQL được.",
  504: "Quá thời gian chờ phản hồi từ máy chủ LLM.",
};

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
    if (typeof raw === "string" && raw.trim()) return raw;
    if (Array.isArray(raw) && raw.length > 0) {
      const first = raw[0];
      if (first && typeof first === "object" && "msg" in first) {
        return String((first as { msg: unknown }).msg);
      }
    }
  }
  return (
    STATUS_FALLBACK_VI[status] ??
    `Không thể kết nối máy chủ (HTTP ${status}). Vui lòng thử lại.`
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
      "Không thể kết nối tới backend API. Kiểm tra FastAPI đang chạy ở cổng 8000.",
    );
  }
  const payload = await parseJsonSafe(res);
  if (!res.ok) {
    throw new ApiError(res.status, extractDetail(payload, res.status));
  }
  return payload as T;
}

export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/api/health");
}

export async function listWorkspaces(): Promise<WorkspaceSummary[]> {
  const data = await requestJson<{ workspaces: WorkspaceSummary[] }>(
    "/api/workspaces",
  );
  return data.workspaces;
}

export function getWorkspace(workspaceId: string): Promise<WorkspaceDetail> {
  return requestJson<WorkspaceDetail>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}`,
  );
}

export function createWorkspace(formData: FormData): Promise<WorkspaceDetail> {
  return requestJson<WorkspaceDetail>("/api/workspaces", {
    method: "POST",
    body: formData,
  });
}

export function deleteWorkspace(
  workspaceId: string,
): Promise<{ workspace_id: string; deleted: boolean }> {
  return requestJson<{ workspace_id: string; deleted: boolean }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}`,
    { method: "DELETE" },
  );
}

export function buildWorkspaceSemantic(
  workspaceId: string,
  body: BuildSemanticRequest,
): Promise<WorkspaceDetail> {
  return requestJson<WorkspaceDetail>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/build-semantic`,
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
    `/api/workspaces/${encodeURIComponent(workspaceId)}/history`,
  );
}

export function clearWorkspaceHistory(
  workspaceId: string,
): Promise<{ workspace_id: string; deleted: boolean }> {
  return requestJson<{ workspace_id: string; deleted: boolean }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/history`,
    { method: "DELETE" },
  );
}

export function askWorkspace(
  workspaceId: string,
  body: AskRequest,
): Promise<ProofResponse> {
  return requestJson<ProofResponse>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/ask`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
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
    `/api/workspaces/${encodeURIComponent(workspaceId)}/transcribe`,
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
      `/api/workspaces/${encodeURIComponent(workspaceId)}/sql`,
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
      "Không thể kết nối tới backend API. Kiểm tra FastAPI đang chạy ở cổng 8000.",
    );
  }

  const payload = await parseJsonSafe(res);
  if (res.status === 400 && payload && typeof payload === "object") {
    const obj = payload as { detail?: unknown; proof?: SqlExecutionProof };
    if (obj.proof) {
      return {
        blocked: true,
        detail:
          typeof obj.detail === "string" ? obj.detail : STATUS_FALLBACK_VI[400],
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
