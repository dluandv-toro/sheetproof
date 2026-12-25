import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  BYOK_SESSION_KEY,
  BYOK_STORAGE_KEY,
  clearByokApiKey,
  readByokConfig,
  saveByokConfig,
} from "./byok-config.ts";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
}

const localMock = new MemoryStorage();
const sessionMock = new MemoryStorage();

Object.defineProperty(globalThis, "localStorage", {
  value: localMock,
  configurable: true,
});
Object.defineProperty(globalThis, "sessionStorage", {
  value: sessionMock,
  configurable: true,
});

describe("byok-config B2 storage (sessionStorage apiKey + migration)", () => {
  beforeEach(() => {
    localMock.clear();
    sessionMock.clear();
  });

  it("stores metadata in localStorage and apiKey strictly in sessionStorage", () => {
    saveByokConfig({
      preset: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1/",
      model: "google/gemini-2.5-flash",
      apiKey: "sk-session-only-secret",
    });

    const rawLocal = localMock.getItem(BYOK_STORAGE_KEY) ?? "";
    assert.equal(rawLocal.includes("sk-session-only-secret"), false);
    assert.equal(rawLocal.includes("apiKey"), false);
    assert.equal(
      sessionMock.getItem(BYOK_SESSION_KEY),
      "sk-session-only-secret",
    );

    const read = readByokConfig();
    assert.equal(read.preset, "openrouter");
    assert.equal(read.baseUrl, "https://openrouter.ai/api/v1");
    assert.equal(read.apiKey, "sk-session-only-secret");
  });

  it("migrates legacy apiKey from localStorage into sessionStorage and purges localStorage", () => {
    localMock.setItem(
      BYOK_STORAGE_KEY,
      JSON.stringify({
        preset: "gemini",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
        model: "models/gemini-3.5-flash-lite",
        apiKey: "AIzaLegacyKey",
      }),
    );

    const migrated = readByokConfig();
    assert.equal(migrated.apiKey, "AIzaLegacyKey");
    assert.equal(sessionMock.getItem(BYOK_SESSION_KEY), "AIzaLegacyKey");

    const cleanedLocal = localMock.getItem(BYOK_STORAGE_KEY) ?? "";
    assert.equal(cleanedLocal.includes("AIzaLegacyKey"), false);
    assert.equal(cleanedLocal.includes("apiKey"), false);
  });

  it("clears sessionStorage apiKey without losing provider preferences", () => {
    saveByokConfig({
      preset: "custom",
      baseUrl: "https://api.example.com/v1",
      model: "my-model",
      apiKey: "temp-key",
    });
    clearByokApiKey();

    assert.equal(sessionMock.getItem(BYOK_SESSION_KEY), null);
    const read = readByokConfig();
    assert.equal(read.apiKey, "");
    assert.equal(read.preset, "custom");
    assert.equal(read.model, "my-model");
  });
});
