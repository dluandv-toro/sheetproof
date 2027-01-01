import { useEffect, useState } from "react";

const APPLE_PLATFORM_RE = /Mac|iPhone|iPad|iPod/i;

/** Detect Apple platforms safely in both browser and SSR/Node contexts. */
export function isApplePlatform(platformHint?: string): boolean {
  if (typeof platformHint === "string") {
    return APPLE_PLATFORM_RE.test(platformHint);
  }
  if (typeof navigator === "undefined") {
    return false;
  }
  const uaData = (navigator as { userAgentData?: { platform?: string } })
    .userAgentData;
  const candidate =
    uaData?.platform || navigator.platform || navigator.userAgent || "";
  return APPLE_PLATFORM_RE.test(candidate);
}

/** Format a primary modifier shortcut for the active OS (e.g. `⌘K` vs `Ctrl+K`). */
export function formatModShortcut(key: string, apple?: boolean): string {
  const useApple = apple ?? isApplePlatform();
  const normalizedKey = key === "Enter" ? (useApple ? "↵" : "Enter") : key;
  return useApple ? `⌘${normalizedKey}` : `Ctrl+${normalizedKey}`;
}

/** Client-safe React hook returning whether the current platform uses Cmd (`⌘`). */
export function useIsApplePlatform(): boolean {
  const [apple, setApple] = useState(false);

  useEffect(() => {
    setApple(isApplePlatform());
  }, []);

  return apple;
}
