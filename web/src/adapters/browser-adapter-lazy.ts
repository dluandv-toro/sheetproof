import type { ExecutionAdapter } from "./types";

let adapterPromise: Promise<ExecutionAdapter> | null = null;

function loadBrowserAdapter(): Promise<ExecutionAdapter> {
  if (!adapterPromise) {
    adapterPromise = import("./browser-adapter").then(
      (mod) => mod.browserExecutionAdapter,
    );
  }
  return adapterPromise;
}

export const browserExecutionAdapterLazy: ExecutionAdapter = {
  mode: "browser",
  capabilities: {
    streaming: true,
    multiThread: true,
    semanticBuild: false,
    voiceDictation: true,
    localPersistence: true,
  },

  async getHealth() {
    return (await loadBrowserAdapter()).getHealth();
  },

  async listWorkspaces() {
    return (await loadBrowserAdapter()).listWorkspaces();
  },

  async getWorkspace(workspaceId) {
    return (await loadBrowserAdapter()).getWorkspace(workspaceId);
  },

  async createWorkspace(formData, options) {
    return (await loadBrowserAdapter()).createWorkspace(formData, options);
  },

  async renameWorkspace(workspaceId, displayName) {
    return (await loadBrowserAdapter()).renameWorkspace(
      workspaceId,
      displayName,
    );
  },

  async deleteWorkspace(workspaceId) {
    return (await loadBrowserAdapter()).deleteWorkspace(workspaceId);
  },

  async buildSemantic(workspaceId, body) {
    return (await loadBrowserAdapter()).buildSemantic(workspaceId, body);
  },

  async runSql(workspaceId, body) {
    return (await loadBrowserAdapter()).runSql(workspaceId, body);
  },

  async askStream(workspaceId, body, callbacks) {
    return (await loadBrowserAdapter()).askStream(workspaceId, body, callbacks);
  },

  async listConversations(workspaceId) {
    return (await loadBrowserAdapter()).listConversations(workspaceId);
  },

  async createConversation(workspaceId, title) {
    return (await loadBrowserAdapter()).createConversation(workspaceId, title);
  },

  async listMessages(conversationId) {
    return (await loadBrowserAdapter()).listMessages(conversationId);
  },

  async deleteConversation(conversationId) {
    return (await loadBrowserAdapter()).deleteConversation(conversationId);
  },

  async clearDefaultHistory(workspaceId) {
    return (await loadBrowserAdapter()).clearDefaultHistory(workspaceId);
  },

  async transcribeAudio(workspaceId, audioBlob, filename) {
    const adapter = await loadBrowserAdapter();
    if (!adapter.transcribeAudio) {
      throw new Error("Voice transcription is not available in Browser mode.");
    }
    return adapter.transcribeAudio(workspaceId, audioBlob, filename);
  },
};
