"use client";

import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { type RefObject, useEffect } from "react";
import { EDITORIAL_EASE } from "@/lib/motion";

const TOP_RIGHT_CONTOURS = [
  "M 52 0 C 52 84, 142 104, 186 176 C 228 244, 304 236, 360 318",
  "M 84 0 C 90 70, 174 88, 214 156 C 254 222, 326 212, 380 286",
  "M 118 0 C 128 56, 206 72, 242 136 C 278 198, 344 188, 396 254",
  "M 152 0 C 166 44, 236 58, 270 116 C 304 174, 362 164, 412 222",
  "M 188 0 C 204 34, 266 46, 298 96 C 330 148, 380 140, 424 190",
  "M 224 0 C 242 26, 294 36, 326 78 C 356 122, 396 116, 434 156",
  "M 262 0 C 280 20, 322 28, 354 60 C 380 94, 412 92, 440 124",
];

const BOTTOM_LEFT_CONTOURS = [
  "M 0 112 C 74 128, 108 206, 174 236 C 238 266, 254 336, 324 380",
  "M 0 146 C 64 162, 96 232, 156 258 C 216 286, 228 348, 288 380",
  "M 0 180 C 54 194, 84 256, 138 280 C 192 304, 202 356, 252 380",
  "M 0 214 C 46 226, 72 280, 120 300 C 168 320, 176 364, 218 380",
  "M 0 248 C 38 258, 60 302, 102 320 C 142 338, 150 370, 184 380",
  "M 0 282 C 30 290, 48 324, 84 338 C 118 352, 126 374, 150 380",
  "M 0 314 C 24 322, 38 344, 66 356 C 92 366, 100 376, 118 380",
];

/**
 * Home-only ambient backdrop:
 * - Two thin topographic contour clusters (top-right, bottom-left) with entrance draw + slow drift
 * - Zero-rerender desktop mouse parallax via useMotionValue + useSpring (±8px)
 * - Soft Terracotta/Moss radial glow behind the composer
 * - Automatically paused under prefers-reduced-motion
 */
export function HomeAmbientBackdrop({
  containerRef,
}: {
  containerRef: RefObject<HTMLElement | null>;
}) {
  const reduced = useReducedMotion();

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const smoothX = useSpring(rawX, { stiffness: 55, damping: 24, mass: 1 });
  const smoothY = useSpring(rawY, { stiffness: 55, damping: 24, mass: 1 });

  const trParallaxX = useTransform(smoothX, [-1, 1], [-8, 8]);
  const trParallaxY = useTransform(smoothY, [-1, 1], [-8, 8]);
  const blParallaxX = useTransform(smoothX, [-1, 1], [6, -6]);
  const blParallaxY = useTransform(smoothY, [-1, 1], [6, -6]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || reduced) {
      rawX.set(0);
      rawY.set(0);
      return;
    }
    if (
      typeof window === "undefined" ||
      !window.matchMedia("(pointer: fine)").matches
    ) {
      return;
    }

    function onPointerMove(e: PointerEvent) {
      const target = containerRef.current;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      rawX.set(Math.max(-1, Math.min(1, nx)));
      rawY.set(Math.max(-1, Math.min(1, ny)));
    }

    function onPointerLeave() {
      rawX.set(0);
      rawY.set(0);
    }

    el.addEventListener("pointermove", onPointerMove, { passive: true });
    el.addEventListener("pointerleave", onPointerLeave, { passive: true });
    return () => {
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerleave", onPointerLeave);
    };
  }, [containerRef, rawX, rawY, reduced]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Ultra-soft Terracotta + Moss radial glow drifting slowly behind the composer */}
      <motion.div
        animate={
          reduced
            ? undefined
            : {
                x: [0, 10, -8, 0],
                y: [0, -8, 6, 0],
                scale: [1, 1.04, 0.97, 1],
              }
        }
        transition={
          reduced
            ? undefined
            : {
                duration: 22,
                repeat: Number.POSITIVE_INFINITY,
                ease: "easeInOut",
              }
        }
        className="absolute top-1/2 left-1/2 h-[420px] w-[700px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-[0.08] blur-3xl dark:opacity-[0.14]"
        style={{
          background:
            "radial-gradient(ellipse at 42% 45%, var(--brand-accent) 0%, transparent 62%), radial-gradient(ellipse at 65% 58%, var(--status-verified) 0%, transparent 60%)",
        }}
      />

      {/* Top-right contour cluster */}
      <motion.div
        style={reduced ? undefined : { x: trParallaxX, y: trParallaxY }}
        className="absolute -top-6 -right-8 w-[300px] sm:w-[400px] lg:w-[440px]"
      >
        <motion.svg
          viewBox="0 0 440 340"
          fill="none"
          className="h-auto w-full text-brand-accent/22 dark:text-brand-accent/18"
          animate={
            reduced
              ? undefined
              : {
                  x: [0, 6, -4, 0],
                  y: [0, -5, 4, 0],
                  rotate: [0, 1.1, -0.9, 0],
                }
          }
          transition={
            reduced
              ? undefined
              : {
                  duration: 20,
                  repeat: Number.POSITIVE_INFINITY,
                  ease: "easeInOut",
                }
          }
        >
          {TOP_RIGHT_CONTOURS.map((d, idx) => (
            <motion.path
              key={d}
              d={d}
              stroke="currentColor"
              strokeWidth="1"
              initial={
                reduced
                  ? { pathLength: 1, opacity: 1 }
                  : { pathLength: 0, opacity: 0 }
              }
              animate={{ pathLength: 1, opacity: 1 }}
              transition={
                reduced
                  ? { duration: 0 }
                  : {
                      pathLength: {
                        duration: 1.25,
                        delay: idx * 0.06,
                        ease: EDITORIAL_EASE,
                      },
                      opacity: { duration: 0.45, delay: idx * 0.06 },
                    }
              }
            />
          ))}
        </motion.svg>
      </motion.div>

      {/* Bottom-left contour cluster */}
      <motion.div
        style={reduced ? undefined : { x: blParallaxX, y: blParallaxY }}
        className="absolute -bottom-8 -left-8 w-[290px] sm:w-[390px] lg:w-[430px]"
      >
        <motion.svg
          viewBox="0 0 360 380"
          fill="none"
          className="h-auto w-full text-brand-accent/20 dark:text-brand-accent/17"
          animate={
            reduced
              ? undefined
              : {
                  x: [0, -5, 6, 0],
                  y: [0, 4, -6, 0],
                  rotate: [0, -1.0, 1.2, 0],
                }
          }
          transition={
            reduced
              ? undefined
              : {
                  duration: 24,
                  repeat: Number.POSITIVE_INFINITY,
                  ease: "easeInOut",
                }
          }
        >
          {BOTTOM_LEFT_CONTOURS.map((d, idx) => (
            <motion.path
              key={d}
              d={d}
              stroke="currentColor"
              strokeWidth="1"
              initial={
                reduced
                  ? { pathLength: 1, opacity: 1 }
                  : { pathLength: 0, opacity: 0 }
              }
              animate={{ pathLength: 1, opacity: 1 }}
              transition={
                reduced
                  ? { duration: 0 }
                  : {
                      pathLength: {
                        duration: 1.3,
                        delay: 0.08 + idx * 0.06,
                        ease: EDITORIAL_EASE,
                      },
                      opacity: { duration: 0.45, delay: 0.08 + idx * 0.06 },
                    }
              }
            />
          ))}
        </motion.svg>
      </motion.div>
    </div>
  );
}
