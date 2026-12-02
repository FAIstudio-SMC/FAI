/*
 * Single registration point for GSAP and its plugins (client modules only).
 * GSAP 3.13+ includes SplitText and ScrollTrigger in the public package.
 */
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);
  // Keep ScrollTrigger from reacting to mobile URL-bar resizes (prevents jumps).
  ScrollTrigger.config({ ignoreMobileResize: true });
}

export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
export const FULL_MOTION = "(prefers-reduced-motion: no-preference)";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION).matches;
}

export { gsap, ScrollTrigger, SplitText, useGSAP };
