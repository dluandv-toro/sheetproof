/** Shared editorial motion primitives for SheetProof v3.0 (GPU-first transform/opacity/pathLength). */

import type { Variants } from "motion/react";

export const EDITORIAL_EASE = [0.22, 1, 0.36, 1] as const;

export const EDITORIAL_SPRING = {
  type: "spring" as const,
  stiffness: 360,
  damping: 32,
  mass: 0.9,
};

export const EDITORIAL_FAST = {
  duration: 0.22,
  ease: EDITORIAL_EASE,
};

export const EDITORIAL_ENTER = {
  duration: 0.36,
  ease: EDITORIAL_EASE,
};

export const staggerContainer: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.055,
      delayChildren: 0.02,
    },
  },
};

export const fadeUpItem: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.36,
      ease: EDITORIAL_EASE,
    },
  },
};
