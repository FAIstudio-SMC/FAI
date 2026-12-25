/*
 * What part of the pictures a screen looks at. The film, the photograph and the live model all use it, so
 * they lie over each other exactly on every screen.
 *
 * A window is given in shares of a film frame: its centre and its size (1 = the whole frame).
 */
export interface Window {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

/** Width / height of a film frame, and its last number. */
export const FILM_ASPECT = 16 / 9;
export const FILM_LAST = 120;
/** From here on a narrow screen is filled by the film (before, the whole garden is shown on the page). As in scripts/line-house/walk/colours.mjs. */
const UNTIL = 42;
/** The share of the first view's width that holds the whole plot and its shadow. */
const PLOT = 0.76;

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => t * t * (3 - 2 * t);

/** Where a narrow screen looks (as in colours.mjs). */
const focus = (f: number) => (f < 60 ? mix(0.565, 0.6, smooth(f / 60)) : mix(0.6, 0.588, smooth((f - 60) / 60)));

/** The part of film frame `f` that a screen of this shape shows. */
export function filmWindow(f: number, aspect: number): Window {
  const cover = Math.min(1, aspect / FILM_ASPECT);
  const w = cover >= PLOT ? cover : Math.exp(mix(Math.log(PLOT), Math.log(cover), smooth(clamp(f / UNTIL))));
  const h = (w * FILM_ASPECT) / aspect;
  const cx = clamp(focus(f), w / 2, 1 - w / 2);
  const want = mix(0.56, 0.45, smooth(clamp(f / FILM_LAST)));
  // Taller than the film (a phone, at first): the plot stands a little above the middle, over its caption.
  const cy = h <= 1 ? clamp(want, h / 2, 1 - h / 2) : mix(0.5, 0.57 + 0.05 * h, clamp((h - 1) / 0.4));
  return { cx, cy, w, h };
}

/** The window (tangents x0, x1, y0, y1 of the view) of the photograph and of the last film frame. */
export type Tangents = readonly [number, number, number, number];

/** The same window, in shares of the photograph (whose view is wider than the film's). */
export function toPhoto(win: Window, film: Tangents, photo: Tangents): Window {
  const fw = film[1] - film[0];
  const fh = film[3] - film[2];
  const pw = photo[1] - photo[0];
  const ph = photo[3] - photo[2];
  return {
    cx: (film[0] + win.cx * fw - photo[0]) / pw,
    cy: (photo[3] - (film[3] - win.cy * fh)) / ph,
    w: (win.w * fw) / pw,
    h: (win.h * fh) / ph,
  };
}

/** How the story ends: the photograph's window (it looks up, past the photograph's own top), and the words behind the roof. */
export interface Ending {
  win: Window;
  /** The capitals' height and the foot of the words (shares of the photograph's height). */
  cap: number;
  base: number;
  /** The place every word keeps to (share of the photograph's width): its middle (`hold` 0.5) or its right end (1). */
  x: number;
  hold: number;
}

/** `wide`: the wider word's width over its capitals' height. The numbers are places on the house: its roofs' edges in the photograph. */
export function ending(aspect: number, photo: Tangents, wide: number): Ending {
  const pa = (photo[1] - photo[0]) / (photo[3] - photo[2]);
  const k = 0.985;
  const w = Math.min(k, (k * aspect) / pa);
  const h = (w * pa) / aspect;
  if (aspect < 1) {
    // Upright: over the middle, its foot behind both roofs.
    const cx = clamp(0.575, w / 2, 1 - w / 2);
    const width = Math.min(0.84 * w, 0.42);
    const cap = (width * pa) / wide;
    const base = 0.214;
    return { win: { cx, cy: base - cap - 0.12 * h + h / 2, w, h }, cap, base, x: cx, hold: 0.5 };
  }
  // Wide: in the open sky on the left, its last letter behind the lower roof's corner; the house down to its terrace.
  const cx = clamp(0.575, w / 2, 1 - w / 2);
  const base = 0.23;
  const right = 0.5;
  const air = 0.085 * h;
  const room = ((right - (cx - w / 2) - 0.05 * w) * pa) / wide;
  const cap = Math.min(0.3, room, base - air - (0.603 - h));
  return { win: { cx, cy: base - cap - air + h / 2, w, h }, cap, base, x: right, hold: 1 };
}

export const between = (a: Window, b: Window, t: number): Window => ({
  cx: mix(a.cx, b.cx, t),
  cy: mix(a.cy, b.cy, t),
  w: mix(a.w, b.w, t),
  h: mix(a.h, b.h, t),
});
