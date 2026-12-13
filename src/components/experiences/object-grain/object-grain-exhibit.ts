/*
 * Object & Grain — the exhibition in motion.
 *
 * One value, the timeline's time, runs through the scenes of the layout
 * (object-grain-layout.ts): a hold on each, a change between each pair. During
 * a change, every part moves in its own window of the change, so a piece
 * leaves before the next arrives and a label follows its object.
 *
 * Frames are moved and sized directly (no scaling), so a photograph is never
 * stretched: only its crop changes. A detail is lifted from its exact place on
 * the photograph (it starts as the same pixels, cut from the original at a
 * higher resolution) and settles beside the piece; the words naming it leave
 * the label's material line and follow it. Everything is reversible: scrolling
 * back puts the details back where they came from.
 */
import { gsap, ScrollTrigger } from "@/lib/gsap";

import type { Piece } from "./object-grain-content";
import {
  EXIT_SCENE,
  layout,
  roomScene,
  SCENE_COUNT,
  type FrameTarget,
  type Layout,
  type Rect,
  type Scene,
} from "./object-grain-layout";

export interface PieceElements {
  frame: HTMLElement;
  image: HTMLElement;
  /** Outlines left where the details were taken from (inside the frame). */
  marks: SVGRectElement[];
  label: HTMLElement;
  /** The label's material line; the two materials in it, and the comma between them. */
  material: HTMLElement;
  parts: HTMLElement[];
  separator: HTMLElement;
  plates: { root: HTMLElement; window: HTMLElement; caption: HTMLElement }[];
}

export interface ExhibitOptions {
  root: HTMLElement;
  track: HTMLElement;
  stage: HTMLElement;
  pieces: Piece[];
  els: PieceElements[];
  cover: HTMLElement;
  exit: HTMLElement;
  rail: HTMLElement;
  railBoxes: HTMLElement[];
  railLinks: HTMLElement[];
  /** Scroll positions of each piece, for the rail's links. */
  markers: HTMLElement[];
}

export interface Exhibit {
  dispose: () => void;
}

/* --- Timing ------------------------------------------------------------------- */

/** Time held on each kind of scene, in units of scroll (one change = 1). */
const HOLD = { cover: 0.3, room: 0.28, form: 0.36, grain: 0.75, exit: 0.6 };
const holdFor = (s: number) => {
  if (s === 0) return HOLD.cover;
  if (s === EXIT_SCENE) return HOLD.exit;
  return [HOLD.room, HOLD.form, HOLD.grain][(s - 1) % 3];
};

type Window = [number, number];
const MOVE = gsap.parseEase("power2.inOut");
const SOFT = gsap.parseEase("power1.inOut");

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Progress through a window of a change. */
const within = (u: number, [a, b]: Window) => clamp01((u - a) / (b - a));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The window of a change in which piece p's frame moves. */
const frameWindow = (from: number, p: number): Window => {
  const to = from + 1;
  if (from === 0) return p === 0 ? [0.14, 1] : [0.02 + 0.1 * (p - 1), 0.62 + 0.1 * (p - 1)];
  // Into the list: the pieces arrive before the closing words.
  if (to === EXIT_SCENE) return p === 2 ? [0.02, 0.7] : [0.06 + 0.08 * p, 0.66 + 0.06 * p];
  // Between pieces: one is put back as the next comes forward.
  if (to === roomScene(p)) return [0.3, 1];
  if (from === roomScene(p) + 2) return [0.06, 0.62];
  // The sofa's line runs under the column: it waits for the label to rise.
  if (p === 2 && from === roomScene(p)) return [0.28, 1];
  return [0, 1];
};

const labelWindow = (from: number, p: number, onA: boolean, onB: boolean): Window => {
  // Within the column, a label moves ahead of its object.
  if (onA && onB) return [0, 0.62];
  if (onB) {
    if (from + 1 === EXIT_SCENE) return [0.46 + 0.08 * p, 0.82 + 0.06 * p];
    // The first label takes the title's place in the column.
    return from === 0 ? [0.56, 1] : [0.6, 1];
  }
  return [0.2, 0.52];
};

/* --- Geometry ----------------------------------------------------------------- */

/** A frame on the stage: its box and radii, and the photograph's box within it. */
interface FrameState {
  x: number;
  y: number;
  w: number;
  h: number;
  r: [number, number, number, number];
  ix: number;
  iy: number;
  iw: number;
}

/** The photograph covers the frame, its region centred, never leaving a gap. */
const toState = (t: FrameTarget, ar: number): FrameState => {
  const { rect: f, region: R } = t;
  const iw = Math.max(f.w / R.w, (f.h / R.h) * ar);
  const ih = iw / ar;
  const ix = Math.min(f.x, Math.max(f.x + f.w - iw, f.x + f.w / 2 - (R.x + R.w / 2) * iw));
  const iy = Math.min(f.y, Math.max(f.y + f.h - ih, f.y + f.h / 2 - (R.y + R.h / 2) * ih));
  return { x: f.x, y: f.y, w: f.w, h: f.h, r: [...t.radii], ix, iy, iw };
};

const mixFrame = (a: FrameState, b: FrameState, t: number): FrameState => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  w: mix(a.w, b.w, t),
  h: mix(a.h, b.h, t),
  r: [mix(a.r[0], b.r[0], t), mix(a.r[1], b.r[1], t), mix(a.r[2], b.r[2], t), mix(a.r[3], b.r[3], t)],
  ix: mix(a.ix, b.ix, t),
  iy: mix(a.iy, b.iy, t),
  iw: mix(a.iw, b.iw, t),
});

const px = (v: number) => `${Math.round(v * 10) / 10}px`;

/* --- The exhibit -------------------------------------------------------------- */

export function createExhibit(o: ExhibitOptions): Exhibit {
  const ratios = o.pieces.map((p) => p.photo.src.width / p.photo.src.height);

  // The timeline: a hold on every scene, a change of one unit between them.
  const starts: number[] = [];
  let total = 0;
  for (let s = 0; s < SCENE_COUNT; s++) {
    starts.push(total);
    total += holdFor(s) + (s < EXIT_SCENE ? 1 : 0);
  }
  o.root.style.setProperty("--og-units", total.toFixed(3));

  let geo: Layout | undefined;
  let states: FrameState[][] = [];
  let width = 0;
  let height = 0;
  /** Per piece: where the material words sit in the label, and where their captions rest. */
  let partOffsets: { x: number; y: number }[][] = [];
  let captionRest: { x: number; y: number }[][] = [];

  const measure = () => {
    const stage = o.stage.getBoundingClientRect();
    width = stage.width;
    height = stage.height;
    const box = (el: HTMLElement): Rect => {
      const r = el.getBoundingClientRect();
      return { x: r.left - stage.left, y: r.top - stage.top, w: r.width, h: r.height };
    };
    // offset* ignore the transforms set while animating.
    const block = (el: HTMLElement): Rect => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
    // The page gutter, as the opening text is set on it.
    const g = o.cover.offsetLeft;

    geo = layout({
      W: width,
      H: height,
      g,
      pieces: o.pieces,
      labels: o.els.map((e) => ({ w: e.label.offsetWidth, h: e.label.offsetHeight, short: e.material.offsetTop })),
      rail: o.railBoxes.map(box),
      railZone: box(o.rail),
      cover: block(o.cover),
      exit: block(o.exit),
    });
    states = geo.scenes.map((scene) => scene.frames.map((f, p) => toState(f, ratios[p])));

    partOffsets = o.els.map((e) => e.parts.map((part) => ({ x: part.offsetLeft, y: part.offsetTop })));

    // The plates rest in their slots; only their windows move. A caption that
    // would run off the stage is set from the plate's right edge instead.
    o.els.forEach((e, p) =>
      e.plates.forEach((plate, d) => {
        const slot = geo!.plates[p][d];
        Object.assign(plate.root.style, { left: px(slot.x), top: px(slot.y), width: px(slot.w), height: px(slot.h) });
        const overflow = slot.x + plate.caption.offsetWidth > width - g * 0.5;
        if (overflow) plate.root.dataset.caption = "end";
        else delete plate.root.dataset.caption;
      }),
    );
    captionRest = o.els.map((e) => e.plates.map((plate) => ({ x: plate.caption.offsetLeft, y: plate.caption.offsetTop })));

    // The rail's links lead to each piece in its room.
    const travel = o.track.offsetHeight - height;
    o.markers.forEach((marker, p) => {
      const t = starts[roomScene(p)];
      marker.style.top = px((t / total) * travel);
    });
  };

  // Writes only what changed since the last frame.
  const written = new Map<object, Record<string, string>>();
  const put = (el: HTMLElement | SVGElement, prop: string, value: string) => {
    let rec = written.get(el);
    if (!rec) written.set(el, (rec = {}));
    if (rec[prop] === value) return;
    rec[prop] = value;
    if (prop.startsWith("@")) el.setAttribute(prop.slice(1), value);
    else el.style.setProperty(prop, value);
  };

  let activeShown = -2;
  const s = { time: 0 };

  const render = () => {
    if (!geo) return;
    const time = Math.min(total, Math.max(0, s.time));
    // Which scene, or which change between scenes.
    let from = SCENE_COUNT - 1;
    for (let i = 0; i < SCENE_COUNT; i++) {
      if (time < starts[i] + holdFor(i) + (i < EXIT_SCENE ? 1 : 0)) {
        from = i;
        break;
      }
    }
    const into = time - starts[from] - holdFor(from);
    const u = from < EXIT_SCENE && into > 0 ? into : 0;
    const to = u > 0 ? from + 1 : from;
    const A: Scene = geo.scenes[from];
    const B: Scene = geo.scenes[to];

    o.pieces.forEach((piece, p) => {
      const e = o.els[p];
      const ar = ratios[p];

      // The frame.
      const tf = MOVE(within(u, frameWindow(from, p)));
      const f = to === from ? states[from][p] : mixFrame(states[from][p], states[to][p], tf);
      put(e.frame, "transform", `translate3d(${px(f.x)}, ${px(f.y)}, 0)`);
      put(e.frame, "width", px(f.w));
      put(e.frame, "height", px(f.h));
      put(e.frame, "border-radius", f.r.map(px).join(" "));
      put(e.image, "transform", `translate3d(${px(f.ix - f.x)}, ${px(f.iy - f.y)}, 0)`);
      put(e.image, "width", px(f.iw));
      put(e.image, "height", px(f.iw / ar));

      // The details: lifted out with the lift, put back as it falls.
      const liftWindow: Window = B.lift[p] > A.lift[p] ? [0.2, 1] : [0, 0.46];
      const lift = to === from ? A.lift[p] : mix(A.lift[p], B.lift[p], MOVE(within(u, liftWindow)));
      const ih = f.iw / ar;
      piece.details.forEach((detail, d) => {
        const plate = e.plates[d];
        const slot = geo!.plates[p][d];
        const R = detail.region;
        const reg = { x: f.ix + R.x * f.iw, y: f.iy + R.y * ih, w: R.w * f.iw, h: R.h * ih };
        put(plate.root, "visibility", lift > 0.001 ? "visible" : "hidden");
        put(plate.window, "transform", `translate3d(${px(mix(reg.x, slot.x, lift) - slot.x)}, ${px(mix(reg.y, slot.y, lift) - slot.y)}, 0)`);
        put(plate.window, "width", px(mix(reg.w, slot.w, lift)));
        put(plate.window, "height", px(mix(reg.h, slot.h, lift)));
        put(plate.window, "opacity", clamp01(lift / 0.16).toFixed(3));
        put(plate.window, "--og-lift", lift.toFixed(3));

        // Where it was taken from.
        const mark = e.marks[d];
        put(mark, "@x", (reg.x - f.x).toFixed(1));
        put(mark, "@y", (reg.y - f.y).toFixed(1));
        put(mark, "@width", reg.w.toFixed(1));
        put(mark, "@height", reg.h.toFixed(1));
        put(mark, "opacity", clamp01((lift - 0.35) / 0.4).toFixed(3));

        // Its name leaves the label once the detail is nearly in place, and follows it.
        const tc = SOFT(clamp01((lift - 0.38) / 0.62));
        const label = labelAt(p, from, to, u, A, B);
        const start = { x: label.x + partOffsets[p][d].x, y: label.y + partOffsets[p][d].y };
        const rest = { x: slot.x + captionRest[p][d].x, y: slot.y + captionRest[p][d].y };
        put(plate.caption, "transform", `translate3d(${px((start.x - rest.x) * (1 - tc))}, ${px((start.y - rest.y) * (1 - tc))}, 0)`);
      });
      const lifted = lift > 0.001;
      for (const part of e.parts) put(part, "visibility", lifted ? "hidden" : "visible");
      put(e.separator, "opacity", clamp01(1 - lift / 0.2).toFixed(3));

      // The label. In a closing list too short for them, the material lines are
      // left out (the label is only ever set there by fading in).
      const l = labelAt(p, from, to, u, A, B);
      put(e.label, "transform", `translate3d(${px(l.x)}, ${px(l.y)}, 0)`);
      put(e.label, "opacity", l.o.toFixed(3));
      put(e.label, "visibility", l.o > 0.001 ? "visible" : "hidden");
      put(e.material, "opacity", geo!.compactExit && l.end ? "0" : "1");
    });

    // The opening and closing text, and the rail.
    const cover = to === from ? A.cover : mix(A.cover, B.cover, SOFT(within(u, [0.1, 0.56])));
    put(o.cover, "opacity", cover.toFixed(3));
    put(o.cover, "transform", `translate3d(${px((cover - 1) * width * 0.06)}, 0, 0)`);
    put(o.cover, "visibility", cover > 0.001 ? "visible" : "hidden");
    const exit = to === from ? A.exit : mix(A.exit, B.exit, SOFT(within(u, [0.62, 1])));
    put(o.exit, "opacity", exit.toFixed(3));
    put(o.exit, "transform", `translate3d(0, ${px((1 - exit) * height * 0.04)}, 0)`);
    put(o.exit, "visibility", exit > 0.001 ? "visible" : "hidden");
    const railWindow: Window = B.rail > A.rail ? [0.5, 1] : [0, 0.4];
    const rail = to === from ? A.rail : mix(A.rail, B.rail, SOFT(within(u, railWindow)));
    put(o.rail, "opacity", rail.toFixed(3));
    put(o.rail, "visibility", rail > 0.001 ? "visible" : "hidden");

    // The piece on show: drawn above the others, and marked in the rail.
    const scene = u > 0.5 ? to : from;
    const active = scene > 0 && scene < EXIT_SCENE ? Math.floor((scene - 1) / 3) : -1;
    if (active !== activeShown) {
      activeShown = active;
      o.els.forEach((e, p) => put(e.frame, "z-index", p === active ? "2" : "1"));
      o.railLinks.forEach((link, p) => {
        if (p === active) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      });
    }
  };

  /**
   * Where piece p's label is and how visible, between scenes A and B; `end`
   * when it is set in the closing list.
   */
  const labelAt = (p: number, from: number, to: number, u: number, A: Scene, B: Scene) => {
    const a = A.labels[p];
    const b = B.labels[p];
    const end = to === EXIT_SCENE;
    if (to === from) return { x: a.x, y: a.y, o: a.on ? 1 : 0, end };
    // Into the closing list, a label leaves the column: it fades there and is set again beside its piece.
    if (a.on && b.on && end) {
      const out = SOFT(within(u, [0, 0.3]));
      if (out < 1) return { x: a.x, y: a.y - out * height * 0.02, o: 1 - out, end: false };
      const back = SOFT(within(u, labelWindow(from, p, false, true)));
      return { x: b.x, y: b.y + (1 - back) * height * 0.02, o: back, end };
    }
    // A label hanging below its object keeps the object's timing, so the gap between them holds.
    const t = MOVE(within(u, a.on && b.on && geo?.hanging ? frameWindow(from, p) : labelWindow(from, p, a.on, b.on)));
    if (a.on && b.on) return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), o: 1, end: false };
    // Arriving or leaving with its frame: a short way along the frame's path.
    const fa = states[from][p];
    const fb = states[to][p];
    const dx = fb.x + fb.w / 2 - (fa.x + fa.w / 2);
    const dy = fb.y + fb.h / 2 - (fa.y + fa.h / 2);
    const n = Math.hypot(dx, dy) || 1;
    const reach = Math.min(width, height) * 0.06;
    if (b.on) return { x: b.x - (dx / n) * reach * (1 - t), y: b.y - (dy / n) * reach * (1 - t), o: t, end };
    if (a.on) return { x: a.x + (dx / n) * reach * t, y: a.y + (dy / n) * reach * t, o: 1 - t, end: false };
    return { x: a.x, y: a.y, o: 0, end: false };
  };

  const tween = gsap.to(s, { time: total, duration: total, ease: "none", paused: true, onUpdate: render });
  const trigger = ScrollTrigger.create({
    trigger: o.track,
    start: "top top",
    end: "bottom bottom",
    animation: tween,
    scrub: 0.5,
    onRefresh: () => {
      measure();
      render();
    },
  });

  measure();
  render();

  return {
    dispose: () => {
      trigger.kill();
      tween.kill();
      o.root.style.removeProperty("--og-units");
      // Remove only what was set here (the images keep their own inline styles).
      for (const [el, rec] of written) {
        for (const prop of Object.keys(rec)) {
          if (prop.startsWith("@")) (el as Element).removeAttribute(prop.slice(1));
          else (el as HTMLElement).style.removeProperty(prop);
        }
      }
      for (const e of o.els) {
        for (const plate of e.plates) {
          for (const prop of ["left", "top", "width", "height"]) plate.root.style.removeProperty(prop);
          delete plate.root.dataset.caption;
        }
      }
      for (const marker of o.markers) marker.style.removeProperty("top");
      for (const link of o.railLinks) link.removeAttribute("aria-current");
    },
  };
}
