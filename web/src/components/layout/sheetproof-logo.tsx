/** Geometric 2×2 Ledger-Grid + bold Emerald Proof checkmark emblem. */
export function SheetProofLogo({
  className = "size-4 shrink-0",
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
      {/* Top-left header cell tint */}
      <rect
        x="3.75"
        y="3.75"
        width="6.5"
        height="5.5"
        rx="1.25"
        className="fill-ink/15"
      />
      {/* Ledger frame broken cleanly at bottom-right for the proof seal */}
      <path
        d="M11 20.25H6.5a3 3 0 0 1-3-3V6.5a3 3 0 0 1 3-3h10.75a3 3 0 0 1 3 3v4.75"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-ink"
      />
      {/* 2×2 internal ledger dividers */}
      <path
        d="M3.75 9.5h16.25M10.5 3.75V20"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        className="text-ink/85"
      />
      {/* Bold emerald proof checkmark intersecting bottom-right cell */}
      <path
        d="m13.1 16.55 2.45 2.5 5.15-5.35"
        stroke="currentColor"
        strokeWidth="2.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-verified"
      />
    </svg>
  );
}
