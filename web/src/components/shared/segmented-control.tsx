"use client";

import { motion } from "motion/react";
import { type ReactNode, useId } from "react";
import { EDITORIAL_SPRING } from "@/lib/motion";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  ariaLabel?: string;
  title?: string;
  icon?: ReactNode;
  count?: string | number;
  disabled?: boolean;
  hideLabel?: boolean;
}

/**
 * Shared spring-animated segmented control enforcing SheetProof's 2-tier grammar:
 * - `variant="pill"` (`rounded-full`): global navigation & session/user modes
 * - `variant="compact"` (`rounded-lg`/`rounded-md`): dense inline toolbar view toggles
 */
export function SegmentedControl<T extends string>({
  legend,
  value,
  onChange,
  options,
  variant = "compact",
  size = "sm",
  layoutId,
  disabled = false,
  className = "",
}: {
  legend: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<SegmentedOption<T>>;
  variant?: "pill" | "compact";
  size?: "sm" | "xs";
  layoutId?: string;
  disabled?: boolean;
  className?: string;
}) {
  const uid = useId();
  const resolvedLayoutId = layoutId ?? `seg-${uid}`;
  const isPill = variant === "pill";
  const isXs = size === "xs";

  const trackClass = isPill
    ? "inline-flex items-center gap-0.5 rounded-full border border-subtle-border bg-recessed/80 p-0.5"
    : "inline-flex items-center gap-0.5 rounded-lg border border-subtle-border bg-recessed/75 p-0.5";

  const thumbRadius = isPill ? "rounded-full" : "rounded-md";
  const buttonPadding = isXs
    ? "px-2 py-0.5 text-[11px]"
    : "px-2.5 py-1 text-xs";

  return (
    <fieldset disabled={disabled} className={`${trackClass} ${className}`}>
      <legend className="sr-only">{legend}</legend>
      {options.map((opt) => {
        const active = opt.value === value;
        const iconOnly = Boolean(opt.hideLabel);
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            aria-label={opt.ariaLabel}
            title={opt.title}
            disabled={disabled || opt.disabled}
            onClick={() => onChange(opt.value)}
            className={`relative inline-flex cursor-pointer items-center justify-center whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${thumbRadius} ${
              iconOnly ? "size-7 p-0" : buttonPadding
            } ${
              active ? "font-medium text-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            {active && (
              <motion.span
                layoutId={resolvedLayoutId}
                transition={EDITORIAL_SPRING}
                aria-hidden="true"
                className={`absolute inset-0 bg-surface shadow-(--shadow-pill) dark:ring-1 dark:ring-white/6 ${thumbRadius}`}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.icon}
              {!iconOnly && <span>{opt.label}</span>}
              {!iconOnly && opt.count !== undefined && (
                <span className="font-mono text-[11px] font-normal text-ink-muted tabular-nums">
                  {opt.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}
