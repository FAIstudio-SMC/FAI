/*
 * The Rotunda — the installation's art direction, kept apart from the renderer
 * so it can be revised on its own.
 *
 * A round, limewashed room (radius 7 m) entered through an arched door cut into
 * the page. The works hang around the wall in the order the day reaches them;
 * one square of sunlight from a lantern in the dome travels around the room from
 * morning to evening, and the visitor's gaze follows it. Each work has its own
 * staging and its own camera, chosen for what the photograph shows.
 *
 * Units: metres and degrees. θ runs clockwise around the room as seen from
 * above: 0° is the far wall (straight ahead on entering), 180° is the door.
 */

export const ROOM = {
  radius: 7,
  /** The arched door at θ = 180°: half width and height of the spring line. */
  door: { halfWidth: 1.2, spring: 2.8 },
  /** Depth of the arch's reveal, from the inner face of the wall to the page. */
  reveal: 0.67,
  /** The walnut ledge that carries the Objects print. */
  ledge: { y: 0.94, thickness: 0.045, depth: 0.17, width: 1.5 },
};

export type Mount = "wall" | "arch" | "ledge" | "lean";

export interface Hang {
  /** Azimuth of the work's centre, degrees. */
  theta: number;
  /** Height of the work in metres; its width follows the photograph. */
  height: number;
  /** Height of the centre (wall and arch mounts) or of the base (ledge, lean). */
  y: number;
  mount: Mount;
}

/** One entry per room in rotunda-content.ts, in the same order. */
export const HANG: Hang[] = [
  // Threshold: arch-topped, answering the door and the arch in the photograph.
  { theta: -130, height: 2.9, y: 1.85, mount: "arch" },
  // Hall: a double height, so it hangs high and the visitor looks up.
  { theta: -80, height: 4.0, y: 2.75, mount: "wall" },
  // Living: on the axis, the work seen through the door from the page.
  { theta: -9, height: 2.8, y: 1.75, mount: "wall" },
  // Stair: the craft detail of the same house, top-aligned beside it.
  { theta: 12.5, height: 1.3, y: 2.5, mount: "wall" },
  // Objects: small, leaning on a walnut ledge, met at the height of a shelf.
  { theta: 52, height: 1.25, y: ROOM.ledge.y, mount: "ledge" },
  // Arrival: a tall panel leaning against the wall, standing on the floor.
  { theta: 94, height: 3.3, y: 0, mount: "lean" },
  // Evening: hung low, at the eye level of someone seated.
  { theta: 138, height: 2.1, y: 1.4, mount: "wall" },
];

/**
 * The visit, one beat per stop. The camera moves for `move` units, then holds
 * for `hold` units while the light keeps travelling. One unit of timeline is
 * one `--rotunda-unit` of scroll (see Rotunda.module.css).
 *
 * frame: works kept in view; fill: share of the frame height they occupy
 * (above 1, the work is taller than the frame). eye: camera height; look:
 * height kept at the centre (a lens shift, so verticals stay vertical); tilt:
 * degrees of real camera pitch, if ever wanted; push: metres moved closer
 * during the hold; rise: metres the camera climbs during the hold; shift: where
 * the work sits across a landscape frame (−1 left edge … 1 right edge), if not
 * at the centre of the band clear of the label (TUNE.band in rotunda-scene.ts).
 * light: the square of sun in the middle of the hold: centre (degrees, metres),
 * half size (metres), the lean of its sides (degrees; positive leans the top to
 * the right, as the sun swings round) and the colour of the hour (0 morning → 1
 * evening). It drifts across the work during the hold.
 */
export interface Beat {
  frame: number[];
  fill: number;
  eye: number;
  look: number;
  tilt?: number;
  push?: number;
  rise?: number;
  shift?: number;
  move: number;
  hold: number;
  hour: number;
  light: { theta: number; y: number; w: number; h: number; slant?: number; warmth: number; amount?: number };
  /** Which room's label is shown during the hold. */
  room: number;
}

// The square of sun is a little larger than the work it finds, set slightly
// above and ahead of it, so its edges cross the wall rather than frame the print.
export const BEATS: Beat[] = [
  {
    room: 0, frame: [0], fill: 0.62, eye: 1.6, look: 1.85, push: 0.35, move: 1.4, hold: 0.8, hour: 7.5,
    light: { theta: -127.5, y: 2.0, w: 1.7, h: 2.05, slant: -10, warmth: 0 },
  },
  {
    // A double height: framed tighter than the print, the camera climbs it.
    room: 1, frame: [1], fill: 1.1, eye: 1.25, look: 2.4, rise: 0.7, push: 0.1, move: 0.9, hold: 0.9, hour: 9.5,
    light: { theta: -76, y: 2.95, w: 1.8, h: 2.5, slant: -7, warmth: 0.1 },
  },
  {
    // The pair: the light finds the living room first, then moves to the stair.
    room: 2, frame: [2, 3], fill: 0.66, eye: 1.6, look: 1.85, push: 0.3, move: 1.1, hold: 0.6, hour: 12,
    light: { theta: -7.5, y: 1.9, w: 1.6, h: 1.95, slant: -2, warmth: 0.22, amount: 1.05 },
  },
  {
    // Close on the detail, centred so its neighbour stays out of the label's way.
    room: 3, frame: [3], fill: 0.62, eye: 1.8, look: 2.45, shift: 0, push: 0.15, move: 0.7, hold: 0.6, hour: 12.75,
    light: { theta: 13.5, y: 2.55, w: 1.18, h: 1.1, slant: 3, warmth: 0.3 },
  },
  {
    room: 4, frame: [4], fill: 0.5, eye: 1.12, look: 1.48, push: 0.2, move: 1.0, hold: 0.65, hour: 15,
    light: { theta: 53.5, y: 1.62, w: 1.1, h: 1.02, slant: 8, warmth: 0.5 },
  },
  {
    room: 5, frame: [5], fill: 0.72, eye: 1.45, look: 1.75, push: 0.35, move: 1.0, hold: 0.65, hour: 17,
    light: { theta: 96, y: 1.85, w: 1.6, h: 2.05, slant: 12, warmth: 0.72 },
  },
  {
    room: 6, frame: [6], fill: 0.58, eye: 1.15, look: 1.38, push: 0.25, move: 1.0, hold: 0.8, hour: 19.5,
    light: { theta: 140.5, y: 1.5, w: 1.24, h: 1.55, slant: 18, warmth: 1 },
  },
];
