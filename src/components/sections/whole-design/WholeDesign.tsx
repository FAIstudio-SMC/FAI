"use client";

import { memo, useEffect, useRef, useState } from "react";

import { RaceLink } from "@/components/ui/RaceLink";
import { withBase } from "@/lib/base-path";
import { cx } from "@/lib/cx";
import { CustomEase, FULL_MOTION, gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { holdHeader, restRule, settleScroll } from "@/lib/scroll-settle";

import { FloorPlan, FLOOD_FULL, PLAN_CENTRE, PLAN_ENTRY } from "./FloorPlan";
import styles from "./WholeDesign.module.css";
import { wholeDesign as c } from "./whole-design-content";

/*
 * The score, in screens of scroll (100svh), from the moment the section's top enters the screen:
 *
 *   -1–0  the curtain: Line House lifts away and the sheet beneath rises into place at half the
 *         scroll's speed (as the footer does), already carrying "Right there with you"
 *    0–1  the phrase dissolves where it stands, receding a little; the page is empty for a
 *         breath; "for the whole design" settles in from slightly larger
 *    1–2  that phrase recedes while the plan's walls converge over it, as outlines, from an
 *         exploded spread, then fill solid
 *    2–3  everything within: windows and doors (their swings drawn), then the furniture, room by
 *         room outward from the front door, then the rooms' names
 *    3–4  colour: the names step back and the illustrative render floods the plan from the front
 *         door outward, a widening circle with a soft edge, every material in its light
 * 4–4.55 the spread, in its own time once the scroll sets it off (and back, on the way up): the
 *         drawing board is put away (the rulers draw back into their middles, the corner crosses
 *         turn away, the border fades), the plan slides to one side (above, on a narrow or upright
 *         screen) as a picture on an editorial spread, and in the same movement the studio's
 *         promise is set beside it: the headline, rising line by line, its note, the text, the way on
 *         The spread holds there. A quick flick is caught there and eased to rest (a soft stop,
 *         once on each way through), so the promise and the way on are seen; the next scroll, one
 *         notch or many, carries the page on to the chapter below
 *
 * Each screen comes to rest on a whole moment (the shared settle finishes what the scroll starts).
 * Reduced motion, or no script: the phrases, the rendered plan and the spread, on the page.
 */
const END = 4.55;
/** Scrolled this far (in screens) towards the spread, or back from it, it plays. */
const SET_OFF = 0.06;
/** The render has flooded the plan by here: the spread waits for it, however fast the scroll. */
const FLOODED = 3.7;
const RESTS = [-1, 0, 1, 2, 3, 4, END];
const COMMIT = 0.1;
/** The same for the curtain, at most (px): a notch is 100. */
const LIFT = 45;
/** From the spread to the chapter below (over a screen of scroll), less: any one notch goes on. */
const COMMIT_ON = 0.05;
/** The sheet rises at this fraction of the scroll's speed while it is uncovered (the footer's). */
const RISE = 0.5;
/** The walls start this many times farther from the plan's centre than they end. */
const SPREAD = 1.8;
/** The spread's text goes below the plan, not beside it, on these screens (as in the CSS). */
const TEXT_BELOW = "(max-width: 899px), (max-aspect-ratio: 11/10)";
/** The least clear space (px) at the page's edges once the plan has settled on the spread. */
const PLAN_MARGIN = 28;
/** On the spread the plan stands no taller than this share of the screen, so the page can breathe. */
const PLAN_HEIGHT = 0.8;
/** The illustrative render (scripts/whole-design/render_plan.py) at two widths (px): the larger
 *  only where the plan shows wider, in device pixels, than the smaller can fill. */
const RENDERS = [
  { w: 1248, src: withBase("/images/whole-design/plan-render-1248.webp") },
  { w: 2496, src: withBase("/images/whole-design/plan-render-2496.webp") },
];

const at = (score: number) => score + 1;

/** The plan never changes after it is drawn (only its render arrives, once). */
const Plan = memo(FloorPlan);

export function WholeDesign() {
  const rootRef = useRef<HTMLElement>(null);
  // The render loads as the section nears (two screens out), at the size the plan will show, and
  // joins the plan once decoded, so the flood never waits on the network or the decoder.
  const [render, setRender] = useState<string | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let alive = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const shown = (root.querySelector("svg")?.getBoundingClientRect().width ?? 0) * Math.min(window.devicePixelRatio || 1, 2);
        const src = (RENDERS.find((r) => r.w >= shown * 0.9) ?? RENDERS[RENDERS.length - 1]).src;
        const img = new Image();
        img.src = src;
        img.decode().catch(() => undefined).finally(() => alive && setRender(src));
      },
      { rootMargin: "200% 0px" },
    );
    io.observe(root);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, []);

  useGSAP(
    () => {
      const root = rootRef.current;
      if (!root) return;
      const q = <T extends Element = HTMLElement>(s: string) => [...root.querySelectorAll<T>(s)];
      const one = <T extends Element = HTMLElement>(s: string) => root.querySelector<T>(s);
      const track = one("[data-track]");
      const sheet = one("[data-sheet]");
      const shade = one("[data-shade]");
      const frame = one("[data-frame]");
      const plan = one("[data-plan]");
      const spread = one("[data-spread]");
      const svg = one<SVGSVGElement>("svg");
      if (!track || !sheet || !frame || !plan || !spread || !svg) return;

      // Room names keep a legible size on screen whatever the drawing's scale (--k: px per unit).
      const scale = new ResizeObserver(() => {
        const k = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
        if (k > 0) svg.style.setProperty("--k", k.toFixed(3));
      });
      scale.observe(svg);

      const mm = gsap.matchMedia();
      mm.add(FULL_MOTION, () => {
        root.dataset.motion = "";
        const css = getComputedStyle(root);
        const paper = css.getPropertyValue("--wd-sheet").trim() || "#f9f5ef";
        const ink = css.getPropertyValue("--c-ink").trim() || "#292622";
        const taupe = css.getPropertyValue("--c-taupe").trim() || "#6b6358";
        const phrases = q("[data-phrase]");
        const captions = q("[data-caption]");
        const captionBlock = one("[data-captions]");
        const walls = one<SVGGElement>('[data-layer="walls"]');
        const pieces = q<SVGGElement>("[data-piece]");
        const wallLines = q<SVGGElement>("[data-piece] > g:first-child");
        const wallFills = q<SVGGElement>("[data-wall-fill]");
        const opens = q<SVGGElement>("[data-open]");
        const doors = q<SVGGElement>("[data-door]");
        const swings = q<SVGPathElement>("[data-door] > path:last-child");
        const rooms = q<SVGTextElement>("[data-room]");
        const roomLayer = one<SVGGElement>('[data-layer="rooms"]');
        const flood = one<SVGRadialGradientElement>("[data-flood]");
        const renderLayer = one<SVGGElement>('[data-layer="render"]');
        const rulesAcross = q('[data-side="top"], [data-side="bottom"]');
        const rulesDown = q('[data-side="left"], [data-side="right"]');
        const crosses = q("[data-corner]");
        const titleLines = q("[data-title-line]");
        const spreadBlocks = q("[data-spread-note], [data-spread-text], [data-spread-link]");
        const point = (el: Element) => (el.getAttribute("data-at") ?? "0 0").split(" ").map(Number);
        const [cx0, cy0] = PLAN_CENTRE;
        const [ex, ey] = PLAN_ENTRY;
        // Furnished outward from the front door.
        const furniture = q<SVGGElement>("[data-furn]")
          .map((el) => ({ el, d: Math.hypot(point(el)[0] - ex, point(el)[1] - ey) }))
          .sort((a, b) => a.d - b.d)
          .map((f) => f.el);

        // The spread's geometry, measured afresh at each refresh (sizes, fonts, orientation).
        const below = () => window.matchMedia(TEXT_BELOW).matches;
        /** Where the plan goes, and at what scale; and where the text stands. Side by side, the two
         *  are one group centred on the page (the plan, a gap, the text), with like margins either
         *  side; on a narrow or upright screen the plan is centred in the room above the text. */
        const arrange = () => {
          const W = root.clientWidth;
          const H = window.innerHeight;
          const m = PLAN_MARGIN;
          const w = plan.offsetWidth;
          const h = plan.offsetHeight;
          // Its centre as laid out (transforms aside).
          const cx = plan.offsetLeft + w / 2;
          const cy = plan.offsetTop + h / 2;
          if (below()) {
            if (spread.style.left) spread.style.removeProperty("left");
            const room = spread.offsetTop - 2 * m;
            const s = Math.min(1, (W - 2 * m) / w, room / h);
            return { x: W / 2 - cx, y: m + room / 2 - cy, s };
          }
          // The text's own width (its column is as wide as its widest line; the headline's
          // tracking, closing up as it arrives, is left out of it so nothing shifts meanwhile).
          const tw = spread.offsetWidth;
          const gap = Math.min(120, Math.max(48, W * 0.06));
          const s = Math.min(1, (H * PLAN_HEIGHT) / h, (W - 2 * m - gap - tw) / w);
          const pw = w * s;
          const left = Math.max(m, (W - pw - gap - tw) / 2);
          const textLeft = `${Math.round(left + pw + gap)}px`;
          if (spread.style.left !== textLeft) spread.style.left = textLeft;
          return { x: left + pw / 2 - cx, y: H / 2 - cy, s };
        };

        // The curtain: the sheet climbs from behind the section above, unsmoothed, so it keeps
        // pace with the page exactly; it is in place as the stage pins. The lifting edge's shadow
        // (at the stage's top, which is that edge until the stage pins) fades as it leaves.
        const curtain = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: { trigger: track, start: "top bottom", end: "top top", scrub: true, invalidateOnRefresh: true },
        });
        curtain.fromTo(sheet, { y: () => -(1 - RISE) * window.innerHeight }, { y: 0, duration: 1 }, 0);
        if (shade) curtain.fromTo(shade, { opacity: 1 }, { opacity: 0, duration: 0.3, ease: "power1.in" }, 0.7);

        const tl = gsap.timeline({ paused: true, defaults: { ease: "none" } });
        // I. The phrases: each dissolves where it stands, receding a little; the next settles in.
        tl.fromTo(phrases[0], { autoAlpha: 1, scale: 1 }, { autoAlpha: 0, scale: 0.97, duration: 0.34, ease: "power1.inOut" }, at(0.08));
        tl.fromTo(phrases[1], { autoAlpha: 0, scale: 1.03 }, { autoAlpha: 1, scale: 1, duration: 0.36, ease: "power2.out" }, at(0.5));
        tl.to(phrases[1], { autoAlpha: 0, scale: 0.97, duration: 0.34, ease: "power1.inOut" }, at(1.06));

        // II. The walls: outlines converge from an exploded spread over the receding phrase, then fill.
        if (walls) tl.fromTo(walls, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, at(1.04));
        pieces.forEach((piece) => {
          const [x, y] = point(piece);
          tl.fromTo(
            piece,
            { x: (x - cx0) * (SPREAD - 1), y: (y - cy0) * (SPREAD - 1) },
            { x: 0, y: 0, duration: 0.56, ease: "power3.out" },
            at(1.04),
          );
        });
        tl.fromTo(wallLines, { stroke: taupe }, { stroke: ink, duration: 0.3, ease: "power1.inOut" }, at(1.56));
        tl.fromTo(wallFills, { fill: paper }, { fill: ink, duration: 0.3, ease: "power1.inOut" }, at(1.56));
        tl.fromTo(captions[0], { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, at(1.66));
        tl.to(captions[0], { autoAlpha: 0, duration: 0.16 }, at(2.04));

        // III. Within: the openings (the doors' swings drawn), the furniture outward from the door, the names.
        tl.fromTo(opens, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.16, stagger: 0.008 }, at(2.04));
        tl.fromTo(doors, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.1, stagger: 0.02 }, at(2.08));
        tl.fromTo(swings, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.2, stagger: 0.02, ease: "power1.inOut" }, at(2.12));
        furniture.forEach((el, i) => {
          tl.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.14 }, at(2.2 + (0.44 * i) / Math.max(1, furniture.length - 1)));
        });
        tl.fromTo(rooms, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.14, stagger: 0.008 }, at(2.62));
        tl.fromTo(captions[1], { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, at(2.66));

        // IV. Colour: the names step back, and the render floods in from the front door.
        tl.to(captions[1], { autoAlpha: 0, duration: 0.14 }, at(3.04));
        if (roomLayer) tl.to(roomLayer, { autoAlpha: 0, duration: 0.18 }, at(3.04));
        // (Hidden until then: a masked image left in the drawing is repainted with every fade before it.)
        if (renderLayer) tl.fromTo(renderLayer, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.01 }, at(3.07));
        if (flood) tl.fromTo(flood, { attr: { r: 1 } }, { attr: { r: FLOOD_FULL }, duration: 0.6, ease: "power2.inOut" }, at(3.08));
        tl.fromTo(captions[2], { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, at(3.66));

        // V. The spread, in its own time: one movement, about a second and a quarter long. The plan
        // slides to its side (one progress value places it, from the geometry measured at each
        // refresh); the board is put away beneath it; the words are set in the room it leaves. Only
        // positions and opacities change, each on a layer of its own (CSS): nothing is laid out or
        // redrawn as it moves.
        const settle = { p: 0 };
        let to = arrange();
        const place = () => {
          const p = settle.p;
          gsap.set(plan, { x: p * to.x, y: p * to.y, scale: 1 + p * (to.s - 1) });
        };
        const measure = () => {
          to = arrange();
          place();
        };
        measure();
        ScrollTrigger.addEventListener("refresh", measure);
        const slide = CustomEase.create("wdSlide", "M0,0 C0.34,0 0.12,1 1,1");
        const board = [...rulesAcross, ...rulesDown, ...crosses, frame, captionBlock];
        gsap.set(titleLines, { yPercent: 130 });
        gsap.set(spreadBlocks, { autoAlpha: 0, y: 16 });
        gsap.set([...rulesAcross, ...rulesDown], { clipPath: "inset(0% 0% 0% 0%)" });
        // Each way is a movement of its own, from wherever things stand (so either may interrupt the other).
        let beat: gsap.core.Timeline | null = null;
        const movement = () => {
          beat?.kill();
          plan.toggleAttribute("data-moving", true);
          beat = gsap.timeline({ onComplete: () => void plan.removeAttribute("data-moving") });
          return beat;
        };
        const setOut = () => {
          measure(); // (its lettering may have loaded since the last refresh)
          const m = movement();
          m.to(captionBlock, { autoAlpha: 0, duration: 0.25, ease: "power1.out" }, 0);
          // (Covered from their ends, not squeezed: the ticks stand still.)
          m.to(rulesAcross, { clipPath: "inset(0% 50% 0% 50%)", duration: 0.5, ease: "power2.inOut" }, 0);
          m.to(rulesDown, { clipPath: "inset(50% 0% 50% 0%)", duration: 0.5, ease: "power2.inOut" }, 0);
          m.to(crosses, { autoAlpha: 0, rotation: 45, duration: 0.35, ease: "power1.in" }, 0.1);
          m.to(frame, { autoAlpha: 0, duration: 0.3, ease: "power1.inOut" }, 0.25);
          m.to(settle, { p: 1, duration: 1.05, ease: slide, onUpdate: place }, 0);
          m.to(titleLines, { yPercent: 0, duration: 0.9, stagger: 0.08, ease: "power3.out" }, 0.34);
          m.to(spreadBlocks, { autoAlpha: 1, y: 0, duration: 0.7, stagger: 0.08, ease: "power2.out" }, 0.5);
          return m;
        };
        // Back: the words go first, briefly; the plan slides home; the board is laid out round it again.
        const putBack = () => {
          const m = movement();
          m.to(spreadBlocks, { autoAlpha: 0, y: 8, duration: 0.24, ease: "power1.in" }, 0);
          m.set(spreadBlocks, { y: 16 }, 0.25);
          m.to(titleLines, { yPercent: 130, duration: 0.34, stagger: 0.03, ease: "power2.in" }, 0);
          m.to(settle, { p: 0, duration: 1.05, ease: slide, onUpdate: place }, 0.1);
          m.to(frame, { autoAlpha: 1, duration: 0.35, ease: "power1.inOut" }, 0.45);
          m.to([...rulesAcross, ...rulesDown], { clipPath: "inset(0% 0% 0% 0%)", duration: 0.5, ease: "power2.inOut" }, 0.5);
          m.to(crosses, { autoAlpha: 1, rotation: 0, duration: 0.35, ease: "power1.out" }, 0.55);
          m.to(captionBlock, { autoAlpha: 1, duration: 0.35, ease: "power1.out" }, 0.75);
          return m;
        };
        // The score's own length runs on to the spread's rest (the scroll there is the step to it).
        tl.to({}, { duration: 0.001 }, at(END) - 0.001);

        let spreadOut = false; // as the scroll has it
        let shown = false; // as it stands, or is moving to
        const trigger = ScrollTrigger.create({
          trigger: track,
          start: "top bottom",
          end: "bottom bottom",
          scrub: 0.5,
          animation: tl,
          onUpdate: (self) => cue(self),
          onRefresh: (self) => cue(self, true),
        });
        const span = () => trigger.end - trigger.start;
        const toScore = (y: number) => -1 + ((y - trigger.start) / span()) * (END + 1);
        const toScroll = (t: number) => trigger.start + ((t + 1) / (END + 1)) * span();
        /** Sets the spread off, or takes it back, as the scroll passes; `atOnce`: arriving from elsewhere. */
        function cue(self: ScrollTrigger, atOnce = false) {
          const t = -1 + ((self.scroll() - self.start) / (self.end - self.start)) * (END + 1);
          if (t >= END - 0.01) spreadOut = true;
          else if (t <= 4.01) spreadOut = false;
          else if (self.direction > 0 && t > 4 + SET_OFF) spreadOut = true;
          else if (self.direction < 0 && t < END - SET_OFF) spreadOut = false;
          // Out of sight (a jump past it, or a page opened further down): as it would be found.
          const away = atOnce || t > END + 1.2 || t < 2.5;
          if (shown === spreadOut && !away) return;
          // However fast the scroll, the render floods the plan first.
          if (!away && spreadOut && tl.time() < at(FLOODED)) return;
          if (shown !== spreadOut) {
            shown = spreadOut;
            if (spreadOut) setOut();
            else putBack().timeScale(t < FLOODED ? 1.8 : 1);
          }
          if (away) beat?.progress(1);
        }
        tl.eventCallback("onUpdate", () => cue(trigger));
        cue(trigger, true);

        // The chapter below, at the top of the screen (px): the rest after the spread.
        const nextChapter = () => trigger.end + window.innerHeight + root.getBoundingClientRect().bottom - track.getBoundingClientRect().bottom;
        const rest = restRule(RESTS, COMMIT);
        // The curtain lifts for one notch of a wheel, on a screen of any height.
        const lift = (t: number, direction: number) => restRule([-1, 0], Math.min(COMMIT, LIFT / window.innerHeight))(t, direction);
        const stopSettling = settleScroll({
          trigger,
          range: () => [trigger.start, nextChapter()],
          toScore,
          toScroll,
          target: (t, direction) => (t > END + 1e-3 ? restRule([END, toScore(nextChapter())], COMMIT_ON) : t < -1e-3 ? lift : rest)(t, direction),
          stop: END,
          dwell: true,
          arriving: () => (shown && beat ? Math.min(1, beat.time() / 1.1) : 0),
          onward: nextChapter,
        });
        // The site header steps aside from the curtain to the last rest.
        const hold = ScrollTrigger.create({
          trigger: track,
          start: "top bottom",
          end: "bottom bottom",
          onToggle: (self) => holdHeader("whole-design", self.isActive),
        });

        return () => {
          ScrollTrigger.removeEventListener("refresh", measure);
          plan.removeAttribute("data-moving");
          beat?.kill();
          gsap.set([plan, ...titleLines, ...spreadBlocks, ...board], { clearProps: "all" });
          spread.style.removeProperty("left");
          stopSettling();
          hold.kill();
          holdHeader("whole-design", false);
          trigger.kill();
          tl.kill();
          delete root.dataset.motion;
        };
      });

      return () => {
        scale.disconnect();
        mm.revert();
      };
    },
    { scope: rootRef },
  );

  const sp = c.spread;
  return (
    <section ref={rootRef} id="whole-design" className={styles.section} aria-labelledby="whole-design-title">
      <div className={styles.track} data-track>
        <div className={styles.stage}>
          <div className={styles.sheet} data-sheet>
            {/* The sheet's frame: a ruled border, a ruler along each side, a cross where they meet. */}
            <div className={styles.frame} data-frame aria-hidden="true">
              {["top", "right", "bottom", "left"].map((side) => (
                <span key={side} className={styles.rule} data-side={side} />
              ))}
              {["tl", "tr", "br", "bl"].map((corner) => (
                <span key={corner} className={styles.cross} data-corner={corner} />
              ))}
            </div>

            <h2 id="whole-design-title" className={styles.phrases}>
              {c.phrases.map((phrase) => (
                <span key={phrase} className={styles.phrase} data-phrase>
                  {phrase}
                </span>
              ))}
            </h2>

            <figure className={styles.plan} data-plan>
              <Plan label={c.planLabel} render={render} />
            </figure>

            <div className={styles.captions} data-captions>
              {c.captions.map((k, i) => (
                <p key={k.text} className={styles.caption} data-caption data-same={c.captions[i - 1]?.label === k.label || undefined}>
                  <span className={cx(styles.captionLabel, "type-label")}>{k.label}</span>
                  <span className={cx(styles.captionText, "type-small")}>{k.text}</span>
                </p>
              ))}
            </div>

            {/* The spread: the studio's promise, set beside the plan as on an editorial page. */}
            <div className={styles.spread} data-spread>
              <h3 className={styles.spreadTitle} aria-label={sp.titleText}>
                {sp.title.map((line) => (
                  <span key={line} className={styles.spreadLine} aria-hidden="true">
                    <span data-title-line>{line}</span>
                  </span>
                ))}
              </h3>
              <p className={cx(styles.spreadNote, "type-label")} data-spread-note>
                {sp.note.split(" · ").map((part, i) => (
                  <span key={part}>
                    {i > 0 && (
                      <span className={styles.noteDot} aria-hidden="true">
                        ·
                      </span>
                    )}
                    {part}
                  </span>
                ))}
              </p>
              <p className={cx(styles.spreadText, "type-lead")} data-spread-text>
                {sp.text}
              </p>
              {/* The way on: its words in the logo's gold, led by racing chevrons. */}
              <RaceLink href={sp.link.href} label={sp.link.label} className={styles.cta} data-spread-link />
            </div>
          </div>
          <span className={styles.shade} data-shade aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}
