"use client";

import { useEffect, useRef } from "react";

import { ArrowLink } from "@/components/ui/ArrowLink";
import { withBase } from "@/lib/base-path";
import { cx } from "@/lib/cx";
import { gsap, REDUCED_MOTION, ScrollTrigger } from "@/lib/gsap";
import { holdHeader as setHeaderHold, restRule, settleScroll } from "@/lib/scroll-settle";

import type { LineMotionScene, MotionState } from "./line-motion-scene";
import { lineMotion as c } from "./line-motion-content";
import { coneGeometry, LineKeyPlan } from "./LineKeyPlan";
import styles from "./LineToPlaceMotion.module.css";

const BASE = withBase("/lab/line-to-place/two-storey/");
const TEXTURES = withBase("/lab/line-to-place/textures/");

type Cam = Pick<MotionState, "tx" | "ty" | "tz" | "az" | "el" | "fov" | "fitW" | "fitH" | "sx" | "sy" | "rise">;
type Shot = "open" | "plan" | "stand" | "form" | "place";

/*
 * The camera's five positions. Between them it never cuts: the plan tilts into
 * a view while its field of view opens (a dolly zoom, from a drawing's parallel
 * projection to a point of view), settles as the light passes, then comes down
 * to the ground as matter rises out of it, ending on a level view (its front
 * raised, so the verticals stay upright). Portrait screens turn the sheet a
 * quarter (east up), so the line runs up the page and, once standing, recedes
 * into it.
 */
const CAMERA: Record<"landscape" | "portrait", Record<Shot, Cam>> = {
  landscape: {
    open: { tx: 2.5, ty: 0, tz: -2.0, az: 0, el: 90, fov: 1, fitW: 30, fitH: 15, sx: -0.06, sy: 0, rise: 0 },
    plan: { tx: 31, ty: 0, tz: 9.5, az: 0, el: 90, fov: 1, fitW: 64, fitH: 31, sx: 0, sy: 0.04, rise: 0 },
    stand: { tx: 31, ty: 3, tz: 7, az: 14, el: 30, fov: 24, fitW: 64, fitH: 31, sx: 0, sy: 0.05, rise: 0 },
    form: { tx: 31.5, ty: 3.6, tz: 7, az: 8, el: 19, fov: 27, fitW: 60, fitH: 29, sx: 0, sy: 0.05, rise: 0 },
    place: { tx: 34, ty: 2.4, tz: 12, az: -30, el: 0, fov: 60, fitW: 26, fitH: 14, sx: 0, sy: 0, rise: 0.12 },
  },
  portrait: {
    open: { tx: 0.6, ty: 0, tz: -2.2, az: 90, el: 90, fov: 1, fitW: 9.5, fitH: 18, sx: 0, sy: 0.02, rise: 0 },
    plan: { tx: 37, ty: 0, tz: 10, az: 90, el: 90, fov: 1, fitW: 28, fitH: 64, sx: 0, sy: 0, rise: 0 },
    stand: { tx: 33, ty: 2, tz: 8, az: 62, el: 34, fov: 26, fitW: 46, fitH: 70, sx: 0, sy: 0.07, rise: 0 },
    form: { tx: 34, ty: 3, tz: 8, az: 50, el: 24, fov: 28, fitW: 44, fitH: 62, sx: 0, sy: 0.05, rise: 0 },
    // On the photograph's axis, 11.3 m out: from a phone (about 9:19.5) the camera already stands at its station.
    place: { tx: 35.37, ty: 2.4, tz: 14.37, az: -30, el: 0, fov: 75, fitW: 8, fitH: 17, sx: 0, sy: 0, rise: 0 },
  },
};

/*
 * The score, in units of one screen of scroll (100svh): six chapters build the
 * house, one closes it. Each chapter plays early in its screen and comes to rest
 * before the next; wherever the scroll stops between rests, it settles on to the
 * next one in the direction it was going (or back, if it had only just left), so
 * every event the scroll starts completes. From the drawn frame on, the house is
 * built slowly, a screen for each step: light, then matter, then the way down to it.
 *
 *   0–1  the line: drawn out of the word, it swells into stone, and the plan draws itself
 *   1–2  the drawing stands up: the line in a wave, the floor, the frame storey by storey
 *   2–3  light gives it form
 *   3–4  matter rises out of the ground
 *   4–5  the camera comes down to the house, to where the photograph was taken from
 *   5–6  the place: the photograph develops over the live model, and the last word
 *   6–   the close: the photograph is gathered between two lines, under its headline
 */
const RESTS = [0, 1, 2, 3, 4, 5, 6, 7.3];
const END = RESTS[RESTS.length - 1];
/** Each caption is written between two rests and holds through the next, so every rest reads whole; the place itself is left uncaptioned. */
const CAPTION_AT = [0, 0.3, 1.3, 2.08, 3.08];
const CAPTION_OUT = [0.2, 1.2, 2.0, 3.0, 4.0];
const NOTE_IN = [0.64, 0.72, 0.8];
const NOTE_OUT = [1.76, 1.72, 1.8];
const OPEN_PEN = 17;
/** Chapters III–V: light, matter, and the way down to the station. */
const LIGHT_AT = 2.0;
const MATTER_AT = 3.0;
const STATION_AT = 4.0;
/** Chapter VI: the page gives way (from PLACE_AT) and the photograph develops (from PHOTO_AT). */
const PLACE_AT = 5.0;
const PHOTO_AT = 5.12;
const PHOTO_DUR = 0.62;
const FINALE_AT = 5.6;
const CLOSE_AT = 6.0;
/** How far into a chapter the scroll must go before it settles on into it (otherwise back). */
const COMMIT = 0.1;
/** Where the house stands in the photograph's frame (fraction of its height): the band is centred on it. */
const BAND_FOCUS = { landscape: 0.47, portrait: 0.5 };

/* The opening (seconds when it plays by itself): the guide ruled, the word drawn (metres a
   second) and the line run out of it. Arriving by scroll, it is written by the scroll. */
const GUIDE_DUR = 1.0;
const WORD_AT = 0.35;
const WORD_PACE = 7;
const STROKE_PACE = 12;
/* Played by itself, a little quicker. */
const PLAY_SPEED = 1.3;

/*
 * On the homepage the study is reached from the chapter above, by scroll. The sheet comes up
 * blank, the same page as the chapter it follows; the pencil guide is ruled across it as it
 * arrives, and once it holds the screen the scroll writes the word and runs the line out of it,
 * over this much more scroll (screens, before the score's first rest; .track adds it, as --lead).
 */
const LEAD_HOME = 0.7;
/** Where the arrival starts writing: the sheet's top this far down the screen. */
const WRITE_FROM = "top 42%";

export type LineToPlaceVariant = "study" | "home";

/*
 * Line to Place, the motion study: from a line to a place.
 *
 * It opens on the word "Line" written on the site, on a pencil guide ruled
 * across the sheet, in outline and flooded with poché, by a pen which runs on
 * out of it as the line that becomes the house's line of stone. Arriving by
 * scroll, the word is written as the sheet comes up; opened on it, it is
 * written by itself. Then a pinned stage, scrubbed by the scroll: one state
 * object drives the house (the stroke, the plan, the line's wave, the floor,
 * the frame's two storeys, the light, matter), the camera and the photograph of
 * the place; the captions, the notes pinned to the model and the last word share
 * its timeline. It closes with the photograph gathered into a band between two
 * ruled lines, under "A place held between the lines.", beside the plan it was
 * taken from, drawn by the same pen, and the way on to Architecture.
 */
export function LineToPlaceMotion({ variant = "study" }: { variant?: LineToPlaceVariant }) {
  const home = variant === "home";
  const rootRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const track = trackRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!root || !track || !stage || !canvas) return;
    let disposed = false;
    let scene: LineMotionScene | undefined;
    let mm: gsap.MatchMedia | undefined;
    let bandObserver: ResizeObserver | undefined;
    let onFrame = () => {};

    // Development aid: ?embed puts a stand-in for the chapter before this one above it (as on the homepage).
    let embed: HTMLElement | undefined;
    if (!home && process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).has("embed")) {
      embed = document.createElement("div");
      embed.className = cx(styles.embed, "type-label");
      embed.textContent = "The chapter before (preview stand-in)";
      root.before(embed);
    }

    const boot = async () => {
      try {
        const { createLineMotion } = await import("./line-motion-scene");
        await document.fonts?.ready;
        if (disposed) return;
        const typeFamily = getComputedStyle(document.documentElement).getPropertyValue("--font-ivar").trim() || "serif";
        const noteEls = [...root.querySelectorAll<HTMLElement>("[data-note]")];
        const created = await createLineMotion({
          canvas,
          base: BASE,
          textures: TEXTURES,
          typeFamily,
          word: c.word,
          notes: c.notes.map((n, i) => ({ el: noteEls[i], at: n.at, group: n.group, side: n.side, portrait: n.portrait || undefined })),
          onFrame: () => onFrame(),
        });
        if (disposed) {
          created.dispose();
          return;
        }
        scene = created;
        const band = root.querySelector<HTMLElement>("[data-band]");
        if (band) {
          const fit = () => fitBand(root, canvas.parentElement ?? stage, band);
          bandObserver = new ResizeObserver(fit);
          bandObserver.observe(stage);
          bandObserver.observe(band);
          fit();
        }
        const choreo = choreograph(root, track, stage, created, { lead: home ? LEAD_HOME : 0, holdHeader: home });
        mm = choreo.mm;
        onFrame = choreo.onFrame;
        root.dataset.ready = "";
      } catch (error) {
        root.dataset.fallback = "";
        console.warn("[FAI] Line to Place needs WebGL; the study stays as text.", error);
      }
    };

    // Built as it nears the screen; on the homepage also once the page is idle after its opening,
    // so the house is ready before the reader arrives (and the cover's first moments are left alone).
    let booted = false;
    let idleTimer = 0;
    let idleId = 0;
    const start = () => {
      if (booted || disposed) return;
      booted = true;
      near.disconnect();
      void boot();
    };
    const near = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && start(), { rootMargin: "150% 0px" });
    near.observe(root);
    const html = document.documentElement;
    const whenIdle = () => {
      if (idleTimer || booted || html.dataset.intro === "pending" || html.dataset.intro === "running") return;
      idleTimer = window.setTimeout(() => {
        if (window.requestIdleCallback) idleId = window.requestIdleCallback(start, { timeout: 4000 });
        else start();
      }, 1200);
    };
    if (home) {
      window.addEventListener("fai:intro-complete", whenIdle);
      if (document.readyState === "complete") whenIdle();
      else window.addEventListener("load", whenIdle, { once: true });
    }

    return () => {
      disposed = true;
      near.disconnect();
      window.clearTimeout(idleTimer);
      if (idleId) window.cancelIdleCallback?.(idleId);
      window.removeEventListener("fai:intro-complete", whenIdle);
      window.removeEventListener("load", whenIdle);
      embed?.remove();
      bandObserver?.disconnect();
      mm?.revert();
      scene?.dispose();
    };
  }, [home]);

  const Title = home ? "h2" : "h1";
  return (
    <section
      ref={rootRef}
      id={home ? "line-house" : undefined}
      className={styles.ltm}
      data-variant={variant}
      aria-labelledby="ltm-title"
    >
      <div ref={trackRef} className={styles.track}>
        <div ref={stageRef} className={styles.stage}>
          <div className={styles.view}>
            <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
          </div>
          <div className={styles.band} data-band aria-hidden="true" />
          <span className={cx(styles.rule, styles.ruleTop)} aria-hidden="true">
            <span data-rule />
          </span>
          <span className={cx(styles.rule, styles.ruleBottom)} aria-hidden="true">
            <span data-rule />
          </span>
          <div className={styles.notes} aria-hidden="true">
            {c.notes.map((n) => (
              <span key={n.text} className={styles.note} data-note data-side={n.side} data-portrait-hidden={n.portrait === false ? "" : undefined}>
                <span className="type-label">{n.text}</span>
              </span>
            ))}
          </div>
          {/* The study's own frame; on the homepage the page around it is the frame. */}
          {!home && (
            <header className={styles.head}>
              <p className={cx(styles.label, "type-label")}>{c.label}</p>
              <p className={cx(styles.study, "type-label")}>{c.study}</p>
            </header>
          )}
          <Title id="ltm-title" className="sr-only">
            {c.title}
          </Title>
          <ol className={styles.captions} data-captions>
            {c.captions.map((k) => (
              <li key={k.index} className={styles.caption} data-caption>
                <span className={cx(styles.captionIndex, "type-index")} aria-hidden="true">
                  {k.index}.
                </span>
                <p className={cx(styles.captionText, "type-lead")}>{k.text}</p>
              </li>
            ))}
          </ol>
          <p className={cx(styles.cue, "type-label")} data-cue aria-hidden="true">
            <span className={styles.cueText} data-cue-text>
              {c.cue}
            </span>
          </p>
          <div className={styles.finale} aria-hidden="true">
            <p className={cx(styles.place, "type-display-xl")} data-finale>
              {c.finale.word}
            </p>
          </div>
          <div className={styles.close}>
            <h2 className={cx(styles.headline, "type-display-l")}>
              <span className={styles.headLine} data-head>
                {c.close.headline[0]}
              </span>{" "}
              <span className={cx(styles.headLine, styles.headIndent)} data-head>
                {c.close.headline[1]}
              </span>
            </h2>
            <div className={styles.foot}>
              <figure className={styles.plan}>
                <LineKeyPlan label={c.close.planAlt} scale={c.close.scale} />
                <figcaption className={cx(styles.planCaption, "type-label")} data-plan-fade>
                  {c.close.plan}
                </figcaption>
              </figure>
              <p className={cx(styles.closeCredit, "type-label")} data-out>
                {c.close.credit}
              </p>
              <div className={styles.cta} data-cta>
                {/* On the homepage, Architecture is the next chapter down the same page. */}
                <ArrowLink href={home ? "#architecture" : c.close.link.href}>{c.close.link.label}</ArrowLink>
              </div>
            </div>
          </div>
        </div>
      </div>
      {/* Without scripts, the words alone. */}
      <noscript>
        <style>{`.${styles.ltm} .${styles.caption}, .${styles.ltm} .${styles.cue} { visibility: visible !important; }`}</style>
      </noscript>
    </section>
  );
}

/**
 * Where the photograph comes to rest: the view is scaled to the band's width
 * (the page's margins) about the house, moved to the band and clipped to its
 * height, so the photograph's top and bottom lie on the two lines. Written as
 * CSS variables the stylesheet multiplies by the close's progress (--hold).
 */
function fitBand(root: HTMLElement, view: HTMLElement, band: HTMLElement) {
  // Layout boxes (offsets, unaffected by the view's own transform), both within the stage.
  const W = view.clientWidth;
  const H = view.clientHeight;
  if (!W || !H || !band.offsetHeight) return;
  const portrait = W / H <= 0.9;
  const k = band.offsetWidth / W;
  const F = H * BAND_FOCUS[portrait ? "portrait" : "landscape"];
  const B0 = band.offsetTop - view.offsetTop;
  const B1 = B0 + band.offsetHeight;
  const half = (B1 - B0) / 2 / k;
  const px = (v: number) => `${v.toFixed(2)}px`;
  root.style.setProperty("--b-h", px(H));
  root.style.setProperty("--b-f", px(F));
  root.style.setProperty("--b-ty", px((B0 + B1) / 2 - F));
  root.style.setProperty("--b-y0", px(Math.max(0, F - half)));
  root.style.setProperty("--b-yb", px(Math.max(0, H - F - half)));
  root.style.setProperty("--b-s", k.toFixed(5));
}

/** Every value of the opening at rest: written, the guide erased. */
function restIntro(scene: LineMotionScene) {
  Object.assign(scene.intro, { pen: Infinity, word: Infinity, guide: 1, guideAlpha: 0 });
}

/**
 * The opening, from a blank sheet: a pencil guide ruled across it, as for
 * lettering; the word drawn on it, each letter in outline and then solid; and
 * the pen runs on out of it as the line, over its guide. The guide is erased
 * and the study's own words arrive. Paused: the page plays it, or the scroll
 * writes it.
 */
function buildIntro(scene: LineMotionScene, reveal: Element[]) {
  const I = scene.intro;
  const T = scene.type;
  // The pen starts a little before the first glyph (whose origin may lie left of its ink).
  const wordFrom = T.wordStart - 1;
  const wordRun = T.wordEnd + scene.wordSoft - wordFrom;
  const wordDur = wordRun / WORD_PACE;
  // The line leaves the word as its pen passes the last letter (sine.inOut, inverted).
  const strokeAt = WORD_AT + (wordDur * Math.acos(1 - (2 * (T.wordEnd - wordFrom)) / wordRun)) / Math.PI;
  const strokeTo = scene.span().to + 0.5;
  const strokeDur = (strokeTo - scene.lineStart) / STROKE_PACE;
  const end = strokeAt + 0.7 + 0.2 * (reveal.length - 1) + 0.6;
  // Every value is a function of the opening's time (so it scrubs, reverses and refreshes exactly).
  const [rule, write, draw, open] = ["power2.inOut", "power1.inOut", "sine.inOut", "power2.out"].map((e) => gsap.parseEase(e));
  const part = (t: number, at: number, dur: number) => Math.min(1, Math.max(0, (t - at) / dur));
  const apply = (t: number) => {
    I.guide = rule(part(t, 0, GUIDE_DUR));
    I.guideAlpha = 1 - write(part(t, strokeAt + 0.5, 0.8));
    I.word = wordFrom + (T.wordEnd + scene.wordSoft - wordFrom) * draw(part(t, WORD_AT, wordDur));
    const run = part(t, strokeAt, strokeDur);
    I.pen = run < 1 ? scene.lineStart + (strokeTo - scene.lineStart) * run : Infinity;
    reveal.forEach((el, i) => {
      const k = open(part(t, strokeAt + 0.7 + 0.2 * i, 0.6));
      (el as HTMLElement).style.clipPath = `inset(-20% ${(100 * (1 - k)).toFixed(2)}% -20% 0%)`;
    });
    scene.invalidate();
  };
  const tl: gsap.core.Timeline = gsap.timeline({ paused: true, onUpdate: () => apply(tl.time()) });
  tl.to({}, { duration: end });
  apply(0);
  return tl;
}

/** Between the rests, the usual rule (the shared settle, @/lib/scroll-settle). */
const restAt = restRule(RESTS, COMMIT);

/**
 * Where the scroll settles from `t` (score time), going in `direction`: the next rest, or back to
 * the last one. Before the first rest (t < 0, the homepage's lead, where the opening is written):
 * going on, it finishes the writing; going back, it lets the page go, unless it had only just left.
 * Null: no settle.
 */
function settleFrom(t: number, direction: number, lead: number): number | null {
  if (t < 0) return direction >= 0 || t > -COMMIT * lead ? 0 : null;
  return restAt(t, direction);
}

/**
 * Builds the scrubbed timeline (rebuilt when the orientation or the motion preference changes).
 * `lead`: screens of scroll before the first rest, pinned, in which the opening is written (the
 * homepage); `holdHeader`: the site's header steps aside while the stage holds the screen.
 */
function choreograph(
  root: HTMLElement,
  track: HTMLElement,
  stage: HTMLElement,
  scene: LineMotionScene,
  { lead, holdHeader }: { lead: number; holdHeader: boolean },
) {
  const st = scene.state;
  // The lead in pixels: the pinned scroll is (END + lead) screens long, the stage one screen.
  const leadPx = () => (lead ? (lead / (END + lead)) * Math.max(0, track.offsetHeight - stage.offsetHeight) : 0);
  const q = <T extends Element = HTMLElement>(selector: string) => [...root.querySelectorAll<T>(selector)];
  const captions = q("[data-caption]");
  const notes = q("[data-note]");
  const finale = q("[data-finale]");
  const cue = root.querySelector<HTMLElement>("[data-cue]");
  const reveal = q("[data-captions], [data-cue-text]");
  const rules = q("[data-rule]");
  const heads = q("[data-head]");
  const planWall = q<SVGPathElement>("[data-plan-wall]");
  const planLines = q<SVGGeometryElement>("[data-plan-line]");
  const planFades = q<Element>("[data-plan-fade]");
  const cone = root.querySelector<SVGPathElement>("[data-plan-cone]");
  const station = root.querySelector<SVGCircleElement>("[data-plan-station]");
  const outs = q("[data-out]");
  const cta = root.querySelector<HTMLElement>("[data-cta]");
  // The viewpoint in the plan follows the camera (so it matches the photograph on every screen).
  const view = { k: 0, d: "" };
  let pendingIntro: gsap.core.Timeline | undefined;
  const onFrame = () => {
    if (pendingIntro) {
      const intro = pendingIntro;
      pendingIntro = undefined;
      requestAnimationFrame(() => intro.play());
    }
    if (!cone || !station) return;
    const d = view.k > 0 ? coneGeometry(scene.view, 12 * view.k) : "";
    if (d === view.d) return;
    view.d = d;
    if (!d) return cone.removeAttribute("d");
    cone.setAttribute("d", d);
    station.setAttribute("cx", scene.view.x.toFixed(2));
    station.setAttribute("cy", scene.view.z.toFixed(2));
  };
  let introPlayed = false;
  const params = new URLSearchParams(window.location.search);
  const dev = process.env.NODE_ENV !== "production";
  // Development aids: ?p=0.42 holds the study at one moment (no scrolling);
  // ?place=az,el,fov,fitW,fitH,tx,ty,tz,sx,sy,rise tries another last view.
  const hold = dev ? params.get("p") : null;
  const placeTry = dev ? params.get("place")?.split(",").map(Number) : undefined;
  const mm = gsap.matchMedia();

  // `always` keeps the handler running when neither portrait nor reduced motion applies.
  mm.add({ always: "all", portrait: "(max-aspect-ratio: 9/10)", reduce: REDUCED_MOTION }, (ctx) => {
    const { portrait, reduce } = ctx.conditions as { portrait: boolean; reduce: boolean };
    const cam = CAMERA[portrait ? "portrait" : "landscape"];
    const place = { ...cam.place };
    if (placeTry) {
      (["az", "el", "fov", "fitW", "fitH", "tx", "ty", "tz", "sx", "sy", "rise"] as const).forEach((k, i) => {
        if (Number.isFinite(placeTry[i])) place[k] = placeTry[i];
      });
    }
    Object.assign(st, cam.open, {
      pen: OPEN_PEN,
      swell: 0,
      outline: 0,
      floorPlan: 0,
      roofPlan: 0,
      wall: -scene.wave,
      floor: 0,
      storey1: 0,
      storey2: 0,
      light: -30,
      matter: scene.matterFrom,
      air: 0,
      lock: 0,
      photo: 0,
    });

    const tl = gsap.timeline({ paused: true, defaults: { ease: "none" }, onUpdate: scene.invalidate });

    // I. The line: drawn out of the word while the sheet pulls back to show all of it; it swells
    // into stone and the plan draws itself around it (the floor, then the frame).
    tl.to(st, { ...cam.plan, duration: 0.62, ease: "power2.inOut" }, 0);
    tl.to(st, { pen: scene.lineEnd, duration: 0.6, ease: "power1.inOut" }, 0);
    tl.to(st, { swell: 1, duration: 0.36, ease: "power2.inOut" }, 0.3);
    tl.to(st, { outline: 1, duration: 0.16 }, 0.5);
    tl.to(st, { floorPlan: 1, duration: 0.3, ease: "power1.inOut" }, 0.55);
    tl.to(st, { roofPlan: 1, duration: 0.3, ease: "power1.inOut" }, 0.63);
    // II. The sheet tilts into a view while the drawing stands up: the line in a wave, the floor,
    // then the frame storey by storey (the first floor lifted on the columns, then the roof).
    tl.to(st, { el: cam.stand.el, duration: 0.7, ease: "power2.inOut" }, 1.0);
    tl.to(st, { fov: cam.stand.fov, duration: 0.72, ease: "power2.in" }, 1.02);
    tl.to(st, { az: cam.stand.az, duration: 0.72, ease: "power1.inOut" }, 1.04);
    const { tx, ty, tz, fitW, fitH, sx, sy } = cam.stand;
    tl.to(st, { tx, ty, tz, fitW, fitH, sx, sy, duration: 0.76, ease: "power2.inOut" }, 1.04);
    tl.to(st, { wall: scene.lineEnd + scene.wave, duration: 0.44, ease: "power1.inOut" }, 1.08);
    tl.to(st, { floor: 1, duration: 0.16, ease: "power2.inOut" }, 1.3);
    tl.to(st, { storey1: 1, duration: 0.24, ease: "power2.inOut" }, 1.38);
    tl.to(st, { storey2: 1, duration: 0.28, ease: "power2.inOut" }, 1.6);
    // III. Light travels along the line, slowly, as the camera settles to see the form.
    tl.to(st, { light: 74, duration: 0.68, ease: "power1.inOut" }, LIGHT_AT);
    tl.to(st, { ...cam.form, duration: 0.7, ease: "power1.inOut" }, LIGHT_AT);
    // IV. Matter rises out of the ground, the camera holding still to watch it.
    tl.to(st, { matter: scene.matterTo, duration: 0.74, ease: "power1.inOut" }, MATTER_AT);
    // V. The camera comes down to meet the house, at the photograph's station; the air arrives.
    tl.to(st, { ...place, duration: 0.72, ease: "power1.inOut" }, STATION_AT);
    tl.to(st, { air: 1, duration: 0.64, ease: "power1.inOut" }, STATION_AT + 0.06);
    // VI. The model becomes the place: the photograph of it, from the same station, develops
    // over it (the air first, then the land from the house's far end to the viewer's feet). The
    // labels lose their piece of the page while the sky is still the page, and the small type
    // darkens as the sky arrives, so it stays legible over the photograph.
    tl.to(st, { lock: 1, duration: PHOTO_AT - PLACE_AT, ease: "power1.inOut" }, PLACE_AT);
    tl.to(st, { photo: 1, duration: PHOTO_DUR }, PHOTO_AT);
    tl.fromTo(root, { "--page": 1 }, { "--page": 0, duration: PHOTO_AT - PLACE_AT }, PLACE_AT);
    tl.fromTo(root, { "--over": 0 }, { "--over": 1, duration: 0.2, ease: "power1.inOut" }, PHOTO_AT + 0.06);

    // Captions change with a wipe that runs the way the pen does.
    gsap.set(captions, { clipPath: "inset(0% 0% 0% 0%)" });
    captions.forEach((el, i) => {
      if (i > 0) tl.fromTo(el, { clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.14, ease: "power2.out" }, CAPTION_AT[i]);
      tl.to(el, { clipPath: "inset(0% 0% 0% 100%)", duration: 0.1, ease: "power2.in" }, CAPTION_OUT[i]);
    });
    // Notes are drawn with the plan, ride up with their part of the house, and leave before the light.
    notes.forEach((el, i) => {
      tl.fromTo(el, { "--r": 0, opacity: 1 }, { "--r": 1, duration: 0.16, ease: "power2.out" }, NOTE_IN[i]);
      tl.to(el, { opacity: 0, duration: 0.12 }, NOTE_OUT[i]);
    });
    if (cue) {
      gsap.set(cue, { clipPath: "inset(0% 0% 0% 0%)" });
      tl.to(cue, { clipPath: "inset(0% 0% 0% 100%)", duration: 0.08 }, 0.02);
    }
    // The last word answers the first, written the way the line was drawn.
    finale.forEach((el, i) => {
      tl.fromTo(el, { clipPath: "inset(-10% 100% -20% 0%)" }, { clipPath: "inset(-10% 0% -20% 0%)", duration: i ? 0.14 : 0.22, ease: "power2.out" }, FINALE_AT + i * 0.1);
      tl.to(el, { clipPath: "inset(-10% 0% -20% 100%)", duration: 0.12, ease: "power2.in" }, CLOSE_AT + 0.02 + i * 0.03);
    });

    // VII. The close. The page returns from above and below and gathers the photograph into a band,
    // to the page's margins, its top and bottom held by two lines ruled across the page as they
    // close; the small type returns to ink on the page. The headline is written above it, the same
    // pen draws the plan it was taken from (the line first, then the rest, then the viewpoint), and
    // the credit and the way on are set beneath. While the close rests, the photograph drifts.
    tl.fromTo(root, { "--hold": 0 }, { "--hold": 1, duration: 0.46, ease: "power3.inOut" }, CLOSE_AT + 0.04);
    tl.to(root, { "--over": 0, duration: 0.2, ease: "power1.inOut" }, CLOSE_AT + 0.06);
    // Not rendered ahead of time: its "from" would set the page to 0 from the start, taking the
    // labels' and captions' piece of the page away before the photograph has come.
    tl.fromTo(root, { "--page": 0 }, { "--page": 1, duration: 0.2, immediateRender: false }, CLOSE_AT + 0.06);
    tl.fromTo(rules, { scaleX: 0 }, { scaleX: 1, duration: 0.4, ease: "power2.inOut", stagger: 0.04 }, CLOSE_AT + 0.04);
    heads.forEach((el, i) => {
      tl.fromTo(el, { clipPath: "inset(-10% 100% -25% 0%)" }, { clipPath: "inset(-10% 0% -25% 0%)", duration: 0.26, ease: "power2.out" }, CLOSE_AT + 0.34 + i * 0.12);
    });
    if (planWall.length) tl.fromTo(planWall, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.18, ease: "power1.inOut" }, CLOSE_AT + 0.42);
    tl.fromTo(planLines, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.14, stagger: 0.04 }, CLOSE_AT + 0.54);
    tl.fromTo(planFades, { opacity: 0 }, { opacity: 1, duration: 0.12, stagger: 0.025 }, CLOSE_AT + 0.56);
    tl.fromTo(view, { k: 0 }, { k: 1, duration: 0.16, ease: "power2.out", onUpdate: scene.invalidate }, CLOSE_AT + 0.74);
    if (station) tl.fromTo(station, { opacity: 0 }, { opacity: 1, duration: 0.06 }, CLOSE_AT + 0.74);
    tl.fromTo(outs, { clipPath: "inset(-20% 100% -20% 0%)" }, { clipPath: "inset(-20% 0% -20% 0%)", duration: 0.2, ease: "power2.out" }, CLOSE_AT + 0.6);
    if (cta) tl.fromTo(cta, { autoAlpha: 0, clipPath: "inset(-40% 100% -40% 0%)" }, { autoAlpha: 1, clipPath: "inset(-40% 0% -40% 0%)", duration: 0.22, ease: "power2.out" }, CLOSE_AT + 0.68);
    tl.fromTo(root, { "--drift": 0 }, { "--drift": 1, duration: END - CLOSE_AT - 0.4 }, CLOSE_AT + 0.4);
    tl.to({}, { duration: 0.001 }, END - 0.001);

    if (reduce || hold !== null) {
      // Reduced motion: the finished composition and every caption, still.
      tl.progress(reduce ? 1 : Math.min(1, Math.max(0, Number(hold) || 0)));
      if (reduce) root.dataset.static = "";
      restIntro(scene);
      scene.invalidate();
      // Development aid: window.__ltmSeek(progress) for frame-by-frame review.
      const devWindow = window as unknown as { __ltmSeek?: (p: number) => void };
      if (hold !== null)
        devWindow.__ltmSeek = (p) => {
          tl.progress(p);
        };
      return () => {
        delete root.dataset.static;
        delete devWindow.__ltmSeek;
        tl.kill();
      };
    }

    // The opening. Arriving by scroll (landscape), the scroll writes it as the sheet comes up,
    // finishing as it settles. Otherwise (opened on it, or portrait, whose line starts at the
    // sheet's foot) it plays by itself once the sheet has settled; once only.
    const intro = buildIntro(scene, reveal);
    let playing = false;
    let arrival: ScrollTrigger | undefined;
    // The score starts after the lead (the stage pinned for it already).
    const scoreStart = lead ? () => `top+=${leadPx().toFixed(1)} top` : "top top";
    const trigger = ScrollTrigger.create({
      trigger: track,
      start: scoreStart,
      end: "bottom bottom",
      scrub: 0.5,
      animation: tl,
      onUpdate: (self) => {
        // Scrolling on while the opening plays by itself hurries it to its end.
        if (playing && self.progress > 0.0005) intro.timeScale(PLAY_SPEED * 6);
      },
    });
    const span = () => trigger.end - trigger.start;
    const stopSettling = settleScroll({
      trigger,
      range: () => [trigger.start - leadPx(), trigger.end],
      // Score time (negative in the lead: it is scrolled at the score's own rate).
      toScore: (y) => ((y - trigger.start) / span()) * END,
      toScroll: (t) => trigger.start + (t / END) * span(),
      target: (t, dir) => settleFrom(t, dir, lead),
    });
    // The site's header steps aside while the stage holds the screen.
    const headerHold = holdHeader
      ? ScrollTrigger.create({
          trigger: track,
          start: "top top",
          end: "bottom bottom",
          onToggle: (self) => setHeaderHold("line-house", self.isActive),
        })
      : undefined;
    const write = () => {
      arrival = lead
        ? ScrollTrigger.create({ trigger: track, start: WRITE_FROM, end: scoreStart, scrub: 0.8, animation: intro })
        : ScrollTrigger.create({ trigger: track, start: "top 70%", end: "top top", scrub: 0.8, animation: intro });
    };
    const play = () => {
      if (introPlayed) return;
      introPlayed = playing = true;
      intro.timeScale(PLAY_SPEED).eventCallback("onComplete", () => {
        playing = false;
        write();
      });
      // Started once the stage has drawn a frame (the page starts it), so a slow first frame skips nothing.
      pendingIntro = intro;
    };
    const arriving = track.getBoundingClientRect().top > 1;
    if (params.get("intro") === "0" || introPlayed || trigger.progress > 0.002) {
      intro.progress(1);
      write();
    } else if (lead) {
      // The homepage: always written by the scroll (the stage holds still for it, in every orientation).
      write();
    } else if (arriving && !portrait) {
      write();
    } else if (arriving) {
      arrival = ScrollTrigger.create({ trigger: track, start: "top 2%", once: true, onEnter: play });
    } else {
      play();
    }
    // Development aids: window.__ltmIntro (the opening) and __ltmTrigger (the scroll), for review.
    if (dev) Object.assign(window, { __ltmIntro: intro, __ltmTrigger: trigger });
    scene.invalidate();
    return () => {
      intro.kill();
      arrival?.kill();
      pendingIntro = undefined;
      restIntro(scene);
      gsap.set(reveal, { clearProps: "clipPath" });
      stopSettling();
      headerHold?.kill();
      if (holdHeader) setHeaderHold("line-house", false);
      trigger.kill();
      tl.kill();
    };
  });

  return { mm, onFrame };
}
