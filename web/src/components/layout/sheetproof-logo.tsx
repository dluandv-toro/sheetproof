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
      <path
        d="M5.5 4.25h11a2 2 0 0 1 2 2v5.1"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-brand-accent"
      />
      <path
        d="M11.25 19.75H5.5a2 2 0 0 1-2-2V6.25a2 2 0 0 1 2-2"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-brand-accent"
      />
      <path
        d="M7 9.25h8M7 13h5.25"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        className="text-brand-accent"
      />
      <path
        d="m13.25 16.5 2.25 2.25 4.75-5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-verified"
      />
    </svg>
  );
}
