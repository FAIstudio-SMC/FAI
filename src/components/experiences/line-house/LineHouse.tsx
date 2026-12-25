"use client";

import { useEffect, useRef } from "react";

import { RaceLink } from "@/components/ui/RaceLink";
import { lineHouse as c } from "@/content/line-house";
import { withBase } from "@/lib/base-path";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, prefersReducedMotion, ScrollTrigger } from "@/lib/gsap";
import { holdHeader, restRule, settleScroll } from "@/lib/scroll-settle";
import { getSmoothScroll } from "@/lib/smooth-scroll";

import { LIGHT_FROM, LIGHT_TO, LineHouseStage, WAVE, WORD_SOFT } from "./line-house-stage";
import styles from "./LineHouse.module.css";

/*
 * Line House: from a line to a lived-in place.
 *
 * The word "Line" is written on the sheet and the line runs on out of it; it becomes a wall, a plan gathers
 * along it, the sheet is laid down and the house stands up out of the plan, turns to stone, walnut and glass,
 * and the camera goes down to its garden at dusk. There the word it all began with comes up from behind the roof,
 * into the evening sky; its letters race off to the right, and from the left comes the word it was drawn for: "Place".
 *
 * The scroll only says where to. Each moment plays at its own pace, forwards and backwards, and the page holds
 * at each for one scroll, as in the interiors' walk.
 */

/** The hold (screens): what the statement before it still covers, and one moment's scroll. As in the stylesheet, which also says how much is left after the last. */
const TUCK = 0.2;
const LEG = 0.62;
/** How far is scrolled before the story goes on (px, and at most this much of a leg): less than one notch of a wheel. */
const NOTCH = 70;
const SWITCH = 0.24;

/** The story's moments (seconds): when each begins, and when it stands. */
const T = { write: 0, plan: 2.3, lay: 4.8, stand: 6.35, light: 9, matter: 11.4, down: 14.2, word: 17.7, race: 19.6, end: 21.2 } as const;
/** When the way on is offered. */
const WAY = T.race + 0.95;
/** Where the page holds: the word, the plan, the house as a drawing, the model, the finished house, its garden, the words in its sky. */
const STOPS = [T.plan, T.lay, T.light, T.matter, T.down, T.word, T.end];
const LAST = STOPS.length - 1;
/** How far the letters race off, and from how far behind their place the next ones come (in capitals' heights). */
const DASH = 1.35;
const BEHIND = 0.9;
/** Going back is quicker. */
const BACK = 1.75;
export function LineHouse() {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const section = sectionRef.current!;
    const track = trackRef.current!;
    const box = stageRef.current!;
    const canvas = canvasRef.current!;
    /** The whole hold, in screens. */
    const hold = () => TUCK + LEG * LAST + (parseFloat(getComputedStyle(track).getPropertyValue("--tail")) || 0);
    if (prefersReducedMotion()) return; // the photograph and the words, still
    let stage: LineHouseStage | null = null;
    let story: gsap.core.Timeline | null = null;
    let ride: gsap.core.Tween | null = null;
    let gone = false;
    /** Which moment the story is at, or on its way to (-1: the sheet is still blank). */
    let index = -1;
    let inView = false;
    let queued = 0;
    let last = 0;
    let down = true;
    const timeOf = (i: number) => (i < 0 ? 0 : STOPS[i]);
    /** The furthest the story may go with what has been loaded. */
    const allowed = () => {
      const r = stage?.ready;
      return !r ? 0 : r.photo && r.way ? T.end : r.way ? T.word : r.first ? T.down : T.matter;
    };
    const go = (i: number, at = false) => {
      index = i;
      if (!story) return;
      const from = story.time();
      let to = Math.min(timeOf(i), Math.max(allowed(), at ? 0 : from > allowed() ? from : 0));
      // Back up from the photograph: only once the camera can travel.
      if (!at && from > T.word - 0.01 && to < T.word && stage && !stage.ready.back) to = T.word;
      ride?.kill();
      section.dataset.at = String(i);
      if (at || Math.abs(to - from) < 0.01) {
        story.time(to);
        stage?.invalidate();
        return;
      }
      // Sent further on while still on its way: it hurries.
      const next = STOPS.findIndex((t) => t > from + 0.05);
      const before = STOPS.findLastIndex((t) => t < from - 0.05);
      const over = to > from ? Math.max(0, i - (next < 0 ? i : next)) : Math.max(0, before - i);
      const pace = (to > from ? 1 : BACK) * (1 + 0.9 * over);
      ride = gsap.to(story, { time: to, duration: Math.abs(to - from) / pace, ease: "none" });
    };
    /** How far the story has come to a moment it is on its way to (0–1). */
    const arrived = (i: number, way: number) => {
      if (!story) return 1;
      const here = timeOf(i);
      const leg = Math.abs(here - timeOf(clampStop(i - way)));
      return leg ? 1 - Math.min(1, Math.abs(story.time() - here) / leg) : 1;
    };
    /** The same for the words in the sky: they may be left only once the second one can be read. */
    const said = () => {
      const t = story?.time() ?? T.end;
      return t >= T.race + 1.1 ? 1 : (0.6 * Math.max(0, t - T.word)) / (T.end - T.word);
    };
    const paint = () => stage?.paint();
    const clampStop = (i: number) => Math.min(LAST, Math.max(-1, i));

    // Where in the hold the page stands (in screens), and in a window of what size. When that size changes (a window resized,
    // a phone turned) the hold changes its length: the page is put back to where it stood in it.
    let place: number | null = null;
    let room = "";
    let resized = false;
    const putBack = () => {
      if (place === null) return;
      const t = track.getBoundingClientRect();
      const y = window.scrollY + t.top + (place * (t.height - box.offsetHeight)) / hold();
      const lenis = getSmoothScroll();
      lenis?.resize();
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo(0, y);
    };
    // The chapters above have only now taken their new heights.
    const onRefresh = () => {
      if (!resized) return;
      putBack();
      resized = false;
      onScroll();
    };

    const read = () => {
      queued = 0;
      const now = `${box.offsetWidth} ${box.offsetHeight} ${hold()}`;
      if (now !== room) {
        resized = room !== "" && place !== null;
        room = now;
        if (resized) putBack();
      }
      const vh = window.innerHeight;
      const b = box.getBoundingClientRect();
      const t = track.getBoundingClientRect();
      if (!resized) {
        const through = -t.top / Math.max(1, t.height - b.height);
        place = through >= 0 && through <= 1 ? through * hold() : null;
      }
      const screens = (t.height - b.height) / hold();
      const leg = screens * LEG;
      const far = leg > 0 ? Math.min(LAST, Math.max(0, (-t.top - screens * TUCK) / leg)) : 0;
      const seen = Math.min(b.bottom, vh) - Math.max(b.top, 0);
      if (Math.abs(far - last) * leg > 0.5) {
        down = far > last;
        last = far;
      }
      if (seen <= 0) {
        inView = false;
        const want = t.top > 0 ? -1 : LAST;
        if (want !== index) go(want, true);
        return;
      }
      inView = true;
      const goes = Math.min(SWITCH, NOTCH / Math.max(1, leg));
      let want = down ? Math.max(index, Math.ceil(far - goes)) : Math.min(index, Math.floor(far + goes));
      // The sheet comes up blank and is written on once enough of it is there; going back up, the writing is taken back.
      const up = t.top / vh;
      if (up > 0.5) want = index <= 0 && up < 0.62 ? index : -1;
      else want = Math.max(0, want);
      if (want !== index) go(want);
    };
    const onScroll = () => {
      if (!queued) queued = requestAnimationFrame(read);
    };

    const begin = async () => {
      const family = getComputedStyle(document.documentElement).getPropertyValue("--font-ivar").trim() || "serif";
      const width = window.innerWidth * Math.min(window.devicePixelRatio || 1, 1.75);
      const line = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
      try {
        await document.fonts?.ready;
        if (gone) return;
        stage = new LineHouseStage(canvas, {
          base: withBase("/images/line-house/"),
          family,
          word: c.word,
          last: c.last,
          size: window.innerWidth / window.innerHeight <= 0.62 ? "p" : width > 2100 ? "l" : "m",
          quiet: () => !ride?.isActive(),
          light: !!line?.saveData || /2g/.test(line?.effectiveType ?? ""),
        });
        stage.onLoad = () => {
          if (inView && story && Math.abs(story.time() - timeOf(index)) > 0.05 && !ride?.isActive()) go(index);
        };
        await stage.start();
        if (gone || !stage) return;
        story = tell(section, stage);
        gsap.ticker.add(paint); // (after GSAP has moved the story)
        section.dataset.ready = "";
        const now = index;
        read();
        if (index === now) go(index < 0 ? -1 : index, index !== 0);
        if (process.env.NODE_ENV !== "production") Object.assign(window, { __lh: { stage, story, go, STOPS } });
        void stage.more();
      } catch (error) {
        if (gone) return;
        stage?.destroy();
        stage = null;
        section.dataset.fallback = "";
        console.warn("[FAI] Line House cannot be drawn here; its photograph stands instead.", error);
      }
    };
    // (So far ahead that on the homepage it is fetched while the page rests after its opening, not during the first scroll.)
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        window.clearTimeout(idle);
        window.removeEventListener("fai:intro-complete", soon);
        void begin();
      },
      { rootMargin: "300% 0px" },
    );
    // A long way off, the way down leaves the graphics chip; it is back before the section is.
    const around = new IntersectionObserver(([e]) => (e.isIntersecting ? stage?.wake() : stage?.rest()), { rootMargin: "150% 0px" });
    around.observe(section);
    // Near, or once the page has opened and has nothing else to do.
    let idle = 0;
    const soon = () => {
      idle = window.setTimeout(() => near.observe(section), 900);
    };
    if (section.getBoundingClientRect().top < window.innerHeight * 1.2 || !/pending|running/.test(document.documentElement.dataset.intro ?? "")) near.observe(section);
    else window.addEventListener("fai:intro-complete", soon, { once: true });

    const ro = new ResizeObserver(() => {
      stage?.layout();
      onScroll();
    });
    ro.observe(canvas);
    window.addEventListener("scroll", onScroll, { passive: true });
    ScrollTrigger.addEventListener("refresh", onRefresh);
    // (A mouse plugged in or pulled out changes the hold's length: see the stylesheet.)
    const mouse = window.matchMedia("(hover: hover) and (pointer: fine)");
    const onMouse = () => ScrollTrigger.refresh();
    mouse.addEventListener("change", onMouse);

    const mm = gsap.matchMedia();
    mm.add(FULL_MOTION, () => {
      const trigger = ScrollTrigger.create({
        trigger: track,
        start: "top top",
        end: () => `+=${track.offsetHeight - box.offsetHeight}`,
      });
      // The header steps aside, a little past the end: until the next chapter has it.
      const aside = ScrollTrigger.create({
        trigger: track,
        start: "top top",
        end: () => `+=${track.offsetHeight - box.offsetHeight + 8}`,
        onToggle: (self) => holdHeader("line-house", self.isActive),
      });
      // The way in, from its first edge to the first moment: it knows which way the page is going before the hold begins
      // (with touch the hold itself does not, and the page would be left standing half on the chapter above).
      const arrival = ScrollTrigger.create({ trigger: track, start: "top bottom", end: () => `+=${box.offsetHeight * (1 + TUCK)}` });
      const screen = () => (trigger.end - trigger.start) / hold();
      const leg = () => screen() * LEG;
      /** Where the statement has left the sheet and the first moment is held. */
      const first = () => trigger.start + screen() * TUCK;
      const ends = [
        settleScroll({
          trigger: arrival,
          range: () => [first() - 0.6 * screen(), first()],
          toScore: (y) => (y - first()) / screen(),
          toScroll: (t) => first() + t * screen(),
          target: (t, way) => (t < 0 && (way > 0 || t > -0.1) ? 0 : null),
          stop: 0,
          dwell: true,
          arriving: () => arrived(0, 1),
        }),
        ...STOPS.slice(1).map((_, i) =>
          settleScroll({
            trigger,
            range: () => [first() + i * leg(), first() + (i + 1) * leg()],
            toScore: (y) => (y - first()) / leg() - i,
            toScroll: (t) => first() + (i + t) * leg(),
            target: (t, way) => restRule([0, 1], Math.min(SWITCH, NOTCH / leg()))(t, way),
            stop: 1,
            back: 0,
            within: () => [first() + i * leg(), first() + (i + 1) * leg()],
            dwell: true,
            arriving: (way) => (way > 0 && i + 1 === LAST ? said() : arrived(way > 0 ? i + 1 : i, way)),
            patience: i + 1 === LAST ? 3 : undefined,
          }),
        ),
        settleScroll({
          trigger,
          range: () => [first() + LAST * leg(), trigger.end],
          toScore: (y) => (y - first()) / leg() - LAST,
          toScroll: (t) => first() + (LAST + t) * leg(),
          target: () => null,
          back: 0,
          within: () => [first() + LAST * leg(), trigger.end + screen()],
          dwell: true,
        }),
      ];
      return () => {
        ends.forEach((end) => end());
        arrival.kill();
        aside.kill();
        trigger.kill();
        holdHeader("line-house", false);
      };
    });

    return () => {
      gone = true;
      mm.revert();
      near.disconnect();
      around.disconnect();
      ro.disconnect();
      window.clearTimeout(idle);
      window.removeEventListener("fai:intro-complete", soon);
      window.removeEventListener("scroll", onScroll);
      ScrollTrigger.removeEventListener("refresh", onRefresh);
      mouse.removeEventListener("change", onMouse);
      cancelAnimationFrame(queued);
      gsap.ticker.remove(paint);
      ride?.kill();
      story?.kill();
      stage?.destroy();
      delete section.dataset.ready;
    };
  }, []);

  return (
    <section ref={sectionRef} id="line-house" className={styles.section} aria-labelledby="line-house-title">
      <div ref={trackRef} className={styles.track}>
        <div ref={stageRef} className={styles.stage}>
          {/* Without the story (reduced motion, no script, no WebGL): the picture it ends on. */}
          <picture className={styles.still}>
            <source media="(max-aspect-ratio: 1/1)" srcSet={withBase("/images/line-house/end-tall.webp")} />
            <img src={withBase("/images/line-house/end-wide.webp")} alt={c.alt} loading="lazy" decoding="async" />
          </picture>
          <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
          <h2 id="line-house-title" className="sr-only">
            {c.title}
          </h2>
          <div className={styles.captions}>
            {c.captions.map((text) => (
              <p key={text} className={cx(styles.caption, "type-lead")} data-caption>
                {text}
              </p>
            ))}
          </div>
          <p className={cx(styles.cue, "type-label")} data-cue aria-hidden="true">
            {c.cue}
          </p>
          <div className={styles.shade} data-shade aria-hidden="true" />
          <div className={styles.end}>
            <p className={cx(styles.said, "type-lead")} data-end>
              {c.end}
            </p>
            <p className={cx(styles.credit, "type-label")} data-credit>
              {c.credit}
            </p>
          </div>
          <div className={styles.way} data-way>
            <RaceLink href={c.link.href} label={c.link.label} />
          </div>
        </div>
      </div>
    </section>
  );
}

/** The whole story, on one clock (seconds). It is only ever moved along, never played by itself. */
function tell(section: HTMLElement, stage: LineHouseStage) {
  const s = stage.state;
  const I = stage.intro;
  const q = (selector: string) => [...section.querySelectorAll<HTMLElement>(selector)];
  const captions = q("[data-caption]");
  const [end] = q("[data-end]");
  const [shade] = q("[data-shade]");
  const [cue] = q("[data-cue]");
  const [credit] = q("[data-credit]");
  const [way] = q("[data-way]");
  const link = way.querySelector("a")!;
  const tl = gsap.timeline({
    paused: true,
    defaults: { ease: "none" },
    onUpdate: () => {
      stage.invalidate();
      // The button's chevrons come in as the word did, and wait behind their start until then.
      link.toggleAttribute("data-await", tl.time() < WAY);
    },
  });

  // The word is written on a pencil guide, and the pen runs on out of it as the line.
  const { from, to } = stage.type;
  const edge = Math.min(stage.opening().to + 0.5, stage.lineEnd);
  tl.fromTo(I, { guide: 0 }, { guide: 1, duration: 0.8, ease: "power2.inOut" }, T.write);
  tl.fromTo(I, { guideInk: 1 }, { guideInk: 0, duration: 0.7, ease: "power1.inOut" }, T.write + 1.5);
  tl.fromTo(I, { word: from - 1 }, { word: to + WORD_SOFT, duration: 1.7, ease: "sine.inOut" }, T.write + 0.25);
  tl.fromTo(s, { pen: stage.lineStart }, { pen: edge, duration: 0.8, ease: "power1.out" }, T.write + 1.45);

  // The sheet draws back; the line runs to its end, swells to a wall, and the plan gathers along it.
  tl.to(s, { shot: 1, duration: 2, ease: "power2.inOut" }, T.plan);
  tl.to(s, { pen: stage.lineEnd, duration: 1.5, ease: "power1.inOut" }, T.plan + 0.1);
  tl.to(s, { swell: 1, duration: 1, ease: "power2.inOut" }, T.plan + 0.9);
  tl.to(s, { outline: 1, duration: 0.4 }, T.plan + 1.4);
  tl.to(s, { gardenPlan: 1, duration: 1.1, ease: "power1.inOut" }, T.plan + 1.2);
  tl.to(s, { housePlan: 1, duration: 1.2, ease: "power1.inOut" }, T.plan + 1.2);
  tl.to(s, { floorPlan: 1, duration: 1.1, ease: "power1.inOut" }, T.plan + 1.35);

  // The sheet is laid down flat, the word still on it, whole. Only then does anything stand up.
  tl.to(s, { shot: 2, duration: T.stand - T.lay, ease: "power2.inOut" }, T.lay);
  // The line stands up in a wave, then the walls and columns with the first floor on them, then the storey above. Now
  // the camera goes in, and the word is left behind on the sheet.
  tl.to(s, { wall: stage.lineEnd + WAVE, duration: 1.3, ease: "power1.inOut" }, T.stand - 0.1);
  tl.to(s, { garden: 1, duration: 0.9, ease: "power2.inOut" }, T.stand + 0.25);
  tl.to(s, { floor: 1, duration: 0.4, ease: "power2.inOut" }, T.stand + 0.45);
  tl.to(s, { storey1: 1, duration: 0.95, ease: "power2.inOut" }, T.stand + 0.7);
  tl.to(s, { storey2: 1, duration: 1, ease: "power2.inOut" }, T.stand + 1.5);
  tl.to(s, { shot: 3, duration: 2, ease: "power2.inOut" }, T.stand + 0.45);
  tl.to(s, { word: 0, duration: 0.2 }, T.stand + 2.45);
  // The evening sun crosses the site and gives it form, while the camera draws back to where the first picture was taken.
  tl.fromTo(s, { light: LIGHT_FROM }, { light: LIGHT_TO, duration: 1.7, ease: "power1.inOut" }, T.light);
  tl.to(s, { shot: 4, duration: 1.9, ease: "power2.inOut" }, T.light + 0.1);

  // Materials, from the ground up.
  tl.to(s, { matter: 1, duration: 2.5, ease: "sine.inOut" }, T.matter + 0.1);

  // The way down to the garden, to where the photograph was taken.
  tl.to(s, { way: 120, duration: T.word - T.down - 0.05, ease: "sine.inOut" }, T.down);

  // The camera steps back and looks up. The word it all began with comes up from behind the house, letter by letter.
  tl.to(s, { back: 1, duration: 1.8, ease: "power2.inOut" }, T.word);
  tl.to(s, { evening: 1, duration: 2.2, ease: "sine.inOut" }, T.word);
  const first = [...c.word].map((_, i) => i);
  const second = [...c.last].map((_, i) => first.length + i);
  const letter = (part: number[], i: number, a: number, b: number, at: number, duration: number, ease: string) =>
    tl.fromTo(part, { [i]: a }, { [i]: b, duration, ease, immediateRender: false }, at);
  first.forEach((i) => {
    letter(s.ink, i, 0, 1, T.word + 0.4 + i * 0.1, 0.01, "none");
    letter(s.rise, i, 0, 1, T.word + 0.4 + i * 0.1, 1.05, "power3.out");
  });
  // Then as the chevrons of "Begin a project" do: they race off to the right and vanish, the front one first, and the
  // next ones glide in from behind the start, again the front one first.
  [...first].reverse().forEach((i, n) => {
    letter(s.run, i, 0, DASH, T.race + n * 0.06, 0.42, "power3.in");
    letter(s.ink, i, 1, 0, T.race + n * 0.06 + 0.08, 0.32, "power1.in");
  });
  [...second].reverse().forEach((i, n) => {
    const at = T.race + 0.52 + n * 0.06;
    letter(s.rise, i, 0, 1, at, 0.01, "none");
    letter(s.run, i, -BEHIND, 0, at, 0.75, "expo.out");
    letter(s.ink, i, 0, 1, at, 0.42, "power1.out");
  });

  // Words. Each is wiped the way the pen goes.
  const hidden = "inset(-15% 100% -25% 0%)";
  const shown = "inset(-15% 0% -25% 0%)";
  const past = "inset(-15% 0% -25% 100%)";
  const IN = [T.write + 1.4, T.plan + 1.3, T.light - 0.75, T.light + 1.3, T.matter + 0.9];
  const GONE = [T.plan, T.lay + 0.1, T.light, T.matter, T.down];
  captions.forEach((el, i) => {
    tl.fromTo(el, { clipPath: hidden }, { clipPath: shown, duration: 0.7, ease: "power2.out" }, IN[i]);
    tl.to(el, { clipPath: past, duration: 0.4, ease: "power2.in" }, GONE[i]);
  });
  tl.fromTo(cue, { clipPath: hidden }, { clipPath: shown, duration: 0.5, ease: "power2.out" }, T.write + 1.8);
  tl.to(cue, { clipPath: past, duration: 0.3, ease: "power2.in" }, T.plan);
  tl.fromTo(credit, { clipPath: hidden }, { clipPath: shown, duration: 0.6, ease: "power2.out" }, T.down + 2.6);
  tl.fromTo(shade, { autoAlpha: 0 }, { autoAlpha: 1, duration: 1.2, ease: "sine.inOut" }, T.word + 0.4);
  tl.fromTo(end, { clipPath: hidden }, { clipPath: shown, duration: 0.7, ease: "power2.out" }, T.race + 0.6);
  tl.fromTo(way, { autoAlpha: 0, clipPath: hidden }, { autoAlpha: 1, clipPath: "inset(-60% -5% -60% -10%)", duration: 0.6, ease: "power2.out" }, WAY - 0.1);
  tl.to({}, { duration: 0.001 }, T.end - 0.001);
  tl.time(0.001).time(0);
  return tl;
}
