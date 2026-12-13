/*
 * Object & Grain — the arrangements, as geometry.
 *
 * The exhibition is a sequence of scenes. In each, every piece has a frame
 * (where it stands, its shape, and the part of its photograph it shows) and a
 * label; the piece being looked at closely also has its two details lifted out.
 *
 *   0          the collection, a still life beside the chapter's title
 *   1 + 3p     piece p in its room: the photograph as found
 *   2 + 3p     piece p as a form: the frame takes the piece's own geometry
 *   3 + 3p     piece p as grain: the object steps back, its details come forward
 *   10         the collection again, each piece now in its own form
 *
 * Pieces not on show wait in the index rail (in their form once they have
 * been seen). The arrangements are computed rather than drawn in CSS because
 * the parts depend on each other: a detail starts exactly where it sits on the
 * photograph, and the photograph's crop follows the frame.
 */
import type { Form, Piece, Region } from "./object-grain-content";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Corner radii in px: top-left, top-right, bottom-right, bottom-left. */
export type Radii = [number, number, number, number];

export interface FrameTarget {
  rect: Rect;
  radii: Radii;
  /** The part of the photograph to show: it covers the frame, centred. */
  region: Region;
}

export interface LabelTarget {
  x: number;
  y: number;
  on: boolean;
}

export interface Scene {
  frames: FrameTarget[];
  labels: LabelTarget[];
  /** 1 while a piece's details are lifted out. */
  lift: number[];
  cover: number;
  exit: number;
  rail: number;
}

export interface StageInfo {
  W: number;
  H: number;
  /** The page gutter, in px. */
  g: number;
  pieces: Piece[];
  /** Measured label boxes, per piece, and their height above the material line. */
  labels: { w: number; h: number; short: number }[];
  /** The rail's thumbnail boxes, per piece, and the whole rail. */
  rail: Rect[];
  railZone: Rect;
  /** The chapter's opening and closing text blocks (positioned by CSS). */
  cover: Rect;
  exit: Rect;
}

export interface Layout {
  scenes: Scene[];
  /** Where each piece's details settle, per piece and detail. */
  plates: Rect[][];
  /** Portrait screens (as the stylesheet's max-aspect-ratio: 19/20): labels hang below their objects. */
  hanging: boolean;
  /** The closing list is too short for the material lines: its labels show only number and name. */
  compactExit: boolean;
}

export const SCENE_COUNT = 11;
export const EXIT_SCENE = SCENE_COUNT - 1;
export const roomScene = (p: number) => 1 + 3 * p;

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
/** Width and aspect ratio (w/h). */
const byWidth = (x: number, y: number, w: number, ar: number) => rect(x, y, w, w / ar);
/** Height and aspect ratio (w/h). */
const byHeight = (x: number, y: number, h: number, ar: number) => rect(x, y, h * ar, h);


/** Aspect ratio (w/h) of a region of a photograph whose own ratio is `ar`. */
export const regionRatio = (region: Region, ar: number) => (region.w * ar) / region.h;

const all = (r: number): Radii => [r, r, r, r];

/** The radii that give a frame of `rect` the piece's form. */
const formRadii = (form: Form, r: Rect): Radii => {
  const short = Math.min(r.w, r.h);
  if (form === "circle") return all(short / 2);
  // The tailored armchair: one corner swept like its arm.
  if (form === "sweep") return [short * 0.5, 0, 0, 0];
  return all(0);
};

/** Fit a form into a box (its own proportions, centred): a thumbnail of the shape. */
const formIn = (piece: Piece, box: Rect): FrameTarget => {
  const ar = regionRatio(piece.body, piece.photo.src.width / piece.photo.src.height);
  let w = box.w;
  let h = w / ar;
  if (h > box.h) {
    h = box.h;
    w = h * ar;
  }
  const r = rect(box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
  return { rect: r, radii: formRadii(piece.form, r), region: piece.body };
};

const plain = (r: Rect, region: Region): FrameTarget => ({ rect: r, radii: all(0), region });
const shaped = (piece: Piece, r: Rect): FrameTarget => ({ rect: r, radii: formRadii(piece.form, r), region: piece.body });

interface Arrangement {
  still: FrameTarget[];
  room: { frame: FrameTarget; label: LabelTarget }[];
  form: { frame: FrameTarget; label: LabelTarget }[];
  grain: { frame: FrameTarget; label: LabelTarget; plates: Rect[] }[];
  exit: { frame: FrameTarget; label: LabelTarget }[];
  compactExit: boolean;
}

export function layout(st: StageInfo): Layout {
  const hanging = st.W <= st.H * 0.95;
  const a = hanging ? portrait(st) : landscape(st);

  const scenes: Scene[] = [];
  for (let s = 0; s < SCENE_COUNT; s++) {
    const frames: FrameTarget[] = [];
    const labels: LabelTarget[] = [];
    const lift: number[] = [];
    st.pieces.forEach((piece, p) => {
      const room = roomScene(p);
      let frame: FrameTarget;
      let label: LabelTarget = { x: 0, y: 0, on: false };
      if (s === 0) frame = a.still[p];
      else if (s === EXIT_SCENE) {
        frame = a.exit[p].frame;
        label = a.exit[p].label;
      } else if (s === room) {
        frame = a.room[p].frame;
        label = a.room[p].label;
      } else if (s === room + 1) {
        frame = a.form[p].frame;
        label = a.form[p].label;
      } else if (s === room + 2) {
        frame = a.grain[p].frame;
        label = a.grain[p].label;
      } else if (s < room) frame = plain(st.rail[p], piece.room);
      else frame = formIn(piece, st.rail[p]);
      frames.push(frame);
      labels.push(label);
      lift.push(s === room + 2 ? 1 : 0);
    });
    scenes.push({ frames, labels, lift, cover: s === 0 ? 1 : 0, exit: s === EXIT_SCENE ? 1 : 0, rail: s > 0 && s < EXIT_SCENE ? 1 : 0 });
  }
  return { scenes, plates: a.grain.map((g) => g.plates), hanging, compactExit: a.compactExit };
}

/* --- Landscape screens -------------------------------------------------------- */

/*
 * Words keep to a column on the left, like the wall labels of a gallery: the
 * chapter mark at its head, the label of the piece on show, the index rail at
 * its foot. Labels only ever move up and down that column, so they never cross
 * a photograph; the objects are rearranged in the room to its right.
 */
function landscape(st: StageInfo): Arrangement {
  const { W, H, g, pieces } = st;
  const [hoop, chair, sofa] = pieces;
  const [lHoop, lChair, lSofa] = st.labels;
  const ar = pieces.map((p) => p.photo.src.width / p.photo.src.height);
  const roomAr = pieces.map((p, i) => regionRatio(p.room, ar[i]));
  const bodyAr = pieces.map((p, i) => regionRatio(p.body, ar[i]));
  const plateAr = pieces.map((p, i) => p.details.map((d) => regionRatio(d.region, ar[i])));
  const gap = Math.max(28, W * 0.03);
  const right = W - g;
  /** A unit that keeps proportions on wide and narrow screens alike. */
  const u = Math.min(H, W * 0.66) / 100;

  // The column and the room.
  const col = Math.max(...st.labels.map((l) => l.w));
  const x0 = g + col + gap * 1.5;
  const aw = right - x0;
  /** Nothing in the column comes lower than the rail. */
  const floor = st.railZone.y - gap;
  const top = H * 0.14;
  const mid = (l: { h: number }) => Math.min(H / 2 - l.h / 2, floor - l.h);
  const low = (l: { h: number }, bottom: number) => Math.min(bottom - l.h, floor - l.h);

  // The collection: three photographs set beside the title, like objects in a room.
  const zx = Math.max(st.cover.x + st.cover.w + gap * 1.5, W * 0.46);
  const zw = right - zx;
  const zy = H * 0.1;
  const zh = H * 0.82;
  // Heights are bounded too, so that on very wide screens the sofa still sits
  // clear below the two chairs.
  const sHoop = byHeight(zx, zy, Math.min(zh * 0.6, (zw * 0.48) / roomAr[0]), roomAr[0]);
  const sChair = byWidth(0, zy + zh * 0.14, Math.min(zw * 0.38, zh * 0.46 * roomAr[1]), roomAr[1]);
  sChair.x = right - sChair.w;
  const sSofa = byWidth(zx + zw * 0.2, 0, Math.min(zw * 0.62, zh * 0.34 * 2.2), 2.2);
  sSofa.y = Math.min(zy + zh - sSofa.h, Math.max(sHoop.y + sHoop.h, sChair.y + sChair.h) + zh * 0.05);
  const still = [plain(sHoop, hoop.room), plain(sChair, chair.room), plain(sSofa, sofa.room)];

  // In the room: the photograph as found.
  const rHoop = byHeight(0, 0, H * 0.82, roomAr[0]);
  rHoop.x = x0 + (aw - rHoop.w) * 0.42;
  rHoop.y = (H - rHoop.h) / 2;
  const rChair = byHeight(0, 0, H * 0.82, roomAr[1]);
  rChair.x = right - rChair.w;
  rChair.y = (H - rChair.h) / 2;
  const rSofa = byWidth(0, 0, Math.min(aw, H * 0.76 * roomAr[2]), roomAr[2]);
  rSofa.x = x0 + (aw - rSofa.w) / 2;
  rSofa.y = (H - rSofa.h) / 2;
  const room = [
    { frame: plain(rHoop, hoop.room), label: { x: g, y: low(lHoop, rHoop.y + rHoop.h), on: true } },
    { frame: plain(rChair, chair.room), label: { x: g, y: rChair.y + H * 0.04, on: true } },
    { frame: plain(rSofa, sofa.room), label: { x: g, y: mid(lSofa), on: true } },
  ];

  // The form: each piece redraws the room in its own geometry. The sofa's long
  // line is the one shape allowed to run under the column, the full width.
  const d = Math.min(H * 0.8, aw);
  const fHoop = rect(x0 + (aw - d) / 2, (H - d) / 2, d, d);
  const fChair = byHeight(0, 0, Math.min(H * 0.78, aw / bodyAr[1]), bodyAr[1]);
  fChair.x = right - fChair.w;
  fChair.y = (H - fChair.h) / 2;
  // Its label stands above it; on very wide screens the band is shortened to leave it room.
  const sofaBase = Math.min(floor, H * 0.84);
  const sofaRoom = sofaBase - (top * 0.8 + lSofa.h + gap * 1.3);
  const fSofa = byWidth(g, 0, Math.min(right - g, sofaRoom * bodyAr[2]), bodyAr[2]);
  fSofa.y = sofaBase - fSofa.h;
  const form = [
    { frame: shaped(hoop, fHoop), label: { x: g, y: mid(lHoop), on: true } },
    { frame: shaped(chair, fChair), label: { x: g, y: mid(lChair), on: true } },
    { frame: shaped(sofa, fSofa), label: { x: g, y: Math.max(top * 0.8, fSofa.y - gap * 1.3 - lSofa.h), on: true } },
  ];

  // The grain: the object steps back, two of its materials come forward.
  const ph = 44 * u;
  const base = H * 0.83;
  // The hoop: a diagonal from the small circle, down to the joint, across to the cord.
  const gHoop = rect(x0, H * 0.14, 26 * u, 26 * u);
  const hoopJoint = byHeight(gHoop.x + gHoop.w * 0.35, 0, ph * 0.9, plateAr[0][0]);
  hoopJoint.y = Math.max(gHoop.y + gHoop.h + gap, base - hoopJoint.h);
  const hoopCord = byHeight(0, H * 0.18, ph, plateAr[0][1]);
  hoopCord.x = right - hoopCord.w - aw * 0.04;

  const gChair = byHeight(0, 0, 26 * u, bodyAr[1]);
  gChair.x = right - gChair.w;
  gChair.y = base - gChair.h;
  const chairLeather = byHeight(x0, 0, ph, plateAr[1][0]);
  chairLeather.y = base - chairLeather.h;
  const chairLeg = byHeight(chairLeather.x + chairLeather.w + gap * 1.6, H * 0.1, ph * 0.96, plateAr[1][1]);

  const gSofa = byWidth(0, H * 0.12, Math.min(W * 0.36, aw * 0.58), bodyAr[2]);
  gSofa.x = right - gSofa.w;
  // The two details stand on one line, like the sofa itself.
  const sofaVelvet = byHeight(x0, 0, ph, plateAr[2][0]);
  sofaVelvet.y = base - sofaVelvet.h;
  const sofaPiping = byHeight(sofaVelvet.x + sofaVelvet.w + gap * 1.6, 0, ph * 0.68, plateAr[2][1]);
  sofaPiping.y = base - sofaPiping.h;

  const grain = [
    { frame: shaped(hoop, gHoop), label: { x: g, y: top, on: true }, plates: [hoopJoint, hoopCord] },
    { frame: shaped(chair, gChair), label: { x: g, y: top, on: true }, plates: [chairLeather, chairLeg] },
    { frame: shaped(sofa, gSofa), label: { x: g, y: top, on: true }, plates: [sofaVelvet, sofaPiping] },
  ];

  // The collection again: a list, each piece in its own form beside its label.
  const ex = Math.max(st.exit.x + st.exit.w + gap * 2, W * 0.44);
  const box = { w: Math.min(26 * u * 1.6, (right - ex) * 0.42), h: 18 * u };
  const rows = [0.17, 0.42, 0.67].map((t) => H * t);
  const exit = pieces.map((piece, i) => {
    const f = formIn(piece, rect(ex, rows[i], box.w, box.h));
    const l = st.labels[i];
    return { frame: f, label: { x: ex + box.w + gap, y: rows[i] + box.h / 2 - l.h / 2, on: true } };
  });

  return { still, room, form, grain, exit, compactExit: false };
}

/* --- Portrait screens --------------------------------------------------------- */

/*
 * No room for a column: each label hangs below its object and travels with it
 * (the label and frame share the same timing, so the gap between them holds).
 * Each arrangement is centred in the height left below the chapter mark.
 */
function portrait(st: StageInfo): Arrangement {
  const { W, H, g, pieces } = st;
  const [hoop, chair, sofa] = pieces;
  const ar = pieces.map((p) => p.photo.src.width / p.photo.src.height);
  const roomAr = pieces.map((p, i) => regionRatio(p.room, ar[i]));
  const bodyAr = pieces.map((p, i) => regionRatio(p.body, ar[i]));
  const plateAr = pieces.map((p, i) => p.details.map((d) => regionRatio(d.region, ar[i])));
  const inner = W - 2 * g;
  const right = W - g;
  const gap = Math.max(16, H * 0.022);
  const top = st.rail.reduce((m, r) => Math.max(m, r.y + r.h), 0) + gap * 2;
  const bottom = H - gap * 2;
  const hang = gap * 1.3;

  // The collection, below the title.
  const zy = st.cover.y + st.cover.h + gap * 1.5;
  const zh = H - zy - gap * 1.5;
  const sHoop = byWidth(g, zy, Math.min(inner * 0.46, zh * 0.62 * roomAr[0]), roomAr[0]);
  const sChair = byWidth(0, zy + zh * 0.1, Math.min(inner * 0.38, zh * 0.5 * roomAr[1]), roomAr[1]);
  sChair.x = right - sChair.w;
  const sSofa = byWidth(0, 0, Math.min(inner * 0.66, zh * 0.34 * 2.2), 2.2);
  sSofa.x = g + inner * 0.3;
  sSofa.y = Math.min(H - gap * 1.5 - sSofa.h, Math.max(sHoop.y + sHoop.h, sChair.y + sChair.h) + gap);
  const still = [plain(sHoop, hoop.room), plain(sChair, chair.room), plain(sSofa, sofa.room)];

  /** A frame with its label below, the pair centred in the free height. */
  const stack = (i: number, w: number, ratio: number) => {
    const l = st.labels[i];
    let r = byWidth(0, 0, w, ratio);
    const maxH = bottom - top - hang - l.h;
    if (r.h > maxH) r = byHeight(0, 0, maxH, ratio);
    r.x = (W - r.w) / 2;
    r.y = top + Math.max(0, (bottom - top - (r.h + hang + l.h)) / 2);
    return { r, label: { x: g, y: r.y + r.h + hang, on: true } };
  };

  const room = [0, 1, 2].map((i) => {
    const s = stack(i, inner * (i === 2 ? 1 : 0.84), roomAr[i]);
    return { frame: plain(s.r, pieces[i].room), label: s.label };
  });

  const form = [
    stack(0, inner * 0.94, 1),
    stack(1, inner, bodyAr[1]),
    stack(2, inner, bodyAr[2]),
  ].map((s, i) => ({ frame: shaped(pieces[i], s.r), label: s.label }));

  // The grain: a small object with its label, its two details large below.
  const grainOf = (i: number, objectW: number, a: { w: number; ar: number }, b: { w: number; ar: number; drop: number }) => {
    const l = st.labels[i];
    const objAr = i === 0 ? 1 : bodyAr[i];
    const caption = gap * 2;
    // Wider portrait screens (tablets) and short phones: the pictures shrink
    // together so the arrangement and its captions keep within the height.
    const words = hang + l.h + gap * 1.2 + caption;
    const pictures = objectW / objAr + Math.max(a.w / a.ar, (a.w / a.ar) * b.drop + b.w / b.ar);
    const k = Math.min(1, (bottom - top - words) / pictures);
    const obj = byWidth(g, 0, objectW * k, objAr);
    const pa = byWidth(g, 0, a.w * k, a.ar);
    const pb = byWidth(0, 0, b.w * k, b.ar);
    pb.x = right - pb.w;
    const platesH = Math.max(pa.h, pa.h * b.drop + pb.h) + caption;
    const blockH = obj.h + hang + l.h + gap * 1.2 + platesH;
    const y = top + Math.max(0, (bottom - top - blockH) / 2);
    obj.y = y;
    const labelY = obj.y + obj.h + hang;
    pa.y = labelY + l.h + gap * 1.2;
    pb.y = pa.y + pa.h * b.drop;
    return { frame: shaped(pieces[i], obj), label: { x: g, y: labelY, on: true }, a: pa, b: pb };
  };

  const gH = grainOf(0, inner * 0.34, { w: inner * 0.58, ar: plateAr[0][1] }, { w: inner * 0.36, ar: plateAr[0][0], drop: 0.45 });
  const gC = grainOf(1, inner * 0.42, { w: inner * 0.56, ar: plateAr[1][0] }, { w: inner * 0.36, ar: plateAr[1][1], drop: 0.4 });
  const gS = grainOf(2, inner * 0.72, { w: inner * 0.4, ar: plateAr[2][0] }, { w: inner * 0.54, ar: plateAr[2][1], drop: 0.42 });
  const grain = [
    // The hoop: the cord (larger) first, the turned joint below it.
    { frame: gH.frame, label: gH.label, plates: [gH.b, gH.a] },
    { frame: gC.frame, label: gC.label, plates: [gC.a, gC.b] },
    { frame: gS.frame, label: gS.label, plates: [gS.a, gS.b] },
  ];

  // The collection again: a list down the page.
  // Each label starts no higher than its row, so the first keeps clear of the
  // note. On short phones the rows cannot hold the material lines: the labels
  // there keep only their number and name.
  const ey = st.exit.y + st.exit.h + gap * 2.2;
  const rowH = Math.min((H - ey - gap * 1.2) / 3, 160);
  const compactExit = rowH < Math.max(...st.labels.map((l) => l.h)) + gap;
  const box = { w: inner * 0.28, h: rowH * 0.72 };
  const exit = pieces.map((piece, i) => {
    const y = ey + rowH * i;
    const f = formIn(piece, rect(g, y, box.w, box.h));
    const l = st.labels[i];
    const lh = compactExit ? l.short : l.h;
    return { frame: f, label: { x: g + box.w + gap, y: y + Math.max(0, box.h / 2 - lh / 2), on: true } };
  });

  return { still, room, form, grain, exit, compactExit };
}
