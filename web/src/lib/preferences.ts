"use client";

import { useCallback, useEffect, useState } from "react";
import type { InferenceMode } from "./types.ts";

export const DEFAULT_ASK_MODE_STORAGE_KEY = "sheetproof:default-ask-mode";
const PREFERENCES_EVENT = "sheetproof:preferences-changed";

export function readDefaultAskMode(): InferenceMode {
  try {
    const raw = localStorage.getItem(DEFAULT_ASK_MODE_STORAGE_KEY);
    if (raw === "thorough") return "thorough";
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return "fast";
}

export function useDefaultAskMode(): {
  defaultMode: InferenceMode;
  setDefaultMode: (next: InferenceMode) => void;
} {
  const [defaultMode, setDefaultModeState] = useState<InferenceMode>("fast");

  useEffect(() => {
    setDefaultModeState(readDefaultAskMode());

    const handleStorage = (e: StorageEvent) => {
      if (e.key === DEFAULT_ASK_MODE_STORAGE_KEY || e.key === null) {
        setDefaultModeState(readDefaultAskMode());
      }
    };
    const handleCustom = () => {
      setDefaultModeState(readDefaultAskMode());
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener(PREFERENCES_EVENT, handleCustom);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(PREFERENCES_EVENT, handleCustom);
    };
  }, []);

  const setDefaultMode = useCallback((next: InferenceMode) => {
    setDefaultModeState(next);
    try {
      localStorage.setItem(DEFAULT_ASK_MODE_STORAGE_KEY, next);
    } catch {
      // Preference still applies to current session even if storage is blocked.
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(PREFERENCES_EVENT));
    }
  }, []);

  return { defaultMode, setDefaultMode };
}
