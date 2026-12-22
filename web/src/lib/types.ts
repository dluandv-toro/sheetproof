/** Strict TypeScript contracts mirroring `src/contracts.py` and `src/api.py`. */

export type TrapSeverity = "info" | "warning" | "high";
export type TrapScope = "workspace" | "view" | "query" | "answer";
export type ResponseStatus = "answered" | "abstain" | "unanswerable" | "error";
export type AbstainReason =
  | "conflicting"
  | "empty_result"
  | "insufficient_samples"
  | "timeout";
export type InferenceMode = "fast" | "thorough";

export interface InferenceBudget {
  mode: InferenceMode;
  wave1_samples: number;
  wave2_samples: number;
  max_llm_calls: number;
  max_repairs: number;
  call_timeout_s: number;
  total_timeout_s: number;
}

export interface TrapWarning {
  code: string;
  severity: TrapSeverity;
  scope: TrapScope;
  table: string | null;
  column: string | null;
  title: string;
  detail: string;
  affected_rows: number;
  sample_rows: Array<Record<string, unknown>>;
}

export interface MissingFilterValue {
  column?: string;
  value?: string;
  suggestion?: string | null;
  [key: string]: unknown;
}

export interface SqlLineage {
  tables: string[];
  columns: string[];
}

export interface SqlExecutionProof {
  sql: string;
  columns: string[];
  rows: unknown[][];
  total_rows_returned: number;
  elapsed_ms: number;
  error: string | null;
  missing_filter_values: MissingFilterValue[];
  sample_index: number | null;
  lineage?: SqlLineage | null;
}

export interface VoteGroup {
  key: string;
  type: string;
  answer: unknown;
  count: number;
  sample_indices: number[];
}

export interface ProofResponse {
  question_id: string;
  question: string;
  as_of_date: string | null;
  answer: unknown;
  confidence: number;
  status: ResponseStatus;
  vote_groups: VoteGroup[];
  winning_proof: SqlExecutionProof | null;
  alternative_proofs: SqlExecutionProof[];
  applied_rules: string[];
  trap_warnings: TrapWarning[];
  thinking: string | null;
  elapsed_ms: number;
  llm_calls_used: number;
  mode: InferenceMode;
  resolved_question?: string | null;
  abstain_reason?: AbstainReason | null;
  total_samples?: number;
}

export interface SemanticLayerStatus {
  has_views: boolean;
  has_debts: boolean;
  view_sql?: string;
  view_agree?: number;
  view_k?: number;
  view_description?: string;
  debt_description?: string;
  [key: string]: unknown;
}

export type ColumnProfileTuple = [
  name: string,
  dtype: string,
  distinct_count: number | null,
  samples: string[],
];

export interface TableProfile {
  name: string;
  source: string;
  rows: number;
  columns: ColumnProfileTuple[];
  all_rows?: unknown[][];
  order_level?: string[];
  [key: string]: unknown;
}

export interface ExcludedTableInfo {
  source_table: string;
  rows: number;
  reasons: Record<string, number>;
}

export interface WorkspaceMeta {
  workspace_id: string;
  display_name?: string | null;
  tables: TableProfile[];
  readme: string;
  has_rulebook: boolean;
  rulebook_sha256: string | null;
  semantic_layer?: SemanticLayerStatus;
  excluded_tables?: Record<string, ExcludedTableInfo>;
  fallback_views?: Record<string, string[]>;
  ingest_stats?: Record<string, unknown>;
}

export interface WorkspaceSummary {
  workspace_id: string;
  display_name?: string | null;
  table_count: number;
  row_count?: number;
  trap_count: number;
  high_trap_count: number;
  has_rulebook: boolean;
  semantic_layer: SemanticLayerStatus;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface WorkspaceDetail {
  workspace_id: string;
  display_name?: string | null;
  meta: WorkspaceMeta;
  traps: TrapWarning[];
  rulebook: string;
  semantic_layer: SemanticLayerStatus;
  opened_ms: number;
}

export interface HealthResponse {
  status: string;
  service: string;
  llm_configured: boolean;
  llm_backend: string;
  model_name: string | null;
  workspaces_count: number;
  fast_budget: InferenceBudget;
}

export interface AskRequest {
  question: string;
  as_of_date?: string | null;
  mode?: InferenceMode;
  question_id?: string | null;
  use_history?: boolean;
  conversation_id?: string | null;
}

export interface SqlRequest {
  sql: string;
  timeout_s?: number;
  max_rows?: number;
}

export interface SqlPlaygroundResult {
  blocked: boolean;
  detail?: string;
  proof: SqlExecutionProof;
}

export interface HistoryTurn {
  id: string;
  created_at?: string;
  question: string;
  resolved_question?: string | null;
  mode: InferenceMode;
  as_of_date?: string | null;
  response: ProofResponse;
}

export interface WorkspaceHistoryResponse {
  workspace_id: string;
  turns: HistoryTurn[];
}

export interface BuildSemanticRequest {
  build_views?: boolean;
  build_debts?: boolean;
  as_of_date?: string | null;
}

export interface TranscribeResponse {
  text: string;
  model: string;
}

export interface ConversationSummary {
  id: string;
  workspace_id: string;
  title: string;
  is_default: boolean;
  message_count?: number;
  created_at: string;
  updated_at: string;
}

export interface ConversationMessage {
  id: string;
  conversation_id: string;
  workspace_id: string;
  seq: number;
  role: "user" | "assistant";
  content: string;
  resolved_question?: string | null;
  mode?: InferenceMode | null;
  as_of_date?: string | null;
  proof: ProofResponse | null;
  created_at: string;
}

export interface ConversationMessagesResponse {
  conversation: ConversationSummary;
  messages: ConversationMessage[];
}

export interface RewriteEventData {
  original_question: string;
  resolved_question: string | null;
  rewritten: boolean;
  llm_calls_used: number;
}

export interface WaveStartEventData {
  wave: number;
  target_samples: number;
  thinking: boolean;
  llm_calls_used: number;
}

export interface SampleDoneEventData {
  wave: number;
  sample_index: number;
  repaired: boolean;
  ok: boolean;
  elapsed_ms: number;
  error: string | null;
  answer_type: string | null;
  answer_preview: unknown;
  sql_preview: string;
}

export interface VoteUpdateEventData {
  wave: number;
  early_stop: boolean;
  total_samples: number;
  valid_samples: number;
  confidence: number;
  leading_type: string | null;
  leading_answer: unknown;
  vote_groups: VoteGroup[];
}

export interface StreamErrorEventData {
  code: string;
  detail: string;
  status_code: number;
}

export type AskStreamEvent =
  | { event: "rewrite"; data: RewriteEventData }
  | { event: "wave_start"; data: WaveStartEventData }
  | { event: "sample_done"; data: SampleDoneEventData }
  | { event: "vote_update"; data: VoteUpdateEventData }
  | { event: "final"; data: ProofResponse }
  | { event: "error"; data: StreamErrorEventData };
