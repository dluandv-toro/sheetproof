const LOCAL_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
  "0.0.0.0",
]);

export function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) return true;
  if (LOCAL_HOSTNAMES.has(normalized)) return true;
  return normalized.endsWith(".local") || normalized.endsWith(".localhost");
}

export function shouldEnableTelemetry(
  isProd: boolean,
  hostname: string,
): boolean {
  if (!isProd) return false;
  return !isLocalHostname(hostname);
}

/**
 * Strips all query parameters (?q=, ?sql=, ?c=, etc.) and hash fragments from
 * a telemetry URL. Returns null (dropping the event) for invalid, non-HTTP(S),
 * or localhost/loopback URLs.
 */
export function sanitizeTelemetryUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (isLocalHostname(parsed.hostname)) {
      return null;
    }
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return null;
  }
}

export function createTelemetryBeforeSend<T extends { url: string }>(
  isProd: boolean,
): (event: T) => T | null {
  return (event: T) => {
    if (!isProd) return null;
    const sanitizedUrl = sanitizeTelemetryUrl(event.url);
    if (!sanitizedUrl) return null;
    return { ...event, url: sanitizedUrl };
  };
}
