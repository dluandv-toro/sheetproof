import { ApiError, StreamAbortedError } from "@/lib/api";
import type {
  AskRequest,
  BuildSemanticRequest,
  ConversationMessagesResponse,
  ConversationSummary,
  HealthResponse,
  ProofResponse,
  SqlPlaygroundResult,
  SqlRequest,
  TranscribeResponse,
  WorkspaceDetail,
  WorkspaceMeta,
  WorkspaceSummary,
} from "@/lib/types";
import { summarizeBrowserHistory } from "./browser/browser-context";
import { runBrowserAskStream } from "./browser/browser-engine";
import { isByokConfigured, readByokConfig } from "./browser/byok-config";
import {
  ByokTranscribeError,
  transcribeAudioWithGeminiByok,
  validateGeminiByokForDictation,
} from "./browser/byok-transcribe";
import {
  deleteOpfsFileByName,
  deleteWorkspaceDuckDbFile,
  executeWorkspaceReadonlySql,
  getBrowserStorageMode,
  ingestWorkspaceFilesInDuckDb,
  isDuckDbWasmLoaded,
  legacyOpfsFileName,
} from "./browser/duckdb-runtime";
import {
  DUCKDB_DEMO_STAGE_LABELS,
  DUCKDB_UPLOAD_STAGE_LABELS,
  type DuckDbLoadStage,
  type DuckDbStageCallback,
} from "./browser-stages";

export {
  DUCKDB_DEMO_STAGE_LABELS,
  DUCKDB_UPLOAD_STAGE_LABELS,
  type DuckDbLoadStage,
  type DuckDbStageCallback,
};

import {
  BrowserUploadError,
  computeSha256Hex,
  prepareBrowserUpload,
} from "./browser/browser-upload";
import {
  idbAppendTurn,
  idbClearDefaultHistory,
  idbCreateConversation,
  idbDeleteConversation,
  idbDeleteWorkspace,
  idbGetOrCreateDefaultConversation,
  idbGetWorkspace,
  idbListConversations,
  idbListMessages,
  idbListWorkspaces,
  idbPutWorkspace,
  idbRenameWorkspace,
  type StoredRawFile,
  type StoredWorkspaceRecord,
  toWorkspaceDetail,
} from "./browser/idb-store";
import type { AskStreamCallbacks, ExecutionAdapter } from "./types";

const WORKSPACE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function slugifyTableName(fileName: string, used: Set<string>): string {
  const dot = fileName.lastIndexOf(".");
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ascii = stem
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  let base = ascii || "table";
  if (/^[0-9]/.test(base)) base = `t_${base}`;
  let name = base;
  let n = 2;
  while (used.has(name)) {
    name = `${base}_${n}`;
    n += 1;
  }
  used.add(name);
  return name;
}

function validateWsId(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.includes("..") || !WORKSPACE_ID_RE.test(cleaned)) {
    throw new ApiError(
      400,
      `Invalid workspace_id '${raw}': use letters, digits, '.', '-', or '_' (no '..').`,
    );
  }
  return cleaned;
}

async function ingestAndSaveWorkspace({
  workspaceId,
  displayName,
  files,
  readme = "",
  rulebook,
  rulebookSha256,
  overwrite,
  onStage,
}: {
  workspaceId: string;
  displayName: string | null;
  files: StoredRawFile[];
  readme?: string;
  rulebook: string;
  rulebookSha256?: string | null;
  overwrite: boolean;
  onStage?: DuckDbStageCallback;
}): Promise<WorkspaceDetail> {
  const t0 = performance.now();
  const existing = await idbGetWorkspace(workspaceId);
  if (existing && !overwrite) {
    throw new ApiError(
      409,
      `Workspace '${workspaceId}' already exists in local browser storage.`,
    );
  }

  const prevOpfsFile = existing
    ? (existing.opfsFileName ?? legacyOpfsFileName(workspaceId))
    : undefined;

  const scanned = await ingestWorkspaceFilesInDuckDb(
    workspaceId,
    files,
    onStage,
  );
  const now = new Date().toISOString();
  const hasRulebook = Boolean(rulebook.trim());
  const resolvedRulebookSha =
    rulebookSha256 !== undefined
      ? rulebookSha256
      : hasRulebook
        ? await computeSha256Hex(rulebook)
        : null;
  const meta: WorkspaceMeta = {
    workspace_id: workspaceId,
    display_name: displayName,
    tables: scanned.tables,
    readme,
    has_rulebook: hasRulebook,
    rulebook_sha256: resolvedRulebookSha,
    semantic_layer: { has_views: false, has_debts: false },
    excluded_tables: scanned.excludedTables,
  };
  const totalRawBytes = files.reduce((s, f) => s + f.bytes.byteLength, 0);
  const record: StoredWorkspaceRecord = {
    workspace_id: workspaceId,
    display_name: displayName,
    meta,
    traps: scanned.traps,
    rulebook,
    semantic_layer: { has_views: false, has_debts: false },
    created_at: existing?.created_at ?? now,
    updated_at: now,
    opfsFileName: scanned.opfsFileName,
    // Keep raw buffers in IndexedDB as a self-healing safety net (<= 20 MB) or when OPFS is unavailable
    rawFiles:
      !scanned.usedOpfs || totalRawBytes <= 20 * 1024 * 1024
        ? files
        : undefined,
  };
  await idbPutWorkspace(record);
  if (prevOpfsFile && prevOpfsFile !== scanned.opfsFileName) {
    await deleteOpfsFileByName(prevOpfsFile);
  }
  return toWorkspaceDetail(record, performance.now() - t0);
}

export async function loadDemoRetailWorkspace(
  onStage?: DuckDbStageCallback,
): Promise<WorkspaceDetail> {
  onStage?.(isDuckDbWasmLoaded() ? "data" : "engine");
  const manifestRes = await fetch("/demo/demo_manifest.json");
  if (!manifestRes.ok) {
    throw new ApiError(
      500,
      "Could not load /demo/demo_manifest.json from static assets.",
    );
  }
  const manifest = (await manifestRes.json()) as {
    workspace_id: string;
    display_name: string;
    csv_url?: string;
    parquet_url?: string;
    table_name: string;
    source_file: string;
    rulebook: string;
  };
  const dataUrl = manifest.csv_url ?? manifest.parquet_url;
  if (!dataUrl) {
    throw new ApiError(
      500,
      "Demo manifest is missing both csv_url and parquet_url.",
    );
  }
  const ext = manifest.csv_url ? ".csv" : ".parquet";
  const fileName =
    manifest.source_file ||
    (manifest.csv_url ? "demo_retail.csv" : "demo_retail.parquet");
  const dataRes = await fetch(dataUrl);
  if (!dataRes.ok) {
    throw new ApiError(500, `Could not load ${dataUrl} from static assets.`);
  }
  const bytes = new Uint8Array(await dataRes.arrayBuffer());
  return ingestAndSaveWorkspace({
    workspaceId: manifest.workspace_id,
    displayName: manifest.display_name,
    files: [
      {
        name: fileName,
        ext,
        tableName: manifest.table_name,
        bytes,
      },
    ],
    rulebook: manifest.rulebook,
    overwrite: true,
    onStage,
  });
}

export const browserExecutionAdapter: ExecutionAdapter = {
  mode: "browser",
  capabilities: {
    streaming: true,
    multiThread: true,
    semanticBuild: false,
    voiceDictation: true,
    localPersistence: true,
  },

  async getHealth(): Promise<HealthResponse> {
    const [storageMode, workspaces] = await Promise.all([
      getBrowserStorageMode(),
      idbListWorkspaces(),
    ]);
    const cfg = readByokConfig();
    return {
      status: "ok",
      service: "sheetproof-browser-wasm",
      llm_configured: isByokConfigured(cfg),
      llm_backend:
        storageMode === "opfs" ? "duckdb-wasm-opfs" : "duckdb-wasm-memory-idb",
      model_name: cfg.model || null,
      workspaces_count: workspaces.length,
      fast_budget: {
        mode: "fast",
        wave1_samples: 2,
        wave2_samples: 2,
        max_llm_calls: 6,
        max_repairs: 1,
        call_timeout_s: 30,
        total_timeout_s: 90,
      },
    };
  },

  async listWorkspaces(): Promise<WorkspaceSummary[]> {
    return idbListWorkspaces();
  },

  async getWorkspace(workspaceId: string): Promise<WorkspaceDetail> {
    const t0 = performance.now();
    const rec = await idbGetWorkspace(workspaceId);
    if (!rec) {
      throw new ApiError(
        404,
        `Workspace '${workspaceId}' not found in browser storage.`,
      );
    }
    return toWorkspaceDetail(rec, performance.now() - t0);
  },

  async createWorkspace(formData, options): Promise<WorkspaceDetail> {
    const rawId = String(formData.get("workspace_id") ?? "");
    const workspaceId = validateWsId(rawId);
    const overwrite = String(formData.get("overwrite") ?? "false") === "true";
    const uploaded = formData
      .getAll("files")
      .filter((v): v is File => v instanceof File);
    const calFile = formData.get("calendar_file");
    const rbFile = formData.get("rulebook_file");
    const rbText = String(formData.get("rulebook_text") ?? "");

    let prepared: Awaited<ReturnType<typeof prepareBrowserUpload>>;
    try {
      prepared = await prepareBrowserUpload({
        uploadedFiles: uploaded,
        calendarFile: calFile instanceof File ? calFile : null,
        rulebookFile: rbFile instanceof File ? rbFile : null,
        rulebookText: rbText,
        slugifyTableName,
        parseXlsx: async (file, usedTableNames, slugify) => {
          const { parseXlsxFileToRawFiles, XlsxIngestError } = await import(
            "./browser/browser-xlsx"
          );
          try {
            return await parseXlsxFileToRawFiles(file, usedTableNames, slugify);
          } catch (err) {
            if (err instanceof XlsxIngestError) {
              throw new BrowserUploadError(err.status, err.message);
            }
            throw err;
          }
        },
      });
    } catch (err) {
      if (err instanceof BrowserUploadError) {
        throw new ApiError(err.status, err.message);
      }
      throw err;
    }

    const totalBytes = prepared.files.reduce(
      (s, f) => s + f.bytes.byteLength,
      0,
    );
    options?.onProgress?.(totalBytes, totalBytes);

    return ingestAndSaveWorkspace({
      workspaceId,
      displayName: null,
      files: prepared.files,
      readme: prepared.readme,
      rulebook: prepared.rulebook,
      rulebookSha256: prepared.rulebookSha256,
      overwrite,
      onStage: options?.onStage,
    });
  },

  async renameWorkspace(
    workspaceId: string,
    displayName: string,
  ): Promise<WorkspaceSummary> {
    const cleaned = displayName.trim();
    if (!cleaned || cleaned.length > 80) {
      throw new ApiError(400, "Display name must be 1–80 characters.");
    }
    const updated = await idbRenameWorkspace(workspaceId, cleaned);
    if (!updated) {
      throw new ApiError(404, `Workspace '${workspaceId}' not found.`);
    }
    return updated;
  },

  async deleteWorkspace(
    workspaceId: string,
  ): Promise<{ workspace_id: string; deleted: boolean }> {
    await deleteWorkspaceDuckDbFile(workspaceId);
    const deleted = await idbDeleteWorkspace(workspaceId);
    return { workspace_id: workspaceId, deleted };
  },

  async buildSemantic(
    _workspaceId: string,
    _body: BuildSemanticRequest,
  ): Promise<WorkspaceDetail> {
    throw new ApiError(
      400,
      "Semantic view/debt builders require Server mode. Switch engine in Settings to run them.",
    );
  },

  async runSql(
    workspaceId: string,
    body: SqlRequest,
  ): Promise<SqlPlaygroundResult> {
    return executeWorkspaceReadonlySql(workspaceId, body.sql, {
      maxRows: body.max_rows ?? 2000,
      timeoutMs: Math.round((body.timeout_s ?? 20) * 1000),
      allowFromFirst: false,
    });
  },

  async askStream(
    workspaceId: string,
    body: AskRequest,
    callbacks?: AskStreamCallbacks,
  ): Promise<ProofResponse | null> {
    const rec = await idbGetWorkspace(workspaceId);
    if (!rec) {
      throw new ApiError(404, `Workspace '${workspaceId}' not found.`);
    }
    let conv: ConversationSummary;
    let convMessages: Awaited<ReturnType<typeof idbListMessages>>;
    if (body.conversation_id) {
      convMessages = await idbListMessages(body.conversation_id);
      if (
        !convMessages ||
        convMessages.conversation.workspace_id !== workspaceId
      ) {
        throw new ApiError(
          404,
          `Conversation '${body.conversation_id}' not found in workspace '${workspaceId}'.`,
        );
      }
      conv = convMessages.conversation;
    } else {
      conv = await idbGetOrCreateDefaultConversation(workspaceId);
      convMessages = await idbListMessages(conv.id);
    }
    callbacks?.onConversationId?.(conv.id);

    const history =
      body.use_history === false
        ? undefined
        : summarizeBrowserHistory(convMessages?.messages ?? [], 3);

    const cfg = readByokConfig();
    const qId = body.question_id || `bq_${Date.now()}`;
    try {
      const resp = await runBrowserAskStream({
        question: body.question,
        questionId: qId,
        mode: body.mode ?? "fast",
        asOfDate: body.as_of_date ?? null,
        meta: rec.meta,
        traps: rec.traps,
        rulebook: rec.rulebook,
        llmConfig: cfg,
        history,
        signal: callbacks?.signal,
        onEvent: callbacks?.onEvent,
        execSql: (sql) =>
          executeWorkspaceReadonlySql(workspaceId, sql, {
            maxRows: 2000,
            timeoutMs: 20_000,
            allowFromFirst: true,
          }),
      });
      if (resp) {
        await idbAppendTurn({
          workspaceId,
          conversationId: conv.id,
          question: body.question,
          mode: body.mode ?? "fast",
          asOfDate: body.as_of_date ?? null,
          proof: resp,
        });
      }
      return resp;
    } catch (err) {
      if (callbacks?.signal?.aborted) {
        throw new StreamAbortedError();
      }
      throw err;
    }
  },

  async listConversations(workspaceId: string): Promise<ConversationSummary[]> {
    return idbListConversations(workspaceId);
  },

  async createConversation(
    workspaceId: string,
    title = "",
  ): Promise<ConversationSummary> {
    return idbCreateConversation(workspaceId, title, false);
  },

  async listMessages(
    conversationId: string,
  ): Promise<ConversationMessagesResponse> {
    const res = await idbListMessages(conversationId);
    if (!res) {
      throw new ApiError(404, `Conversation '${conversationId}' not found.`);
    }
    return res;
  },

  async deleteConversation(
    conversationId: string,
  ): Promise<{ conversation_id: string; deleted: boolean }> {
    const deleted = await idbDeleteConversation(conversationId);
    return { conversation_id: conversationId, deleted };
  },

  async clearDefaultHistory(
    workspaceId: string,
  ): Promise<{ workspace_id: string; deleted: boolean }> {
    const deleted = await idbClearDefaultHistory(workspaceId);
    return { workspace_id: workspaceId, deleted };
  },

  async transcribeAudio(
    workspaceId: string,
    audioBlob: Blob,
    filename: string,
  ): Promise<TranscribeResponse> {
    let apiKey: string;
    try {
      apiKey = validateGeminiByokForDictation(readByokConfig());
    } catch (err) {
      if (err instanceof ByokTranscribeError) {
        throw new ApiError(err.status, err.message);
      }
      throw err;
    }

    const rec = await idbGetWorkspace(workspaceId);
    if (!rec) {
      throw new ApiError(
        404,
        `Workspace '${workspaceId}' not found in browser storage.`,
      );
    }

    try {
      return await transcribeAudioWithGeminiByok({
        audioBlob,
        filename,
        apiKey,
        tables: rec.meta.tables,
      });
    } catch (err) {
      if (err instanceof ByokTranscribeError) {
        throw new ApiError(err.status, err.message);
      }
      throw err;
    }
  },
};
