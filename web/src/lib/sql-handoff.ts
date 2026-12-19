const SQL_HANDOFF_PREFIX = "sheetproof:playground-sql:";

export function savePlaygroundSqlHandoff(
  workspaceId: string,
  sql: string,
): void {
  try {
    sessionStorage.setItem(`${SQL_HANDOFF_PREFIX}${workspaceId}`, sql);
  } catch {
    // Ignore storage access errors in restricted browsing contexts.
  }
}

export function consumePlaygroundSqlHandoff(
  workspaceId: string,
): string | null {
  try {
    const key = `${SQL_HANDOFF_PREFIX}${workspaceId}`;
    const value = sessionStorage.getItem(key);
    if (value !== null) {
      sessionStorage.removeItem(key);
    }
    return value?.trim() ? value : null;
  } catch {
    return null;
  }
}
