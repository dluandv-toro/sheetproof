"use client";

import { useCallback, useEffect, useState } from "react";

export type ByokPreset = "gemini" | "openrouter" | "custom";

export interface ByokConfig {
  preset: ByokPreset;
  baseUrl: string;
  model: string;
  apiKey: string;
}

interface StoredByokMeta {
  preset: ByokPreset;
  baseUrl: string;
  model: string;
}

export const BYOK_STORAGE_KEY = "sheetproof:byok-config";
export const BYOK_SESSION_KEY = "sheetproof:byok-api-key";
const BYOK_EVENT = "sheetproof:byok-changed";

export const BYOK_PRESETS: Record<
  ByokPreset,
  { label: string; baseUrl: string; model: string }
> = {
  gemini: {
    label: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "models/gemini-3.5-flash-lite",
  },
  openrouter: {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "google/gemini-2.5-flash",
  },
  custom: {
    label: "Custom",
    baseUrl: "",
    model: "",
  },
};

export function defaultByokConfig(): ByokConfig {
  return {
    preset: "gemini",
    baseUrl: BYOK_PRESETS.gemini.baseUrl,
    model: BYOK_PRESETS.gemini.model,
    apiKey: "",
  };
}

function getSafeStorage(kind: "local" | "session"): Storage | null {
  try {
    if (typeof globalThis === "undefined") return null;
    const store =
      kind === "local" ? globalThis.localStorage : globalThis.sessionStorage;
    return store ?? null;
  } catch {
    return null;
  }
}

function writeMetaOnly(local: Storage | null, meta: StoredByokMeta): void {
  if (!local) return;
  try {
    local.setItem(BYOK_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota/access errors.
  }
}

function readSessionApiKey(session: Storage | null): string {
  if (!session) return "";
  try {
    return (session.getItem(BYOK_SESSION_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

function writeSessionApiKey(session: Storage | null, apiKey: string): void {
  if (!session) return;
  const cleaned = apiKey.trim();
  try {
    if (cleaned) {
      session.setItem(BYOK_SESSION_KEY, cleaned);
    } else {
      session.removeItem(BYOK_SESSION_KEY);
    }
  } catch {
    // Ignore storage quota/access errors.
  }
}

export function readByokConfig(): ByokConfig {
  const local = getSafeStorage("local");
  const session = getSafeStorage("session");
  let sessionKey = readSessionApiKey(session);

  try {
    const raw = local?.getItem(BYOK_STORAGE_KEY);
    if (!raw) {
      return { ...defaultByokConfig(), apiKey: sessionKey };
    }
    const parsed = JSON.parse(raw) as Partial<ByokConfig>;
    const preset: ByokPreset =
      parsed.preset === "openrouter" || parsed.preset === "custom"
        ? parsed.preset
        : "gemini";
    const meta: StoredByokMeta = {
      preset,
      baseUrl:
        typeof parsed.baseUrl === "string"
          ? parsed.baseUrl.trim()
          : BYOK_PRESETS[preset].baseUrl,
      model:
        typeof parsed.model === "string"
          ? parsed.model.trim()
          : BYOK_PRESETS[preset].model,
    };

    // Deliberate migration: move any legacy apiKey out of persistent localStorage
    // into tab-scoped sessionStorage, then purge apiKey from localStorage immediately.
    if (Object.hasOwn(parsed, "apiKey")) {
      const legacyKey =
        typeof parsed.apiKey === "string" ? parsed.apiKey.trim() : "";
      if (legacyKey && !sessionKey && session) {
        writeSessionApiKey(session, legacyKey);
        sessionKey = legacyKey;
      }
      writeMetaOnly(local, meta);
    }

    return { ...meta, apiKey: sessionKey };
  } catch {
    return { ...defaultByokConfig(), apiKey: sessionKey };
  }
}

export function saveByokConfig(next: ByokConfig): void {
  const local = getSafeStorage("local");
  const session = getSafeStorage("session");
  const meta: StoredByokMeta = {
    preset: next.preset,
    baseUrl: next.baseUrl.trim().replace(/\/+$/, ""),
    model: next.model.trim(),
  };
  writeMetaOnly(local, meta);
  writeSessionApiKey(session, next.apiKey);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(BYOK_EVENT));
  }
}

export function clearByokApiKey(): void {
  const current = readByokConfig();
  saveByokConfig({ ...current, apiKey: "" });
}

export function isByokConfigured(cfg: ByokConfig = readByokConfig()): boolean {
  return Boolean(cfg.baseUrl.trim() && cfg.model.trim() && cfg.apiKey.trim());
}

export function useByokConfig(): {
  config: ByokConfig;
  configured: boolean;
  save: (next: ByokConfig) => void;
  clearKey: () => void;
} {
  const [config, setConfig] = useState<ByokConfig>(() => defaultByokConfig());

  useEffect(() => {
    setConfig(readByokConfig());
    const sync = () => setConfig(readByokConfig());
    const onStorage = (e: StorageEvent) => {
      if (
        e.key === BYOK_STORAGE_KEY ||
        e.key === BYOK_SESSION_KEY ||
        e.key === null
      ) {
        sync();
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(BYOK_EVENT, sync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(BYOK_EVENT, sync);
    };
  }, []);

  const save = useCallback((next: ByokConfig) => {
    saveByokConfig(next);
    setConfig(readByokConfig());
  }, []);

  const clearKey = useCallback(() => {
    clearByokApiKey();
    setConfig(readByokConfig());
  }, []);

  return {
    config,
    configured: isByokConfigured(config),
    save,
    clearKey,
  };
}
