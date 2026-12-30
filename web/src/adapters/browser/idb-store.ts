import type {
  ConversationMessage,
  ConversationMessagesResponse,
  ConversationSummary,
  InferenceMode,
  ProofResponse,
  SemanticLayerStatus,
  TrapWarning,
  WorkspaceDetail,
  WorkspaceMeta,
  WorkspaceSummary,
} from "@/lib/types";

export interface StoredRawFile {
  name: string;
  ext: string;
  tableName: string;
  bytes: Uint8Array;
  /** Original Excel sheet name when ingested from .xlsx (defaults to tableName). */
  sheetName?: string;
  /** 1-based row number of the first data row in the source sheet (defaults to 1). */
  sourceRowOffset?: number;
}

export interface StoredWorkspaceRecord {
  workspace_id: string;
  display_name: string | null;
  meta: WorkspaceMeta;
  traps: TrapWarning[];
  rulebook: string;
  semantic_layer: SemanticLayerStatus;
  created_at: string;
  updated_at: string;
  /** Versioned OPFS filename for atomic overwrites without deleting the old DB up front. */
  opfsFileName?: string;
  /** Stored only as a fallback when OPFS is unavailable (or <= 20 MB) so reload can rehydrate DuckDB-Wasm. */
  rawFiles?: StoredRawFile[];
}

const DB_NAME = "sheetproof_browser_v4";
const DB_VERSION = 2;
const STORE_WORKSPACES = "workspaces";
const STORE_CONVERSATIONS = "conversations";
const STORE_MESSAGES = "messages";

// Graceful in-memory fallback when IndexedDB is unavailable (e.g. private/restricted contexts or node tests)
const memWorkspaces = new Map<string, StoredWorkspaceRecord>();
const memConversations = new Map<string, ConversationSummary>();
const memMessages = new Map<string, ConversationMessage>();
let memAppendLock: Promise<unknown> = Promise.resolve();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        const tx = req.transaction;
        if (!db.objectStoreNames.contains(STORE_WORKSPACES)) {
          db.createObjectStore(STORE_WORKSPACES, { keyPath: "workspace_id" });
        }
        if (!db.objectStoreNames.contains(STORE_CONVERSATIONS)) {
          const convStore = db.createObjectStore(STORE_CONVERSATIONS, {
            keyPath: "id",
          });
          convStore.createIndex("workspace_id", "workspace_id", {
            unique: false,
          });
        }
        let msgStore: IDBObjectStore;
        if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
          msgStore = db.createObjectStore(STORE_MESSAGES, {
            keyPath: "id",
          });
          msgStore.createIndex("conversation_id", "conversation_id", {
            unique: false,
          });
          msgStore.createIndex("workspace_id", "workspace_id", {
            unique: false,
          });
        } else if (tx) {
          msgStore = tx.objectStore(STORE_MESSAGES);
        } else {
          return;
        }
        if (!msgStore.indexNames.contains("conversation_id_seq")) {
          // Resequence any legacy duplicate (conversation_id, seq) rows before adding unique index.
          const getAllReq = msgStore.getAll();
          getAllReq.onsuccess = () => {
            const all = (getAllReq.result ?? []) as ConversationMessage[];
            const byConv = new Map<string, ConversationMessage[]>();
            for (const m of all) {
              const list = byConv.get(m.conversation_id) ?? [];
              list.push(m);
              byConv.set(m.conversation_id, list);
            }
            for (const list of byConv.values()) {
              list.sort(
                (a, b) =>
                  a.seq - b.seq ||
                  Date.parse(a.created_at) - Date.parse(b.created_at),
              );
              const seen = new Set<number>();
              let next = 1;
              for (const m of list) {
                if (seen.has(m.seq)) {
                  m.seq = next;
                  msgStore.put(m);
                } else {
                  next = Math.max(next, m.seq + 1);
                }
                seen.add(m.seq);
              }
            }
            msgStore.createIndex(
              "conversation_id_seq",
              ["conversation_id", "seq"],
              { unique: true },
            );
          };
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function randomId(prefix: string): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${prefix}_${hex}`;
}

export function toWorkspaceSummary(
  rec: StoredWorkspaceRecord,
): WorkspaceSummary {
  const tables = rec.meta.tables ?? [];
  const rowCount = tables.reduce((sum, t) => sum + (t.rows ?? 0), 0);
  const traps = rec.traps ?? [];
  const highCount = traps.filter((t) => t.severity === "high").length;
  return {
    workspace_id: rec.workspace_id,
    display_name: rec.display_name,
    table_count: tables.length,
    row_count: rowCount,
    trap_count: traps.length,
    high_trap_count: highCount,
    has_rulebook: Boolean(rec.rulebook?.trim()),
    semantic_layer: rec.semantic_layer ?? {
      has_views: false,
      has_debts: false,
    },
    created_at: rec.created_at,
    updated_at: rec.updated_at,
  };
}

export function toWorkspaceDetail(
  rec: StoredWorkspaceRecord,
  openedMs = 0,
): WorkspaceDetail {
  return {
    workspace_id: rec.workspace_id,
    display_name: rec.display_name,
    meta: rec.meta,
    traps: rec.traps,
    rulebook: rec.rulebook,
    semantic_layer: rec.semantic_layer ?? {
      has_views: false,
      has_debts: false,
    },
    opened_ms: Math.round(openedMs * 100) / 100,
  };
}

export async function idbListWorkspaces(): Promise<WorkspaceSummary[]> {
  const db = await openIdb();
  if (!db) {
    return Array.from(memWorkspaces.values())
      .sort((a, b) => a.workspace_id.localeCompare(b.workspace_id))
      .map(toWorkspaceSummary);
  }
  const tx = db.transaction(STORE_WORKSPACES, "readonly");
  const rows = (await reqToPromise(
    tx.objectStore(STORE_WORKSPACES).getAll(),
  )) as StoredWorkspaceRecord[];
  return rows
    .sort((a, b) => a.workspace_id.localeCompare(b.workspace_id))
    .map(toWorkspaceSummary);
}

export async function idbGetWorkspace(
  workspaceId: string,
): Promise<StoredWorkspaceRecord | null> {
  const db = await openIdb();
  if (!db) {
    return memWorkspaces.get(workspaceId) ?? null;
  }
  const tx = db.transaction(STORE_WORKSPACES, "readonly");
  const rec = (await reqToPromise(
    tx.objectStore(STORE_WORKSPACES).get(workspaceId),
  )) as StoredWorkspaceRecord | undefined;
  return rec ?? null;
}

export async function idbPutWorkspace(
  record: StoredWorkspaceRecord,
): Promise<void> {
  const db = await openIdb();
  if (!db) {
    memWorkspaces.set(record.workspace_id, record);
    return;
  }
  const tx = db.transaction(STORE_WORKSPACES, "readwrite");
  tx.objectStore(STORE_WORKSPACES).put(record);
  await txDone(tx);
}

export async function idbRenameWorkspace(
  workspaceId: string,
  displayName: string,
): Promise<WorkspaceSummary | null> {
  const rec = await idbGetWorkspace(workspaceId);
  if (!rec) return null;
  const updated: StoredWorkspaceRecord = {
    ...rec,
    display_name: displayName,
    meta: { ...rec.meta, display_name: displayName },
    updated_at: new Date().toISOString(),
  };
  await idbPutWorkspace(updated);
  return toWorkspaceSummary(updated);
}

export async function idbDeleteWorkspace(
  workspaceId: string,
): Promise<boolean> {
  const db = await openIdb();
  if (!db) {
    const existed = memWorkspaces.delete(workspaceId);
    for (const [cid, conv] of memConversations.entries()) {
      if (conv.workspace_id === workspaceId) memConversations.delete(cid);
    }
    for (const [mid, msg] of memMessages.entries()) {
      if (msg.workspace_id === workspaceId) memMessages.delete(mid);
    }
    return existed;
  }
  const existing = await idbGetWorkspace(workspaceId);
  if (!existing) return false;
  const tx = db.transaction(
    [STORE_WORKSPACES, STORE_CONVERSATIONS, STORE_MESSAGES],
    "readwrite",
  );
  tx.objectStore(STORE_WORKSPACES).delete(workspaceId);

  const convIdx = tx.objectStore(STORE_CONVERSATIONS).index("workspace_id");
  const convKeys = await reqToPromise(convIdx.getAllKeys(workspaceId));
  for (const key of convKeys) {
    tx.objectStore(STORE_CONVERSATIONS).delete(key);
  }

  const msgIdx = tx.objectStore(STORE_MESSAGES).index("workspace_id");
  const msgKeys = await reqToPromise(msgIdx.getAllKeys(workspaceId));
  for (const key of msgKeys) {
    tx.objectStore(STORE_MESSAGES).delete(key);
  }

  await txDone(tx);
  return true;
}

export async function idbListConversations(
  workspaceId: string,
): Promise<ConversationSummary[]> {
  const db = await openIdb();
  let convs: ConversationSummary[];
  let msgs: ConversationMessage[];
  if (!db) {
    convs = Array.from(memConversations.values()).filter(
      (c) => c.workspace_id === workspaceId,
    );
    msgs = Array.from(memMessages.values()).filter(
      (m) => m.workspace_id === workspaceId,
    );
  } else {
    const tx = db.transaction(
      [STORE_CONVERSATIONS, STORE_MESSAGES],
      "readonly",
    );
    convs = (await reqToPromise(
      tx
        .objectStore(STORE_CONVERSATIONS)
        .index("workspace_id")
        .getAll(workspaceId),
    )) as ConversationSummary[];
    msgs = (await reqToPromise(
      tx.objectStore(STORE_MESSAGES).index("workspace_id").getAll(workspaceId),
    )) as ConversationMessage[];
  }
  const counts = new Map<string, number>();
  for (const m of msgs) {
    counts.set(m.conversation_id, (counts.get(m.conversation_id) ?? 0) + 1);
  }
  return convs
    .map((c) => ({ ...c, message_count: counts.get(c.id) ?? 0 }))
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
}

export async function idbCreateConversation(
  workspaceId: string,
  title = "",
  isDefault = false,
): Promise<ConversationSummary> {
  const now = new Date().toISOString();
  const conv: ConversationSummary = {
    id: randomId("bconv"),
    workspace_id: workspaceId,
    title: title.trim(),
    is_default: isDefault,
    message_count: 0,
    created_at: now,
    updated_at: now,
  };
  const db = await openIdb();
  if (!db) {
    memConversations.set(conv.id, conv);
    return conv;
  }
  const tx = db.transaction(STORE_CONVERSATIONS, "readwrite");
  tx.objectStore(STORE_CONVERSATIONS).put(conv);
  await txDone(tx);
  return conv;
}

export async function idbGetConversationForWorkspace(
  workspaceId: string,
  conversationId: string,
): Promise<ConversationSummary | null> {
  const res = await idbListMessages(conversationId);
  if (!res || res.conversation.workspace_id !== workspaceId) {
    return null;
  }
  return res.conversation;
}

export async function idbGetOrCreateDefaultConversation(
  workspaceId: string,
): Promise<ConversationSummary> {
  const convs = await idbListConversations(workspaceId);
  const existing = convs.find((c) => c.is_default);
  if (existing) return existing;
  return idbCreateConversation(workspaceId, "", true);
}

export async function idbListMessages(
  conversationId: string,
): Promise<ConversationMessagesResponse | null> {
  const db = await openIdb();
  let conv: ConversationSummary | undefined;
  let msgs: ConversationMessage[];
  if (!db) {
    conv = memConversations.get(conversationId);
    msgs = Array.from(memMessages.values()).filter(
      (m) => m.conversation_id === conversationId,
    );
  } else {
    const tx = db.transaction(
      [STORE_CONVERSATIONS, STORE_MESSAGES],
      "readonly",
    );
    conv = (await reqToPromise(
      tx.objectStore(STORE_CONVERSATIONS).get(conversationId),
    )) as ConversationSummary | undefined;
    msgs = (await reqToPromise(
      tx
        .objectStore(STORE_MESSAGES)
        .index("conversation_id")
        .getAll(conversationId),
    )) as ConversationMessage[];
  }
  if (!conv) return null;
  msgs.sort((a, b) => a.seq - b.seq);
  return {
    conversation: { ...conv, message_count: msgs.length },
    messages: msgs,
  };
}

function buildTurnRecords({
  conv,
  msgs,
  workspaceId,
  conversationId,
  question,
  mode,
  asOfDate,
  proof,
}: {
  conv: ConversationSummary;
  msgs: ConversationMessage[];
  workspaceId: string;
  conversationId: string;
  question: string;
  mode: InferenceMode;
  asOfDate: string | null;
  proof: ProofResponse;
}): {
  userMsg: ConversationMessage;
  assistantMsg: ConversationMessage;
  updatedConv: ConversationSummary;
} {
  const now = new Date().toISOString();
  const maxSeq = msgs.reduce((max, item) => Math.max(max, item.seq), 0);
  const nextSeq = maxSeq + 1;
  const userMsg: ConversationMessage = {
    id: randomId("bmsg"),
    conversation_id: conversationId,
    workspace_id: workspaceId,
    seq: nextSeq,
    role: "user",
    content: question,
    resolved_question: proof.resolved_question ?? null,
    mode,
    as_of_date: asOfDate,
    proof: null,
    created_at: now,
  };
  const assistantMsg: ConversationMessage = {
    id: randomId("bmsg"),
    conversation_id: conversationId,
    workspace_id: workspaceId,
    seq: nextSeq + 1,
    role: "assistant",
    content: "",
    resolved_question: proof.resolved_question ?? null,
    mode,
    as_of_date: asOfDate,
    proof,
    created_at: now,
  };
  const cleanTitle =
    conv.title?.trim() ||
    (question.trim().length > 60
      ? `${question.trim().slice(0, 59)}…`
      : question.trim());
  const updatedConv: ConversationSummary = {
    ...conv,
    title: cleanTitle,
    message_count: msgs.length + 2,
    updated_at: now,
  };
  return { userMsg, assistantMsg, updatedConv };
}

export async function idbAppendTurn({
  workspaceId,
  conversationId,
  question,
  mode,
  asOfDate,
  proof,
}: {
  workspaceId: string;
  conversationId: string;
  question: string;
  mode: InferenceMode;
  asOfDate: string | null;
  proof: ProofResponse;
}): Promise<void> {
  const db = await openIdb();
  if (!db) {
    const run = async () => {
      const conv = memConversations.get(conversationId);
      if (!conv || conv.workspace_id !== workspaceId) {
        throw new Error(
          `Conversation '${conversationId}' does not belong to workspace '${workspaceId}'.`,
        );
      }
      const msgs = Array.from(memMessages.values()).filter(
        (m) => m.conversation_id === conversationId,
      );
      const { userMsg, assistantMsg, updatedConv } = buildTurnRecords({
        conv,
        msgs,
        workspaceId,
        conversationId,
        question,
        mode,
        asOfDate,
        proof,
      });
      memMessages.set(userMsg.id, userMsg);
      memMessages.set(assistantMsg.id, assistantMsg);
      memConversations.set(updatedConv.id, updatedConv);
    };
    const next = memAppendLock.then(run, run);
    memAppendLock = next.then(
      () => undefined,
      () => undefined,
    );
    await next;
    return;
  }

  // Single readwrite transaction serializes seq allocation atomically across browser tabs.
  const tx = db.transaction([STORE_CONVERSATIONS, STORE_MESSAGES], "readwrite");
  const convStore = tx.objectStore(STORE_CONVERSATIONS);
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const conv = (await reqToPromise(convStore.get(conversationId))) as
    | ConversationSummary
    | undefined;
  if (!conv || conv.workspace_id !== workspaceId) {
    tx.abort();
    await txDone(tx).catch(() => undefined);
    throw new Error(
      `Conversation '${conversationId}' does not belong to workspace '${workspaceId}'.`,
    );
  }
  const msgs = (await reqToPromise(
    msgStore.index("conversation_id").getAll(conversationId),
  )) as ConversationMessage[];
  const { userMsg, assistantMsg, updatedConv } = buildTurnRecords({
    conv,
    msgs,
    workspaceId,
    conversationId,
    question,
    mode,
    asOfDate,
    proof,
  });
  msgStore.put(userMsg);
  msgStore.put(assistantMsg);
  convStore.put(updatedConv);
  await txDone(tx);
}

export async function idbDeleteConversation(
  conversationId: string,
): Promise<boolean> {
  const db = await openIdb();
  if (!db) {
    const existed = memConversations.delete(conversationId);
    for (const [mid, msg] of memMessages.entries()) {
      if (msg.conversation_id === conversationId) memMessages.delete(mid);
    }
    return existed;
  }
  const tx = db.transaction([STORE_CONVERSATIONS, STORE_MESSAGES], "readwrite");
  tx.objectStore(STORE_CONVERSATIONS).delete(conversationId);
  const msgIdx = tx.objectStore(STORE_MESSAGES).index("conversation_id");
  const msgKeys = await reqToPromise(msgIdx.getAllKeys(conversationId));
  for (const key of msgKeys) {
    tx.objectStore(STORE_MESSAGES).delete(key);
  }
  await txDone(tx);
  return true;
}

export async function idbClearDefaultHistory(
  workspaceId: string,
): Promise<boolean> {
  const convs = await idbListConversations(workspaceId);
  const def = convs.find((c) => c.is_default);
  if (!def) return false;
  return idbDeleteConversation(def.id);
}
