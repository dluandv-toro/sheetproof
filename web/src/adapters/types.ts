import type { UploadProgressOptions } from "@/lib/api";
import type {
  AskRequest,
  AskStreamEvent,
  BuildSemanticRequest,
  ConversationMessagesResponse,
  ConversationSummary,
  HealthResponse,
  ProofResponse,
  SqlPlaygroundResult,
  SqlRequest,
  TranscribeResponse,
  WorkspaceDetail,
  WorkspaceSummary,
} from "@/lib/types";

export type ExecutionMode = "server" | "browser";

export interface AdapterCapabilities {
  streaming: boolean;
  multiThread: boolean;
  semanticBuild: boolean;
  voiceDictation: boolean;
  localPersistence: boolean;
}

export interface AskStreamCallbacks {
  onEvent?: (event: AskStreamEvent) => void;
  onConversationId?: (conversationId: string) => void;
  signal?: AbortSignal;
}

export interface ExecutionAdapter {
  readonly mode: ExecutionMode;
  readonly capabilities: AdapterCapabilities;

  getHealth(): Promise<HealthResponse>;
  listWorkspaces(): Promise<WorkspaceSummary[]>;
  getWorkspace(workspaceId: string): Promise<WorkspaceDetail>;
  createWorkspace(
    formData: FormData,
    options?: UploadProgressOptions,
  ): Promise<WorkspaceDetail>;
  renameWorkspace(
    workspaceId: string,
    displayName: string,
  ): Promise<WorkspaceSummary>;
  deleteWorkspace(
    workspaceId: string,
  ): Promise<{ workspace_id: string; deleted: boolean }>;
  buildSemantic(
    workspaceId: string,
    body: BuildSemanticRequest,
  ): Promise<WorkspaceDetail>;
  runSql(workspaceId: string, body: SqlRequest): Promise<SqlPlaygroundResult>;
  askStream(
    workspaceId: string,
    body: AskRequest,
    callbacks?: AskStreamCallbacks,
  ): Promise<ProofResponse | null>;

  listConversations(workspaceId: string): Promise<ConversationSummary[]>;
  createConversation(
    workspaceId: string,
    title?: string,
  ): Promise<ConversationSummary>;
  listMessages(conversationId: string): Promise<ConversationMessagesResponse>;
  deleteConversation(
    conversationId: string,
  ): Promise<{ conversation_id: string; deleted: boolean }>;
  clearDefaultHistory(
    workspaceId: string,
  ): Promise<{ workspace_id: string; deleted: boolean }>;

  transcribeAudio?(
    workspaceId: string,
    audioBlob: Blob,
    filename: string,
  ): Promise<TranscribeResponse>;
}
