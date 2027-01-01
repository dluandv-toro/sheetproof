import { useQuery } from "@tanstack/react-query";
import { useExecutionAdapter } from "@/adapters/context";
import type { ExecutionMode } from "@/adapters/types";

export const queryKeys = {
  health: (mode?: ExecutionMode) =>
    mode ? (["health", mode] as const) : (["health"] as const),
  workspaces: (mode?: ExecutionMode) =>
    mode ? (["workspaces", mode] as const) : (["workspaces"] as const),
  workspace: (workspaceId: string, mode?: ExecutionMode) =>
    mode
      ? (["workspace", mode, workspaceId] as const)
      : (["workspace", workspaceId] as const),
  conversations: (workspaceId: string, mode?: ExecutionMode) =>
    mode
      ? (["conversations", mode, workspaceId] as const)
      : (["conversations", workspaceId] as const),
  messages: (conversationId: string, mode?: ExecutionMode) =>
    mode
      ? (["messages", mode, conversationId] as const)
      : (["messages", conversationId] as const),
};

export function useHealthQuery() {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.health(adapter.mode),
    queryFn: () => adapter.getHealth(),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

export function useWorkspacesQuery() {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.workspaces(adapter.mode),
    queryFn: () => adapter.listWorkspaces(),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

export function useWorkspaceDetailQuery(workspaceId: string | null) {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.workspace(workspaceId ?? "", adapter.mode),
    queryFn: () => adapter.getWorkspace(workspaceId ?? ""),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useConversationsQuery(
  workspaceId: string | null,
  options?: { enabled?: boolean },
) {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.conversations(workspaceId ?? "", adapter.mode),
    queryFn: () => adapter.listConversations(workspaceId ?? ""),
    enabled: Boolean(workspaceId) && (options?.enabled ?? true),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

export function useConversationMessagesQuery(
  conversationId: string | null,
  options?: { enabled?: boolean },
) {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.messages(conversationId ?? "", adapter.mode),
    queryFn: () => adapter.listMessages(conversationId ?? ""),
    enabled: Boolean(conversationId) && (options?.enabled ?? true),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}
