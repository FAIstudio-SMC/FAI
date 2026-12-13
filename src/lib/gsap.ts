/*
 * Single registration point for GSAP and its plugins (client modules only).
 * GSAP 3.13+ includes SplitText, CustomEase and ScrollTrigger in the public package.
 */
import gsap from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";

/** Cover lift: a slow, weighted start and a long, soft landing (gentler than power4.inOut). */
export const EASE_LIFT = "faiLift";
/** Settling of revealed elements: quick departure, very long glide in. */
export const EASE_SETTLE = "faiSettle";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase, useGSAP);
  CustomEase.create(EASE_LIFT, "M0,0 C0.62,0 0.22,1 1,1");
  CustomEase.create(EASE_SETTLE, "M0,0 C0.18,0.82 0.28,1 1,1");
  // Keep ScrollTrigger from reacting to mobile URL-bar resizes (prevents jumps).
  ScrollTrigger.config({ ignoreMobileResize: true });
}

export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
export const FULL_MOTION = "(prefers-reduced-motion: no-preference)";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION).matches;
}

export { gsap, CustomEase, ScrollTrigger, SplitText, useGSAP };
