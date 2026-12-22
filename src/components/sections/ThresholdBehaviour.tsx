"use client";

import { useEffect } from "react";

import { FULL_MOTION, gsap, ScrollTrigger } from "@/lib/gsap";
import { getSmoothScroll } from "@/lib/smooth-scroll";

/* Where the visitor stood when they stepped through an opening: kept in the homepage's own history
   entry, so Back (and only Back to that entry) returns them there. */
type Return = { door: number; top: number; left: number };

/*
 * The Architecture chapter's small behaviours (its markup is complete without them):
 * - on a wide screen, pointing at (or focusing) an opening puts that house's own line in the
 *   introduction's place;
 * - on a phone, the row's whereabouts follows the swipe;
 * - the close's line is drawn, the pencil at its tip, each time its sheet comes into view on the way
 *   down, and taken back as soon as the visitor heads up again (drawn and still with reduced motion);
 * - the opening you step through, alone, is named for the view transition into its story (so it
 *   carries across, and the others do not linger over the new page);
 * - coming Back from a story, the wall is where the visitor left it: the same opening at the same
 *   height on screen (and, on a phone, the row as it was swiped), with no opening sequence.
 */
export function ThresholdBehaviour() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-threshold-root]");
    if (!root) return;
    const intro = root.querySelector<HTMLElement>('[data-note="intro"]');
    const notes = [...root.querySelectorAll<HTMLElement>("[data-note]")].filter((n) => n !== intro);
    const doors = [...root.querySelectorAll<HTMLElement>("[data-door]")];
    const row = root.querySelector<HTMLElement>("[data-doors]");
    const glyphs = [...root.querySelectorAll<SVGElement>("[data-glyph]")];
    const close = root.querySelector<HTMLElement>("[data-close]");
    const offs: (() => void)[] = [];

    // Back from a story (the layout's first script marked the return and skipped the opening).
    const html = document.documentElement;
    if (html.dataset.return) {
      let saved: Return | null = null;
      try {
        saved = JSON.parse(html.dataset.return) as Return;
      } catch {}
      const door = saved ? doors[saved.door] : undefined;
      if (saved && door && typeof saved.top === "number" && typeof saved.left === "number") {
        const { top, left } = saved;
        // Put the opening back; again whenever the page above it settles (pins, late images),
        // until the visitor takes over.
        const place = () => {
          row?.scrollTo({ left, behavior: "instant" });
          const y = Math.max(0, window.scrollY + door.getBoundingClientRect().top - top);
          const lenis = getSmoothScroll();
          if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
          else window.scrollTo({ top: y, behavior: "instant" });
        };
        const INPUTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
        let frame = 0;
        let timer = 0;
        let done = false;
        // Stops placing; `finished` (the visitor took over, or the page has long settled) also
        // clears the mark, which a remount (React's development double-mount) must still find.
        const stop = (finished: boolean) => {
          if (done) return;
          done = true;
          cancelAnimationFrame(frame);
          clearTimeout(timer);
          ScrollTrigger.removeEventListener("refresh", place);
          window.removeEventListener("load", place);
          INPUTS.forEach((type) => window.removeEventListener(type, release));
          if (!finished) return;
          delete html.dataset.return;
          html.removeAttribute("data-return-shown");
        };
        const release = () => stop(true);
        place();
        // Placed (a frame later, with everything mounted): the held page fades in.
        frame = requestAnimationFrame(() => {
          place();
          html.setAttribute("data-return-shown", "");
        });
        ScrollTrigger.addEventListener("refresh", place);
        window.addEventListener("load", place);
        INPUTS.forEach((type) => window.addEventListener(type, release, { passive: true }));
        timer = window.setTimeout(release, 4000);
        offs.push(() => stop(false));
      } else delete html.dataset.return;
    }

    // The house's own line.
    let shown = -1;
    const show = (i: number) => {
      if (i === shown) return;
      shown = i;
      notes.forEach((n, k) => n.toggleAttribute("data-on", k === i));
      intro?.toggleAttribute("data-off", i >= 0);
    };
    doors.forEach((door, i) => {
      const link = door.querySelector("a");
      if (!link) return;
      const on = () => show(i);
      const off = () => show(-1);
      const cut = door.querySelector<HTMLElement>("[data-cut]");
      const name = () => {
        doors.forEach((d) => d.querySelector<HTMLElement>("[data-cut]")?.style.removeProperty("view-transition-name"));
        if (cut) cut.style.viewTransitionName = `threshold-${cut.dataset.cut}`;
        try {
          const faiReturn: Return = { door: i, top: Math.round(door.getBoundingClientRect().top), left: Math.round(row?.scrollLeft ?? 0) };
          const state: unknown = history.state;
          history.replaceState({ ...(state && typeof state === "object" ? state : {}), faiReturn }, "");
        } catch {}
      };
      link.addEventListener("click", name);
      link.addEventListener("pointerenter", on);
      link.addEventListener("pointerleave", off);
      link.addEventListener("focus", on);
      link.addEventListener("blur", off);
      offs.push(() => {
        link.removeEventListener("pointerenter", on);
        link.removeEventListener("pointerleave", off);
        link.removeEventListener("focus", on);
        link.removeEventListener("blur", off);
        link.removeEventListener("click", name);
      });
    });

    // The whereabouts, on a phone: the opening nearest the row's start.
    if (row && glyphs.length) {
      let frame = 0;
      const mark = () => {
        frame = 0;
        const x = row.scrollLeft;
        const atEnd = x + row.clientWidth >= row.scrollWidth - 2;
        let near = 0;
        if (atEnd) near = doors.length - 1;
        else {
          let best = Infinity;
          doors.forEach((d, i) => {
            const dist = Math.abs(d.offsetLeft - row.offsetLeft - x - parseFloat(getComputedStyle(row).paddingLeft));
            if (dist < best) {
              best = dist;
              near = i;
            }
          });
        }
        glyphs.forEach((g, i) => g.toggleAttribute("data-on", i === near));
      };
      const onScroll = () => {
        if (!frame) frame = requestAnimationFrame(mark);
      };
      mark();
      row.addEventListener("scroll", onScroll, { passive: true });
      offs.push(() => {
        row.removeEventListener("scroll", onScroll);
        cancelAnimationFrame(frame);
      });
    }

    // The close: the line is drawn each time the sheet comes into view, the pencil riding its tip to rest
    // where the markup sets it, the dotted rest of the line after. Heading back up takes it back while
    // the sheet still stands on screen (from below, it is found drawn, and taken back from there).
    // It runs in its own time, both ways (stop scrolling halfway and it still completes), hurrying only
    // a little when the page is well ahead of it.
    const sheet = close?.querySelector<HTMLElement>("[data-sheet]");
    const line = close?.querySelector<SVGPathElement>("[data-line]");
    const pencil = close?.querySelector<SVGGElement>("[data-pencil]");
    const toCome = close?.querySelector<SVGPathElement>("[data-to-come]");
    if (sheet && line && pencil && toCome) {
      const rest = pencil.getAttribute("transform") ?? "";
      const mm = gsap.matchMedia();
      mm.add(FULL_MOTION, () => {
        const DRAW = 2.2; // s, at its own pace
        const TAKE_BACK = 1.8;
        const KEEP_UP = 1; // s, how closely it follows a page that is ahead of it (more: looser)
        const FROM = 0.2; // how much of the sheet shows before the pencil sets off
        const CLEAR = 0.4; // taken back once the sheet's foot is this near the foot of the screen (of its height)
        const TURN = 12; // px back up that count as heading up, not a finger's tremble
        const length = line.getTotalLength();
        // Soft at both ends, but never so slow that setting off (either way) goes unseen.
        const sine = gsap.parseEase("sine.inOut");
        const ease = (t: number) => (t + sine(t)) / 2;
        const span = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
        let drawn = 0; // 0 a blank sheet … 1 complete
        let to = 0;
        let page = 0; // how far the sheet itself has arrived, 0 … 1
        let furthest = 0; // where the visitor last turned back up
        // One value draws it all: the line up to the tip (its dash, on a path length of 1), the pencil there.
        const place = () => {
          const tip = ease(span(drawn, 0.04, 0.98));
          line.style.strokeDashoffset = (1 - tip).toFixed(4);
          const p = line.getPointAtLength(length * tip);
          pencil.setAttribute("transform", `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(-52)`);
          pencil.style.opacity = span(drawn, 0, 0.1).toFixed(3);
          toCome.style.opacity = span(drawn, 0.86, 1).toFixed(3);
        };
        const tick = (_time: number, ms: number) => {
          const dt = Math.min(ms, 50) / 1000;
          const near = 1 - Math.exp(-dt / KEEP_UP);
          if (to) drawn = Math.min(1, drawn + dt / DRAW + Math.max(0, page - drawn) * near);
          else drawn = Math.max(0, drawn - dt / TAKE_BACK - Math.max(0, drawn - page) * near);
          place();
          if (drawn === to) gsap.ticker.remove(tick);
        };
        const go = (next: 0 | 1) => {
          to = next;
          if (drawn !== to) gsap.ticker.add(tick);
        };
        const follow = (self: ScrollTrigger) => {
          const tall = sheet.offsetHeight;
          const screen = window.innerHeight;
          const y = self.progress * (screen + tall); // scrolled since its top met the foot of the screen
          const shown = Math.min(1, y / tall, (screen + tall - y) / tall);
          page = y < tall ? span(shown, FROM, 1) : 1;
          furthest = self.direction > 0 ? y : Math.max(furthest, y);
          if (shown <= 0.002) {
            // Out of sight: a blank sheet below the screen, a finished drawing above it.
            gsap.ticker.remove(tick);
            drawn = to = y < tall ? 0 : 1;
            furthest = y;
            place();
          } else if (self.direction < 0) {
            if (y < Math.min(screen, tall + CLEAR * screen) && furthest - y > TURN) go(0);
          } else if (shown > FROM) go(1);
        };
        place();
        ScrollTrigger.create({ trigger: sheet, start: "top bottom", end: "bottom top", onUpdate: follow, onRefresh: follow });
        return () => {
          gsap.ticker.remove(tick);
          pencil.setAttribute("transform", rest);
          pencil.style.removeProperty("opacity");
          toCome.style.removeProperty("opacity");
          line.style.removeProperty("stroke-dashoffset");
        };
      });
      offs.push(() => mm.revert());
    }

    return () => offs.forEach((off) => off());
  }, []);

  return null;
}
