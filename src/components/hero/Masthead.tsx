"use client";

import { useEffect, useRef } from "react";

import styles from "./HeroCover.module.css";

/**
 * The FAI STUDIO editorial masthead (single H1).
 *
 * CSS sizes it from the measured advance width of "FAI STUDIO" in Ivar Fine
 * Light (see --mast-ratio), so the first paint is already correct. After fonts
 * settle, the rendered width is compared with the target span; if a different
 * or fallback font is in use, a fit factor (--mast-fit) corrects the size.
 * Words are wrapped (never letters) so kerning inside each word is preserved.
 */
export function Masthead() {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const h1 = ref.current;
    const cover = h1?.closest<HTMLElement>("[data-cover]");
    if (!h1 || !cover) return;

    let raf = 0;
    const range = document.createRange();

    const fit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const target = h1.clientWidth;
        range.selectNodeContents(h1);
        const rendered = range.getBoundingClientRect().width;
        if (!target || !rendered) return;
        const current = parseFloat(getComputedStyle(cover).getPropertyValue("--mast-fit")) || 1;
        const next = current * (target / rendered);
        // Ignore sub-pixel noise; only correct genuine metric differences.
        if (Math.abs(next - current) / current > 0.004) {
          cover.style.setProperty("--mast-fit", next.toFixed(4));
        }
      });
    };

    const ro = new ResizeObserver(fit);
    ro.observe(h1);
    document.fonts?.ready.then(fit);
    document.fonts?.addEventListener("loadingdone", fit);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.fonts?.removeEventListener("loadingdone", fit);
    };
  }, []);

  return (
    <h1 ref={ref} id="masthead" className={styles.mast}>
      <span className={styles.word} data-intro-el="mast-word">
        FAI
      </span>{" "}
      <span className={styles.word} data-intro-el="mast-word">
        STUDIO
      </span>
    </h1>
  );
}
