import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatModShortcut, isApplePlatform } from "./shortcuts.ts";

describe("shortcuts helpers", () => {
  it("detects Apple platforms accurately", () => {
    assert.equal(isApplePlatform("MacIntel"), true);
    assert.equal(isApplePlatform("macOS"), true);
    assert.equal(isApplePlatform("iPhone"), true);
    assert.equal(isApplePlatform("iPad"), true);
    assert.equal(isApplePlatform("Win32"), false);
    assert.equal(isApplePlatform("Linux x86_64"), false);
    assert.equal(isApplePlatform("Windows"), false);
  });

  it("formats OS-aware modifier shortcuts", () => {
    assert.equal(formatModShortcut("K", true), "⌘K");
    assert.equal(formatModShortcut("B", true), "⌘B");
    assert.equal(formatModShortcut("Enter", true), "⌘↵");

    assert.equal(formatModShortcut("K", false), "Ctrl+K");
    assert.equal(formatModShortcut("B", false), "Ctrl+B");
    assert.equal(formatModShortcut("Enter", false), "Ctrl+Enter");
  });
});
