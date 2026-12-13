"use client";

import { FULL_MOTION, gsap, ScrollTrigger, SplitText, useGSAP } from "@/lib/gsap";

const CLIP_HIDDEN: Record<string, string> = {
  bottom: "inset(100% 0% 0% 0%)", // opens upward from the bottom edge
  top: "inset(0% 0% 100% 0%)", // opens downward from the top edge
  left: "inset(0% 100% 0% 0%)", // opens rightward from the left edge
  right: "inset(0% 0% 0% 100%)", // opens leftward from the right edge
};
const CLIP_SHOWN = "inset(0% 0% 0% 0%)";

/*
 * Plays once on entering and never reverses. Deliberately NOT `once: true`:
 * when the page loads already scrolled past a trigger (deep link, reload), a
 * `once` trigger kills itself inside ScrollTrigger's initial refresh loop,
 * mutating its trigger list mid-iteration and throwing (GSAP 3.15).
 */
const PLAY_ONCE = "play none none none";

/*
 * Page-wide scroll motion, declared by data attributes on server-rendered markup:
 *   data-reveal="image"   rectangular mask reveal from one edge + 1.1 -> 1 settle
 *   data-parallax-inner   low-amplitude photo parallax inside its frame
 *   data-drift            independent vertical drift of a whole figure
 *   data-drift-x          slow horizontal drift of a display title (vw)
 *   data-reveal="lines"   masked line reveal for large statements only
 *   data-reveal="rule"    hairline drawn from the left
 * Different elements get different motions; nothing gets a generic fade-up.
 * Motion is progressive enhancement: if setup fails, everything is reverted and
 * the fully composed static page remains.
 */
export function ScrollChoreography() {
  useGSAP(() => {
    const mm = gsap.matchMedia();

    mm.add(FULL_MOTION, () => {
      try {
        setUpReveals();
        setUpParallax();
        setUpLines();
        setUpStudioHeading();

      } catch (error) {
        console.warn("[FAI] Scroll motion disabled after a setup error.", error);
        // Returning nothing: revert below restores every element to its static state.
        queueMicrotask(() => mm.revert());
      }
    });

    // Layout settles after fonts, images and the opening: re-measure triggers.
    const refresh = () => {
      try {
        ScrollTrigger.refresh();
      } catch (error) {
        console.warn("[FAI] ScrollTrigger refresh failed; reverting motion.", error);
        mm.revert();
      }
    };
    document.fonts?.ready.then(refresh);
    window.addEventListener("load", refresh);
    window.addEventListener("fai:intro-complete", refresh);

    // Enable smooth anchor scrolling once the initial (deep-link) jump is done.
    const html = document.documentElement;
    let smoothTimer = 0;
    const enableSmooth = () => {
      smoothTimer = window.setTimeout(() => html.setAttribute("data-smooth-scroll", ""), 400);
    };
    if (document.readyState === "complete") enableSmooth();
    else window.addEventListener("load", enableSmooth, { once: true });

    return () => {
      window.removeEventListener("load", refresh);
      window.removeEventListener("load", enableSmooth);
      window.removeEventListener("fai:intro-complete", refresh);
      window.clearTimeout(smoothTimer);
      html.removeAttribute("data-smooth-scroll");
      mm.revert();
    };
  });

  return null;
}

function setUpReveals() {
  gsap.utils.toArray<HTMLElement>('[data-reveal="image"]').forEach((frame) => {
    const from = frame.dataset.revealFrom ?? "bottom";
    const inner = frame.firstElementChild as HTMLElement | null;

    // Cover-canvas crops: the mask opens with the scroll itself (scrubbed), so the
    // collage assembles continuously as the page moves rather than on a timer.
    if (frame.closest("[data-cover]")) {
      const scrubbed = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: { trigger: frame, start: "top bottom", end: "top 52%", scrub: 0.6 },
      });
      scrubbed.fromTo(frame, { clipPath: CLIP_HIDDEN[from] ?? CLIP_HIDDEN.bottom }, { clipPath: CLIP_SHOWN });
      if (inner) scrubbed.fromTo(inner, { scale: 1.16 }, { scale: 1 }, 0);
      return;
    }

    const tl = gsap.timeline({
      scrollTrigger: { trigger: frame, start: "top 90%", toggleActions: PLAY_ONCE },
      defaults: { ease: "expo.out" },
    });
    tl.fromTo(frame, { clipPath: CLIP_HIDDEN[from] ?? CLIP_HIDDEN.bottom }, { clipPath: CLIP_SHOWN, duration: 1.6 });
    if (inner) tl.fromTo(inner, { scale: 1.1 }, { scale: 1, duration: 2.1 }, 0);
  });

  // Dark chapters: the walnut plate widens from an inset panel to full bleed as
  // the chapter arrives (a transform on a background layer; content unaffected).
  gsap.utils.toArray<HTMLElement>("[data-plate]").forEach((plate) => {
    gsap.fromTo(
      plate,
      { scaleX: 0.92 },
      {
        scaleX: 1,
        ease: "none",
        scrollTrigger: { trigger: plate.parentElement, start: "top bottom", end: "top 38%", scrub: 0.5 },
      },
    );
  });

  gsap.utils.toArray<HTMLElement>('[data-reveal="rule"]').forEach((rule) => {
    gsap.from(rule, {
      scaleX: 0,
      duration: 1.5,
      ease: "expo.out",
      scrollTrigger: { trigger: rule, start: "top 92%", toggleActions: PLAY_ONCE },
    });
  });
}

function setUpParallax() {
  // Photo parallax inside the frame. The inner layer overscans by N% of the
  // frame height top and bottom; travel stays within that overscan.
  gsap.utils.toArray<HTMLElement>("[data-parallax-inner]").forEach((inner) => {
    const overscan = parseFloat(inner.dataset.parallaxInner ?? "0");
    if (!overscan) return;
    const travel = (overscan / (100 + 2 * overscan)) * 100;
    gsap.fromTo(
      inner,
      { yPercent: -travel },
      {
        yPercent: travel,
        ease: "none",
        scrollTrigger: { trigger: inner.parentElement, start: "top bottom", end: "bottom top", scrub: true },
      },
    );
  });

  // Independent figure drift (different speeds create depth in the collage).
  gsap.utils.toArray<HTMLElement>("[data-drift]").forEach((figure) => {
    const f = parseFloat(figure.dataset.drift ?? "0");
    if (!f) return;
    gsap.fromTo(
      figure,
      { y: () => window.innerHeight * f },
      {
        y: () => -window.innerHeight * f,
        ease: "none",
        scrollTrigger: { trigger: figure, start: "top bottom", end: "bottom top", scrub: 0.8, invalidateOnRefresh: true },
      },
    );
  });

  // Display titles drifting horizontally across their chapter.
  gsap.utils.toArray<HTMLElement>("[data-drift-x]").forEach((title) => {
    const vw = parseFloat(title.dataset.driftX ?? "0");
    gsap.fromTo(
      title,
      { x: () => (window.innerWidth * -vw) / 200 },
      {
        x: () => (window.innerWidth * vw) / 200,
        ease: "none",
        scrollTrigger: { trigger: title, start: "top bottom", end: "bottom top", scrub: 1, invalidateOnRefresh: true },
      },
    );
  });
}

function setUpLines() {
  // Statements: masked line reveal. Words stay intact and readable (aria: none
  // keeps the original reading order; nothing is hidden from assistive tech).
  gsap.utils.toArray<HTMLElement>('[data-reveal="lines"]').forEach((el) => {
    SplitText.create(el, {
      type: "lines",
      mask: "lines",
      linesClass: "split-line",
      aria: "none",
      autoSplit: true,
      onSplit(self: SplitText) {
        return gsap.from(self.lines, {
          yPercent: 108,
          duration: 1.3,
          ease: "expo.out",
          stagger: 0.085,
          scrollTrigger: { trigger: el, start: "top 86%", toggleActions: PLAY_ONCE },
        });
      },
    });
  });
}

function setUpStudioHeading() {
  const heading = document.querySelector("[data-studio-heading]");
  if (!heading) return;
  const strokes = heading.querySelectorAll("path");
  // (The tower study's ink sequence that followed here now travels with it: components/sections/TowerStudy.tsx.)
  gsap.from(heading.querySelectorAll("[data-studio-line]"), {
    yPercent: 112, duration: .85, stagger: .13, ease: "power3.out",
    scrollTrigger: { trigger: heading, start: "top 83%", toggleActions: PLAY_ONCE },
  });
  const writing = gsap.timeline({
    scrollTrigger: { trigger: heading.querySelector("svg"), start: "top 87%", toggleActions: PLAY_ONCE },
    delay: .08,
  });
  const lengths = Array.from(strokes, stroke => stroke.getTotalLength());
  const total = lengths.reduce((sum, length) => sum + length, 0);
  strokes.forEach((stroke, index) => {
    writing.fromTo(stroke, { attr: { "stroke-dasharray": "1 1", "stroke-dashoffset": 1 } }, {
      attr: { "stroke-dashoffset": 0 },
      duration: Math.max(.07, 1.45 * lengths[index] / total),
      ease: "sine.inOut",
    });
  });
}










