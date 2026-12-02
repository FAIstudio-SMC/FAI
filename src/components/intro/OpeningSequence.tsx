"use client";

import { useRef } from "react";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";

import styles from "./OpeningSequence.module.css";

export const INTRO_SEEN_KEY = "fai:intro-seen";
/** Never hold the cover longer than this after navigation start. */
const HARD_CAP_MS = 3000;
/** The small logo is given at least this long (from navigation start) to register. */
const LOGO_MOMENT_MS = 950;
/** Past this point the CSS failsafe is about to run; settle instead of animating. */
const TOO_LATE_MS = 3800;
/** A slow device has already waited: from here the choreography plays faster. */
const LATE_MS = 2200;

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, Math.max(0, ms)));

/** Resolves when the display font and the hero photograph are ready to show. */
function readiness(photo: HTMLElement | null): Promise<unknown> {
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
  const img = photo?.querySelector("img");
  const image = !img || img.complete ? Promise.resolve() : img.decode().catch(() => undefined);
  return Promise.all([fonts, image]);
}

/*
 * Quiet brand-to-cover reveal.
 * 0s      near-white cover; the supplied logo fades in (CSS, from first paint)
 * ~0.95s  once fonts + hero photo are ready (hard cap 3s), the cover lifts
 *         upward in one architectural wipe (power4.inOut, 1.2s)
 *         while the masthead words rise into place (expo.out, staggered)
 *         and the central photograph settles beneath them
 * ~2.4s   descriptor and header have settled; scroll is released
 * Skipped entirely for reduced motion, repeat visits in a session, deep links
 * and when scripts are unavailable (decided before first paint in <head>).
 */
export function OpeningSequence() {
  const coverRef = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    const html = document.documentElement;
    const cover = coverRef.current;
    if (!cover || html.dataset.intro !== "pending") return;

    const words = gsap.utils.toArray<HTMLElement>('[data-intro-el="mast-word"]');
    const photo = document.querySelector<HTMLElement>('[data-intro-el="hero-photo"]');
    const fades = gsap.utils.toArray<HTMLElement>('[data-intro-el="fade"]');
    const header = document.querySelector<HTMLElement>('[data-intro-el="header"]');
    const targets = [...words, ...fades, photo, header].filter((el): el is HTMLElement => !!el);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      html.dataset.intro = "done";
      try {
        sessionStorage.setItem(INTRO_SEEN_KEY, "1");
      } catch {
        /* storage unavailable: the intro simply plays again next time */
      }
      gsap.set(targets, { clearProps: "transform,opacity,visibility" });
      ScrollTrigger.refresh();
      window.dispatchEvent(new Event("fai:intro-complete"));
    };

    if (performance.now() > TOO_LATE_MS) {
      finish();
      return;
    }

    let tl: gsap.core.Timeline;
    try {
      // Mirror the CSS "pending" start states inline, then hand control to GSAP.
      // GSAP parses the CSS translate into its `y` cache, so zero it explicitly and
      // express the offset only as yPercent (otherwise the offset is doubled and
      // the tween to yPercent: 0 leaves the parsed px offset behind).
      gsap.set(words, { y: 0, yPercent: 34 });
      if (photo) gsap.set(photo, { yPercent: 0, y: window.innerHeight * 0.16 });
      gsap.set([...fades, ...(header ? [header] : [])], { autoAlpha: 0 });
      html.dataset.intro = "running";

      tl = gsap.timeline({ paused: true, onComplete: finish });
      tl.to(cover, { yPercent: -100, duration: 1.2, ease: "power4.inOut" }, 0)
        .to(words, { yPercent: 0, duration: 1.45, ease: "expo.out", stagger: 0.09 }, 0.32)
        .to(fades, { autoAlpha: 1, duration: 1, ease: "power2.out" }, 0.8)
        .to(header, { autoAlpha: 1, duration: 1, ease: "power2.out" }, 0.88);
      if (photo) tl.to(photo, { y: 0, duration: 1.55, ease: "expo.out" }, 0.22);
    } catch (error) {
      // Never leave the visitor behind a cover: settle to the static page.
      console.warn("[FAI] Opening sequence skipped after a setup error.", error);
      finish();
      return;
    }

    let cancelled = false;
    const ready = Promise.race([readiness(photo), delay(HARD_CAP_MS - performance.now())]);
    Promise.all([ready, delay(LOGO_MOMENT_MS - performance.now())]).then(() => {
      if (cancelled) return;
      // Slow hydration already cost the visitor time: compress rather than add
      // the full ~1.9s (about 1.2s at 1.6x).
      if (performance.now() > LATE_MS) tl.timeScale(1.6);
      tl.play();
    });

    return () => {
      cancelled = true;
      tl.kill();
      // Strict Mode / unmount mid-intro: restore "pending" so a re-run starts
      // cleanly (useGSAP reverts the inline states set above).
      if (!finished && html.dataset.intro === "running") html.dataset.intro = "pending";
    };
  }, []);

  return (
    <div ref={coverRef} className={styles.cover} aria-hidden="true" data-intro-cover>
      <BrandLogo label={null} className={styles.logo} />
    </div>
  );
}
