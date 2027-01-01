"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export interface ThemeSnapshot {
  preference: ThemePreference;
  resolved: ResolvedTheme;
}

export const THEME_STORAGE_KEY = "sheetproof:theme";

/** Tiny synchronous pre-paint script to avoid FOUC on reload. */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");var m=document.querySelector('meta[name="color-scheme"]');var p=(s==="light"||s==="dark")?s:"system";var d=p==="dark"||(p==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.style.colorScheme=d?"dark":"light";if(m)m.setAttribute("content",p==="system"?"light dark":p);}catch(e){}})();`;

const SERVER_SNAPSHOT: ThemeSnapshot = {
  preference: "system",
  resolved: "light",
};

let cachedSnapshot: ThemeSnapshot | null = null;
const listeners = new Set<() => void>();
let detachExternalListeners: (() => void) | null = null;

function readStoredPreference(): ThemePreference {
  try {
    if (typeof globalThis.localStorage === "undefined") return "system";
    const raw = globalThis.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark") return raw;
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return "system";
}

function readSystemDark(): boolean {
  try {
    if (
      typeof globalThis.window === "undefined" ||
      typeof globalThis.window.matchMedia !== "function"
    ) {
      return false;
    }
    return globalThis.window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === "dark") return "dark";
  if (pref === "light") return "light";
  return readSystemDark() ? "dark" : "light";
}

function computeSnapshot(
  pref: ThemePreference = readStoredPreference(),
): ThemeSnapshot {
  const resolved = resolveTheme(pref);
  if (
    cachedSnapshot &&
    cachedSnapshot.preference === pref &&
    cachedSnapshot.resolved === resolved
  ) {
    return cachedSnapshot;
  }
  cachedSnapshot = { preference: pref, resolved };
  return cachedSnapshot;
}

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function applyThemePreference(pref: ThemePreference): void {
  if (typeof globalThis.document === "undefined") return;
  const isDark = resolveTheme(pref) === "dark";
  globalThis.document.documentElement.classList.toggle("dark", isDark);
  globalThis.document.documentElement.style.colorScheme = isDark
    ? "dark"
    : "light";
  const meta = globalThis.document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute("content", pref === "system" ? "light dark" : pref);
  }
}

export function getThemeSnapshot(): ThemeSnapshot {
  return computeSnapshot();
}

export function getServerThemeSnapshot(): ThemeSnapshot {
  return SERVER_SNAPSHOT;
}

function ensureExternalListeners(): void {
  if (detachExternalListeners || typeof globalThis.window === "undefined") {
    return;
  }
  const win = globalThis.window;
  const mq =
    typeof win.matchMedia === "function"
      ? win.matchMedia("(prefers-color-scheme: dark)")
      : null;

  const handleMediaChange = () => {
    const pref = readStoredPreference();
    if (pref !== "system") return;
    const prev = cachedSnapshot;
    const next = computeSnapshot("system");
    applyThemePreference("system");
    if (prev !== next) emitChange();
  };

  const handleStorage = (e: StorageEvent) => {
    if (e.key !== THEME_STORAGE_KEY && e.key !== null) return;
    const prev = cachedSnapshot;
    const next = computeSnapshot(readStoredPreference());
    applyThemePreference(next.preference);
    if (prev !== next) emitChange();
  };

  mq?.addEventListener("change", handleMediaChange);
  win.addEventListener("storage", handleStorage);

  detachExternalListeners = () => {
    mq?.removeEventListener("change", handleMediaChange);
    win.removeEventListener("storage", handleStorage);
    detachExternalListeners = null;
  };
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  ensureExternalListeners();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && detachExternalListeners) {
      detachExternalListeners();
    }
  };
}

export function setThemePreference(next: ThemePreference): void {
  try {
    if (typeof globalThis.localStorage !== "undefined") {
      if (next === "system") {
        globalThis.localStorage.removeItem(THEME_STORAGE_KEY);
      } else {
        globalThis.localStorage.setItem(THEME_STORAGE_KEY, next);
      }
    }
  } catch {
    // Theme still applies to current session even if storage is blocked.
  }
  const prev = cachedSnapshot;
  const updated = computeSnapshot(next);
  applyThemePreference(next);
  if (prev !== updated) {
    emitChange();
  }
}

/** Reset cached module state (used strictly by unit tests). */
export function _resetThemeStoreForTest(): void {
  cachedSnapshot = null;
  listeners.clear();
  if (detachExternalListeners) {
    detachExternalListeners();
  }
}

export function useThemePreference(): {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  setPreference: (next: ThemePreference) => void;
} {
  const snapshot = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );

  useEffect(() => {
    applyThemePreference(snapshot.preference);
  }, [snapshot.preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    setThemePreference(next);
  }, []);

  return {
    preference: snapshot.preference,
    resolvedTheme: snapshot.resolved,
    setPreference,
  };
}
