import { useCallback, useEffect, useState } from "react";

export const PROFILE_STORAGE_KEY = "sheetproof:profile";
const PROFILE_EVENT_NAME = "sheetproof:profile-change";

const UI_PREF_KEYS = [
  "sheetproof:sidebar-collapsed",
  "sheetproof:ask-split-pct",
  "sheetproof:schema-layout",
  "sheetproof:theme",
  "sheetproof:default-ask-mode",
] as const;

export interface LocalProfile {
  displayName: string;
  role: string;
}

export const DEFAULT_PROFILE: LocalProfile = {
  displayName: "Luan Dang",
  role: "",
};

function sanitizeProfile(raw: unknown): LocalProfile {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_PROFILE;
  }
  const obj = raw as { displayName?: unknown; role?: unknown };
  const displayName =
    typeof obj.displayName === "string" && obj.displayName.trim()
      ? obj.displayName.trim().slice(0, 64)
      : DEFAULT_PROFILE.displayName;
  const role = typeof obj.role === "string" ? obj.role.trim().slice(0, 80) : "";
  return { displayName, role };
}

/** Read local display profile safely from localStorage. */
export function readLocalProfile(): LocalProfile {
  if (typeof window === "undefined") {
    return DEFAULT_PROFILE;
  }
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    return sanitizeProfile(JSON.parse(raw));
  } catch {
    return DEFAULT_PROFILE;
  }
}

/** Persist local display profile and broadcast updates across the app. */
export function saveLocalProfile(next: Partial<LocalProfile>): LocalProfile {
  const current = readLocalProfile();
  const merged = sanitizeProfile({
    displayName:
      next.displayName !== undefined ? next.displayName : current.displayName,
    role: next.role !== undefined ? next.role : current.role,
  });
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage quota or private-mode errors.
    }
    window.dispatchEvent(
      new CustomEvent<LocalProfile>(PROFILE_EVENT_NAME, { detail: merged }),
    );
  }
  return merged;
}

/** Reset UI layout/theme/mode preferences without deleting workspaces or BYOK keys. */
export function resetUiPreferences(): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of UI_PREF_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors.
  }
}

/** Compute 2-character avatar initials supporting Vietnamese diacritics. */
export function getProfileInitials(displayName: string): string {
  const cleaned = displayName.trim().replace(/\s+/g, " ");
  if (!cleaned) return "SP";
  const parts = cleaned.split(" ").filter(Boolean);
  if (parts.length >= 2) {
    const first = Array.from(parts[0])[0] ?? "";
    const last = Array.from(parts[parts.length - 1])[0] ?? "";
    return `${first}${last}`.toLocaleUpperCase();
  }
  const chars = Array.from(parts[0]);
  return chars.slice(0, 2).join("").toLocaleUpperCase();
}

/** Synced React hook for local display profile edits across sidebar & dialogs. */
export function useLocalProfile() {
  const [profile, setProfile] = useState<LocalProfile>(DEFAULT_PROFILE);

  useEffect(() => {
    setProfile(readLocalProfile());

    const handleCustom = (event: Event) => {
      const detail = (event as CustomEvent<LocalProfile>).detail;
      if (detail) {
        setProfile(sanitizeProfile(detail));
      } else {
        setProfile(readLocalProfile());
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === PROFILE_STORAGE_KEY) {
        setProfile(readLocalProfile());
      }
    };

    window.addEventListener(PROFILE_EVENT_NAME, handleCustom);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(PROFILE_EVENT_NAME, handleCustom);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const updateProfile = useCallback((next: Partial<LocalProfile>) => {
    const saved = saveLocalProfile(next);
    setProfile(saved);
    return saved;
  }, []);

  return { profile, updateProfile };
}
