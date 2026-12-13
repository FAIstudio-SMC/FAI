"use client";

import { useEffect } from "react";

/*
 * The Architecture chapter's small behaviours (its markup is complete without them):
 * - on a wide screen, pointing at (or focusing) an opening puts that house's own line in the
 *   introduction's place;
 * - on a phone, the row's whereabouts follows the swipe;
 * - the close's line is drawn as it arrives (at once with reduced motion);
 * - the opening you step through, alone, is named for the view transition into its story (so it
 *   carries across, and the others do not linger over the new page).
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

    // The close: the line drawn as it arrives.
    if (close && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      close.setAttribute("data-armed", "");
      const io = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          io.disconnect();
          close.setAttribute("data-drawn", "");
        },
        { rootMargin: "0px 0px -30% 0px" },
      );
      io.observe(close);
      offs.push(() => io.disconnect());
    }

    return () => offs.forEach((off) => off());
  }, []);

  return null;
}
