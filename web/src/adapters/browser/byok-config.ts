"use client";

import { useCallback, useEffect, useState } from "react";

export type ByokPreset = "gemini" | "openrouter" | "custom";

export interface ByokConfig {
  preset: ByokPreset;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export const BYOK_STORAGE_KEY = "sheetproof:byok-config";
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

export function readByokConfig(): ByokConfig {
  try {
    const raw = localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return defaultByokConfig();
    const parsed = JSON.parse(raw) as Partial<ByokConfig>;
    const preset: ByokPreset =
      parsed.preset === "openrouter" || parsed.preset === "custom"
        ? parsed.preset
        : "gemini";
    return {
      preset,
      baseUrl:
        typeof parsed.baseUrl === "string"
          ? parsed.baseUrl.trim()
          : BYOK_PRESETS[preset].baseUrl,
      model:
        typeof parsed.model === "string"
          ? parsed.model.trim()
          : BYOK_PRESETS[preset].model,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey.trim() : "",
    };
  } catch {
    return defaultByokConfig();
  }
}

export function saveByokConfig(next: ByokConfig): void {
  const cleaned: ByokConfig = {
    preset: next.preset,
    baseUrl: next.baseUrl.trim().replace(/\/+$/, ""),
    model: next.model.trim(),
    apiKey: next.apiKey.trim(),
  };
  try {
    localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(cleaned));
  } catch {
    // Ignore storage quota/access errors.
  }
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
      if (e.key === BYOK_STORAGE_KEY || e.key === null) sync();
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
