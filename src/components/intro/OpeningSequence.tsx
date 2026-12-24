"use client";

import { useRef } from "react";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { residencePictures } from "@/components/sections/interiors/residence-pictures";
import { EASE_LIFT, EASE_SETTLE, gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";

import styles from "./OpeningSequence.module.css";

/*
 * All times below are on the opening's own clock: it starts when the cover is
 * first painted (when the CSS choreography begins), not at navigation start, so
 * a slow server response or network round trip never makes the scripts believe
 * they are late and cut the opening short.
 */
/** The small logo is given at least this long to register. */
const LOGO_MOMENT_MS = 900;
/** Then the logo fills up and the page opens, whatever is still on its way; the rest arrives behind it. */
const LONGEST_WAIT_MS = 3400;
/** What the filling logo stands for: the letters, the first photograph, the first two views of the house further down. */
const SHARE = { fonts: 0.08, photo: 0.14, rooms: 0.78 } as const;
/**
 * From here CSS plays the same choreography by itself (OpeningSequence.module.css
 * and globals.css, `--intro-deadline`). A slow device is never held longer.
 */
const CSS_DEADLINE_MS = 2200;
/** Scripts that arrive after this leave the CSS choreography to finish undisturbed. */
const TAKEOVER_CUTOFF_MS = 1900;
/** End of the CSS choreography (deadline + its longest delay and duration). */
const CSS_END_MS = CSS_DEADLINE_MS + 2100;
/** Duration of the cover lift (keep in sync with `cover-lift` in the module CSS). */
const LIFT_S = 1.3;

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, Math.max(0, ms)));

/**
 * When the opening's clock started (performance.now() time). Kept at module level
 * because Strict Mode's cleanup-and-rerun in development restarts the CSS animation.
 */
let openedAtMemo: number | null = null;
/** How far the gold had come by then, for the same reason. */
let goldMemo = 0;

/** Milliseconds since the CSS choreography started (the cover's own animation clock). */
function openingClock(cover: HTMLElement): number {
  if (typeof cover.getAnimations !== "function") return performance.now();
  const time = cover.getAnimations()[0]?.currentTime;
  // No animation yet: the stylesheet has not applied, so the clock has not started.
  return typeof time === "number" ? time : 0;
}

/** Resolves when the display font, the hero photograph and the house are here; `onShare` hears how far they are (0 … 1). */
function readiness(photo: HTMLElement | null, onShare: (share: number) => void): Promise<unknown> {
  const got = { fonts: 0, photo: 0, rooms: 0 };
  const tell = (what: keyof typeof got, share: number) => {
    got[what] = share;
    onShare(got.fonts * SHARE.fonts + got.photo * SHARE.photo + got.rooms * SHARE.rooms);
  };
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
  const img = photo?.querySelector("img");
  const image = !img || img.complete ? Promise.resolve() : img.decode().catch(() => undefined);
  return Promise.all([
    fonts.then(() => tell("fonts", 1)),
    image.then(() => tell("photo", 1)),
    residencePictures((share) => tell("rooms", share)),
  ]);
}

/*
 * Quiet brand-to-cover reveal — one coordinated movement.
 * 0s       near-white cover; the supplied logo fades in, pale (CSS, from first paint),
 *          and fills with champagne from left to right as the page's pictures arrive
 * ≥0.9s    once it is full (never later than about 4s), the cover lifts in one architectural wipe (EASE_LIFT, 1.35s) while the
 *          logo lingers slightly against it and dissolves.
 *          Every hero element starts settling at the exact moment the cover's
 *          edge uncovers it, so the reveal travels upward as a single wave:
 *          photograph, masthead, descriptor, then the header.
 * ≈2.3s    settled; scroll released.
 * Plays on every full load of the homepage. Skipped for reduced motion, deep
 * links, Save-Data or 2g-class connections (decided before first paint in <head>).
 */
export function OpeningSequence() {
  const coverRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLSpanElement>(null);
  const goldRef = useRef<HTMLSpanElement>(null);

  useGSAP(() => {
    const html = document.documentElement;
    const cover = coverRef.current;
    const logo = logoRef.current;
    const gold = goldRef.current;
    if (!cover || !logo || !gold || html.dataset.intro !== "pending") return;

    // Read the clock before taking over (that removes the CSS animation).
    openedAtMemo ??= performance.now() - openingClock(cover);
    const openedAt = openedAtMemo;
    const elapsed = () => performance.now() - openedAt;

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
      gsap.set(targets, { clearProps: "transform,opacity,visibility" });
      ScrollTrigger.refresh();
      window.dispatchEvent(new Event("fai:intro-complete"));
    };

    // Slow device: CSS already owns (or is about to start) the choreography.
    // Let it finish undisturbed, then release the page.
    if (elapsed() > TAKEOVER_CUTOFF_MS) {
      void residencePictures(); // behind the opening, not holding it
      const timer = window.setTimeout(finish, CSS_END_MS - elapsed() + 120);
      return () => window.clearTimeout(timer);
    }

    // The gold goes on from where CSS has it, and never runs back.
    goldMemo = Math.max(goldMemo, Number(getComputedStyle(gold).getPropertyValue("--fill")) || 0);
    const fill = { p: goldMemo };
    const pour = () => gold.style.setProperty("--fill", fill.p.toFixed(2));
    pour();

    let tl: gsap.core.Timeline;
    try {
      // Mirror the CSS "pending" start states inline, then hand control to GSAP.
      // GSAP parses CSS translates into its `y` cache, so set every component
      // explicitly (otherwise offsets add up and leave a residue at the end).
      gsap.set(words, { y: 0, yPercent: 30 });
      if (photo) gsap.set(photo, { yPercent: 0, y: window.innerHeight * 0.12 });
      gsap.set(fades, { autoAlpha: 0, yPercent: 0, y: 12 });
      if (header) gsap.set(header, { autoAlpha: 0, yPercent: 0, y: -10 });
      html.dataset.intro = "running";

      const H = window.innerHeight;
      const lift = gsap.parseEase(EASE_LIFT);
      /** Timeline time (s) at which the rising cover edge passes viewport y. */
      const uncover = (y: number) => {
        const target = 1 - Math.min(1, Math.max(0, y / H));
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 24; i++) {
          const mid = (lo + hi) / 2;
          if (lift(mid) < target) lo = mid;
          else hi = mid;
        }
        return hi * LIFT_S;
      };
      const topOf = (el: Element | null | undefined) => (el ? el.getBoundingClientRect().top : H);

      tl = gsap.timeline({ paused: true, onComplete: finish });
      tl.to(cover, { yPercent: -100, duration: LIFT_S, ease: EASE_LIFT }, 0)
        // The logo travels with the cover but lags a little and dissolves.
        .to(logo, { y: H * 0.14, autoAlpha: 0, duration: LIFT_S * 0.72, ease: "power2.in" }, 0.05);
      if (photo) {
        tl.to(photo, { y: 0, duration: 1.45, ease: EASE_SETTLE }, Math.max(0, uncover(topOf(photo)) - 0.1));
      }
      if (words.length) {
        tl.to(
          words,
          { yPercent: 0, duration: 1.3, ease: EASE_SETTLE, stagger: 0.07 },
          Math.max(0, uncover(topOf(words[0])) - 0.08),
        );
      }
      if (fades.length) {
        tl.to(fades, { autoAlpha: 1, y: 0, duration: 0.8, ease: "power3.out" }, uncover(topOf(fades[0])));
      }
      if (header) {
        tl.to(header, { autoAlpha: 1, y: 0, duration: 0.75, ease: "power3.out" }, uncover(topOf(header) + 40));
      }
    } catch (error) {
      // Never leave the visitor behind a cover: settle to the static page.
      console.warn("[FAI] Opening sequence skipped after a setup error.", error);
      finish();
      return;
    }

    let cancelled = false;
    let full = false;
    const arriving = (share: number) => {
      if (cancelled || full || share * 96 <= fill.p) return;
      gsap.to(fill, { p: share * 96, duration: 0.6, ease: "power2.out", overwrite: true, onUpdate: pour });
    };
    Promise.race([readiness(photo, arriving), delay(LONGEST_WAIT_MS - elapsed())]).then(() => {
      if (cancelled) return;
      full = true;
      const left = Math.max(0.3 + (0.55 * (100 - fill.p)) / 100, (LOGO_MOMENT_MS - elapsed()) / 1000);
      gsap.to(fill, { p: 100, duration: left, ease: "power2.inOut", overwrite: true, onUpdate: pour, onComplete: () => void tl.play() });
    });

    return () => {
      cancelled = true;
      gsap.killTweensOf(fill);
      gold.style.removeProperty("--fill");
      tl.kill();
      // Strict Mode / unmount mid-intro: restore "pending" so a re-run starts
      // cleanly (useGSAP reverts the inline states set above).
      if (!finished && html.dataset.intro === "running") html.dataset.intro = "pending";
    };
  }, []);

  return (
    <div ref={coverRef} className={styles.cover} aria-hidden="true" data-intro-cover>
      <span ref={logoRef} className={styles.logoWrap}>
        <BrandLogo label={null} className={styles.logo} />
        <span ref={goldRef} className={styles.gold}>
          <BrandLogo label={null} className={styles.logo} />
        </span>
      </span>
    </div>
  );
}
