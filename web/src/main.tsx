import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AdapterProvider } from "@/adapters/context";
import { MotionProvider } from "@/components/layout/motion-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { router } from "./router";
import "./globals.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Missing #root mount element.");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AdapterProvider>
        <MotionProvider>
          <TooltipProvider>
            <RouterProvider router={router} />
          </TooltipProvider>
        </MotionProvider>
      </AdapterProvider>
    </QueryClientProvider>
  </StrictMode>,
);
