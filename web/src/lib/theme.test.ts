import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  _resetThemeStoreForTest,
  getThemeSnapshot,
  setThemePreference,
  subscribeTheme,
  THEME_STORAGE_KEY,
} from "./theme.ts";

const originalLocalStorage = Object.getOwnPropertyDescriptor(
  globalThis,
  "localStorage",
);
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalDocument = Object.getOwnPropertyDescriptor(
  globalThis,
  "document",
);

function installMockEnv(systemDark = false) {
  const store = new Map<string, string>();
  const classes = new Set<string>();
  const mediaListeners = new Set<() => void>();
  const storageListeners = new Set<(e: { key: string | null }) => void>();
  let darkMedia = systemDark;
  let metaContent = "light dark";

  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };

  const mockWindow = {
    matchMedia: () => ({
      get matches() {
        return darkMedia;
      },
      addEventListener: (_type: string, cb: () => void) => {
        mediaListeners.add(cb);
      },
      removeEventListener: (_type: string, cb: () => void) => {
        mediaListeners.delete(cb);
      },
    }),
    addEventListener: (
      type: string,
      cb: (e: { key: string | null }) => void,
    ) => {
      if (type === "storage") storageListeners.add(cb);
    },
    removeEventListener: (
      type: string,
      cb: (e: { key: string | null }) => void,
    ) => {
      if (type === "storage") storageListeners.delete(cb);
    },
  };

  const mockDocument = {
    documentElement: {
      style: { colorScheme: "" },
      classList: {
        toggle: (cls: string, force?: boolean) => {
          const next = force ?? !classes.has(cls);
          if (next) classes.add(cls);
          else classes.delete(cls);
          return next;
        },
        contains: (cls: string) => classes.has(cls),
      },
    },
    querySelector: (selector: string) => {
      if (selector === 'meta[name="color-scheme"]') {
        return {
          setAttribute: (_k: string, v: string) => {
            metaContent = v;
          },
          getAttribute: () => metaContent,
        };
      }
      return null;
    },
  };

  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: mockLocalStorage,
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: mockWindow,
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: mockDocument,
  });

  return {
    store,
    classes,
    getMeta: () => metaContent,
    setSystemDark: (next: boolean) => {
      darkMedia = next;
      for (const cb of mediaListeners) cb();
    },
    dispatchStorage: (key: string | null) => {
      for (const cb of storageListeners) cb({ key });
    },
  };
}

afterEach(() => {
  _resetThemeStoreForTest();
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
  } else {
    delete (globalThis as Record<string, unknown>).localStorage;
  }
  if (originalWindow) {
    Object.defineProperty(globalThis, "window", originalWindow);
  } else {
    delete (globalThis as Record<string, unknown>).window;
  }
  if (originalDocument) {
    Object.defineProperty(globalThis, "document", originalDocument);
  } else {
    delete (globalThis as Record<string, unknown>).document;
  }
});

describe("theme external store synchronization", () => {
  it("notifies multiple same-tab subscribers immediately on light/dark/system changes", () => {
    const env = installMockEnv(false);
    const seenA: string[] = [];
    const seenB: string[] = [];

    const unsubA = subscribeTheme(() => {
      const snap = getThemeSnapshot();
      seenA.push(`${snap.preference}:${snap.resolved}`);
    });
    const unsubB = subscribeTheme(() => {
      const snap = getThemeSnapshot();
      seenB.push(`${snap.preference}:${snap.resolved}`);
    });

    setThemePreference("dark");
    assert.equal(env.store.get(THEME_STORAGE_KEY), "dark");
    assert.equal(env.classes.has("dark"), true);
    assert.equal(env.getMeta(), "dark");

    setThemePreference("light");
    assert.equal(env.store.get(THEME_STORAGE_KEY), "light");
    assert.equal(env.classes.has("dark"), false);
    assert.equal(env.getMeta(), "light");

    setThemePreference("system");
    assert.equal(env.store.has(THEME_STORAGE_KEY), false);
    assert.equal(env.getMeta(), "light dark");

    assert.deepEqual(seenA, ["dark:dark", "light:light", "system:light"]);
    assert.deepEqual(seenB, ["dark:dark", "light:light", "system:light"]);

    unsubA();
    unsubB();
  });

  it("tracks system prefers-color-scheme changes and cross-tab storage events", () => {
    const env = installMockEnv(false);
    const seen: string[] = [];
    const unsub = subscribeTheme(() => {
      const snap = getThemeSnapshot();
      seen.push(`${snap.preference}:${snap.resolved}`);
    });

    assert.equal(getThemeSnapshot().preference, "system");
    assert.equal(getThemeSnapshot().resolved, "light");

    env.setSystemDark(true);
    assert.equal(getThemeSnapshot().resolved, "dark");
    assert.equal(env.classes.has("dark"), true);

    env.store.set(THEME_STORAGE_KEY, "light");
    env.dispatchStorage(THEME_STORAGE_KEY);
    assert.equal(getThemeSnapshot().preference, "light");
    assert.equal(getThemeSnapshot().resolved, "light");
    assert.equal(env.classes.has("dark"), false);

    assert.deepEqual(seen, ["system:dark", "light:light"]);
    unsub();
  });

  it("returns stable snapshot references when state is unchanged", () => {
    installMockEnv(false);
    const s1 = getThemeSnapshot();
    const s2 = getThemeSnapshot();
    assert.equal(s1, s2);
    setThemePreference("dark");
    const s3 = getThemeSnapshot();
    assert.notEqual(s3, s2);
    const s4 = getThemeSnapshot();
    assert.equal(s3, s4);
  });
});
