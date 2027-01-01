import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AdapterProvider } from "@/adapters/context";
import { MotionProvider } from "@/components/layout/motion-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ApiError } from "@/lib/api";
import {
  createTelemetryBeforeSend,
  shouldEnableTelemetry,
} from "@/lib/telemetry";
import { router } from "./router";
import "./globals.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (failureCount, error) => {
        if (
          error instanceof ApiError &&
          error.status >= 400 &&
          error.status < 500
        ) {
          return false;
        }
        return failureCount < 1;
      },
      retryDelay: 450,
      refetchOnWindowFocus: false,
    },
  },
});

const telemetryEnabled =
  typeof window !== "undefined" &&
  shouldEnableTelemetry(import.meta.env.PROD, window.location.hostname);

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
    {telemetryEnabled && (
      <>
        <Analytics
          beforeSend={createTelemetryBeforeSend(import.meta.env.PROD)}
        />
        <SpeedInsights
          beforeSend={createTelemetryBeforeSend(import.meta.env.PROD)}
        />
      </>
    )}
  </StrictMode>,
);
