/**
 * Minimal monochrome (`currentColor`) ecosystem marks for Intro, Settings, and GitHub links.
 * Intentionally excluded from Ask/Data/SQL toolbars so semantic audit colors stay clear.
 */

export function DuckDbIcon({
  className = "size-3.5 shrink-0",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle
        cx="12"
        cy="12"
        r="9.25"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <circle cx="10.25" cy="12" r="3.4" fill="currentColor" />
      <path
        d="M15.1 10.6h2.25a1.4 1.4 0 0 1 0 2.8H15.1a1.4 1.4 0 0 1 0-2.8Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function WebAssemblyIcon({
  className = "size-3.5 shrink-0",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3.5 3.5h5.8a2.7 2.7 0 0 0 5.4 0h5.8v17h-17v-17Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="m6.8 11.2 1.25 5.4 1.35-4.1 1.35 4.1 1.25-5.4M14.3 16.6l1.6-5.4 1.6 5.4M14.85 14.9h2.1"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PythonIcon({
  className = "size-3.5 shrink-0",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M12 3c-3.1 0-4.2 1.2-4.2 3.1V8.4h4.4v1.1H6.2C4.2 9.5 3 11 3 13.4c0 2.4 1.1 3.7 3 3.7h1.4v-2.1c0-1.9 1.4-3.3 3.4-3.3h4.5c1.5 0 2.7-1.1 2.7-2.6V6.1C18 4.2 16.1 3 12 3Z"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M12 21c3.1 0 4.2-1.2 4.2-3.1v-2.3h-4.4v-1.1h6c2 0 3.2-1.5 3.2-3.9 0-2.4-1.1-3.7-3-3.7h-1.4V9c0 1.9-1.4 3.3-3.4 3.3H8.7c-1.5 0-2.7 1.1-2.7 2.6v3c0 1.9 1.9 3.1 6 3.1Z"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <circle cx="9.9" cy="6.1" r="0.85" fill="currentColor" />
      <circle cx="14.1" cy="17.9" r="0.85" fill="currentColor" />
    </svg>
  );
}

export function GeminiMarkIcon({
  className = "size-3.5 shrink-0",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2.2c.65 5.15 4.65 9.15 9.8 9.8-5.15.65-9.15 4.65-9.8 9.8-.65-5.15-4.65-9.15-9.8-9.8 5.15-.65 9.15-4.65 9.8-9.8Z" />
    </svg>
  );
}

export function GitHubMarkIcon({
  className = "size-3.5 shrink-0",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 2C6.48 2 2 6.59 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.09.68-.22.68-.49 0-.24-.01-.88-.01-1.73-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.3 9.3 0 0 1 12 6.96c.85 0 1.71.12 2.51.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .27.18.59.69.49A10.22 10.22 0 0 0 22 12.25C22 6.59 17.52 2 12 2Z" />
    </svg>
  );
}
