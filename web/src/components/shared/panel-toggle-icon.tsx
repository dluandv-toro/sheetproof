"use client";

import {
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";

/**
 * Arrowless panel icon at rest that crossfades to a directional open/close
 * arrow when its parent `group/panel` button is hovered or keyboard-focused.
 */
export function PanelToggleIcon({
  side,
  open,
  className = "",
}: {
  side: "left" | "right";
  open: boolean;
  className?: string;
}) {
  const RestIcon = side === "left" ? PanelLeft : PanelRight;
  const HoverIcon =
    side === "left"
      ? open
        ? PanelLeftClose
        : PanelLeftOpen
      : open
        ? PanelRightClose
        : PanelRightOpen;

  return (
    <span
      className={`relative inline-flex size-4 shrink-0 items-center justify-center ${className}`}
      aria-hidden="true"
    >
      <RestIcon
        className="size-4 transition-all duration-150 group-hover/panel:scale-90 group-hover/panel:opacity-0 group-focus-visible/panel:scale-90 group-focus-visible/panel:opacity-0 motion-reduce:transition-none"
        strokeWidth={1.65}
      />
      <HoverIcon
        className="absolute inset-0 size-4 scale-90 opacity-0 transition-all duration-150 group-hover/panel:scale-100 group-hover/panel:opacity-100 group-focus-visible/panel:scale-100 group-focus-visible/panel:opacity-100 motion-reduce:transition-none"
        strokeWidth={1.65}
      />
    </span>
  );
}
