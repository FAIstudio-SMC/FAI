"use client";

import { useRef, type ReactNode } from "react";

import { FULL_MOTION, gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";

/** The footer content rises at this fraction of the scroll speed (measured on the Zeggo reference: ≈0.5). */
const RISE = 0.5;

/*
 * Curtain reveal. The consultation section above is stacked over the footer and
 * scrolls away normally; the footer's content climbs from behind it at half the
 * scroll speed, so the page appears to lift off a footer that is rising into
 * place. Scroll-linked (scrubbed with no smoothing), so scrolling back reverses
 * it exactly. The footer element itself never moves: its walnut plate, its
 * `#contact` anchor position and its layout stay in normal flow, so the whole
 * footer remains reachable and scrollable at any height. Reduced motion or no
 * JavaScript: the footer simply follows the page.
 */
export function FooterCurtain({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const content = ref.current;
    const footer = content?.parentElement;
    if (!content || !footer) return;

    const mm = gsap.matchMedia();
    mm.add(FULL_MOTION, () => {
      // The reveal lasts while the footer's top travels from the viewport bottom
      // to where it finally rests: the page end (short footer) or the viewport top.
      const tall = () => footer.offsetHeight > window.innerHeight;
      const tween = gsap.fromTo(
        content,
        { y: () => -(1 - RISE) * Math.min(footer.offsetHeight, window.innerHeight) },
        {
          y: 0,
          ease: "none",
          scrollTrigger: {
            trigger: footer,
            start: "top bottom",
            end: () => (tall() ? "top top" : "bottom bottom"),
            scrub: true,
            invalidateOnRefresh: true,
          },
        },
      );
      const trigger = tween.scrollTrigger;

      // Keyboard: focus never lands on a link still hidden behind the section above.
      // Complete the reveal (and go further if the focused element needs it).
      const onFocusIn = (event: FocusEvent) => {
        if (!trigger || trigger.progress >= 1) return;
        const el = event.target as HTMLElement;
        const offset = Number(gsap.getProperty(content, "y")) || 0;
        const bottom = el.getBoundingClientRect().bottom - offset + window.scrollY;
        const target = Math.max(trigger.end, bottom + 24 - window.innerHeight);
        window.scrollTo({ top: Math.min(target, ScrollTrigger.maxScroll(window)), behavior: "instant" });
      };
      footer.addEventListener("focusin", onFocusIn);
      return () => footer.removeEventListener("focusin", onFocusIn);
    });
    return () => mm.revert();
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
