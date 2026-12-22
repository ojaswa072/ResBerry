import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export const EASE_OUT = "power3.out";
export const EASE_SNAP = "expo.out";
export const EASE_SOFT = "power2.out";

export const DUR = {
  micro: 0.22,
  fast: 0.36,
  base: 0.48,
  hero: 0.62,
} as const;

export const STAGGER = {
  tight: 0.04,
  base: 0.065,
  grid: 0.055,
} as const;

export const MOTION_CONDITIONS = {
  reduceMotion: "(prefers-reduced-motion: reduce)",
  motionOk: "(prefers-reduced-motion: no-preference)",
} as const;

export function safeScrollTriggerRefresh(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.requestAnimationFrame(() => {
    ScrollTrigger.refresh();
  });
}

export { gsap, ScrollTrigger, useGSAP };
