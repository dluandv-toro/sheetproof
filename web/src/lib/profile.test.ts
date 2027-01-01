import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_PROFILE,
  getProfileInitials,
  readLocalProfile,
} from "./profile.ts";

describe("profile helpers", () => {
  it("computes initials for ASCII, Vietnamese, single-word, and empty names", () => {
    assert.equal(getProfileInitials("Luan Dang"), "LD");
    assert.equal(getProfileInitials("Võ Di Luân"), "VL");
    assert.equal(getProfileInitials("Đặng Minh"), "ĐM");
    assert.equal(getProfileInitials("Analyst"), "AN");
    assert.equal(getProfileInitials("   "), "SP");
  });

  it("falls back safely to default profile outside the browser", () => {
    const profile = readLocalProfile();
    assert.deepEqual(profile, DEFAULT_PROFILE);
  });
});
