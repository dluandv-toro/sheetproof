import { useQuery } from "@tanstack/react-query";
import { useExecutionAdapter } from "@/adapters/context";

export const queryKeys = {
  health: () => ["health"] as const,
  workspaces: () => ["workspaces"] as const,
  workspace: (workspaceId: string) => ["workspace", workspaceId] as const,
  conversations: (workspaceId: string) =>
    ["conversations", workspaceId] as const,
  messages: (conversationId: string) => ["messages", conversationId] as const,
};

export function useHealthQuery() {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.health(),
    queryFn: () => adapter.getHealth(),
  });
}

export function useWorkspacesQuery() {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.workspaces(),
    queryFn: () => adapter.listWorkspaces(),
  });
}

export function useWorkspaceDetailQuery(workspaceId: string | null) {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.workspace(workspaceId ?? ""),
    queryFn: () => adapter.getWorkspace(workspaceId ?? ""),
    enabled: Boolean(workspaceId),
  });
}

export function useConversationsQuery(
  workspaceId: string | null,
  options?: { enabled?: boolean },
) {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.conversations(workspaceId ?? ""),
    queryFn: () => adapter.listConversations(workspaceId ?? ""),
    enabled: Boolean(workspaceId) && (options?.enabled ?? true),
    staleTime: 30_000,
  });
}

export function useConversationMessagesQuery(
  conversationId: string | null,
  options?: { enabled?: boolean },
) {
  const adapter = useExecutionAdapter();
  return useQuery({
    queryKey: queryKeys.messages(conversationId ?? ""),
    queryFn: () => adapter.listMessages(conversationId ?? ""),
    enabled: Boolean(conversationId) && (options?.enabled ?? true),
    staleTime: 30_000,
  });
}
