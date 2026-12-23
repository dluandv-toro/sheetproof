import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { browserExecutionAdapterLazy } from "./browser-adapter-lazy";
import { serverExecutionAdapter } from "./server-adapter";
import type { ExecutionAdapter, ExecutionMode } from "./types";

export const ENGINE_MODE_STORAGE_KEY = "sheetproof:engine-mode";

function resolveInitialMode(): ExecutionMode {
  try {
    const stored = localStorage.getItem(ENGINE_MODE_STORAGE_KEY);
    if (stored === "server" || stored === "browser") return stored;
  } catch {
    // Ignore storage access errors.
  }
  return import.meta.env.VITE_ENGINE_DEFAULT === "browser"
    ? "browser"
    : "server";
}

interface AdapterContextValue {
  adapter: ExecutionAdapter;
  mode: ExecutionMode;
  setMode: (next: ExecutionMode) => void;
}

const AdapterContext = createContext<AdapterContextValue>({
  adapter: serverExecutionAdapter,
  mode: "server",
  setMode: () => undefined,
});

export function AdapterProvider({
  adapter: forcedAdapter,
  children,
}: {
  adapter?: ExecutionAdapter;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [mode, setModeState] = useState<ExecutionMode>(() =>
    forcedAdapter ? forcedAdapter.mode : resolveInitialMode(),
  );

  const setMode = useCallback(
    (next: ExecutionMode) => {
      setModeState((prev) => {
        if (prev === next) return prev;
        try {
          localStorage.setItem(ENGINE_MODE_STORAGE_KEY, next);
        } catch {
          // Ignore storage access errors.
        }
        // Clear cached queries so Server & Browser workspaces never mix
        queryClient.clear();
        return next;
      });
    },
    [queryClient],
  );

  const value = useMemo<AdapterContextValue>(() => {
    const active =
      forcedAdapter ??
      (mode === "browser"
        ? browserExecutionAdapterLazy
        : serverExecutionAdapter);
    return { adapter: active, mode: active.mode, setMode };
  }, [forcedAdapter, mode, setMode]);

  return (
    <AdapterContext.Provider value={value}>{children}</AdapterContext.Provider>
  );
}

export function useExecutionAdapter(): ExecutionAdapter {
  return useContext(AdapterContext).adapter;
}

export function useExecutionMode(): {
  mode: ExecutionMode;
  setMode: (next: ExecutionMode) => void;
} {
  const { mode, setMode } = useContext(AdapterContext);
  return { mode, setMode };
}
