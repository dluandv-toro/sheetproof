import { createContext, type ReactNode, useContext } from "react";
import { serverExecutionAdapter } from "./server-adapter";
import type { ExecutionAdapter } from "./types";

const AdapterContext = createContext<ExecutionAdapter>(serverExecutionAdapter);

export function AdapterProvider({
  adapter = serverExecutionAdapter,
  children,
}: {
  adapter?: ExecutionAdapter;
  children: ReactNode;
}) {
  return (
    <AdapterContext.Provider value={adapter}>
      {children}
    </AdapterContext.Provider>
  );
}

export function useExecutionAdapter(): ExecutionAdapter {
  return useContext(AdapterContext);
}
