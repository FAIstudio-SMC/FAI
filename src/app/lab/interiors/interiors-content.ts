/*
 * Interiors chapter demos (2026-12-16): the owner's four interiors (assets/references/int1–4), web
 * copies in public/lab/interiors. The room titles and material names are descriptive working titles
 * read from the images; the three renders are labelled as visualisations (not completed work).
 *
 * Regions are polygons in percent of the image (x, y), drawn by eye over a grid: good enough to name
 * what is under a lens or to light an area softly, not a cut-out. `focus` is where a material is
 * best seen (the lens rests there; the close-up centres there).
 */
import { withBase } from "@/lib/base-path";

import sizes from "../../../../public/lab/interiors/sizes.json";

export type Pt = readonly [number, number];
export type Poly = readonly Pt[];

export interface Material {
  id: string;
  name: string;
  /** Where it is in the room, or how it is finished. */
  note: string;
  regions: readonly Poly[];
  focus: Pt;
}

export interface Room {
  key: keyof typeof sizes;
  numeral: string;
  kind: string;
  /** A visualisation (render) rather than a photograph. */
  visual: boolean;
  title: string;
  line: string;
  alt: string;
  materials: readonly Material[];
  /** The material the room is remembered by (the close-up in demo B). */
  signature: { id: string; line: string; zoom: number; focus?: Pt };
  w: number;
  h: number;
}

const rect = (x0: number, y0: number, x1: number, y1: number): Poly => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

const room = (r: Omit<Room, "w" | "h">): Room => ({ ...r, ...sizes[r.key] });

export const plate = (key: Room["key"]) => withBase(`/lab/interiors/${key}-plate.webp`);
export const hd = (key: Room["key"]) => withBase(`/lab/interiors/${key}-hd.webp`);

export const rooms: readonly Room[] = [
  room({
    key: "int1",
    numeral: "I",
    kind: "Residence",
    visual: false,
    title: "A house of stone and timber",
    line: "Open to the garden on two levels, warm in every season.",
    alt: "A double-height living room: a linen sofa on a grey wool rug, a hand-laid stone wall, a slatted timber wall and a hardwood gallery above.",
    materials: [
      { id: "stone", name: "Hand-laid stone", note: "The garden wall, brought inside", regions: [rect(15.5, 39.5, 38.5, 56)], focus: [34, 45] },
      {
        id: "slats",
        name: "Slatted timber",
        note: "Sliding wall and soffit, oiled",
        regions: [rect(49.5, 38.6, 79.6, 59.4), [[0, 29.5], [38.5, 37], [38.5, 39.5], [0, 39.5]]],
        focus: [63, 47],
      },
      {
        id: "hardwood",
        name: "Oiled hardwood",
        note: "The gallery, its beam, a low bench",
        regions: [
          [[0, 22.5], [39, 35], [82, 30.5], [82, 35.5], [39, 38], [0, 29.5]],
          rect(79.5, 62, 96.5, 78),
        ],
        focus: [61, 33.6],
      },
      {
        id: "linen",
        name: "Washed linen",
        note: "The sofa, and sheers to the floor",
        regions: [[[0, 55], [12, 54.5], [36, 56], [37, 62.5], [20, 64], [0, 70]], rect(89.5, 0, 100, 92)],
        focus: [13, 61],
      },
      {
        id: "wool",
        name: "Hand-loomed wool",
        note: "The rug, undyed",
        regions: [[[0, 73], [14, 70], [15, 78], [34, 82], [50, 70], [70, 66], [68, 75], [55, 100], [0, 100]]],
        focus: [26, 91],
      },
      { id: "rattan", name: "Woven rattan", note: "A basket by the door", regions: [rect(76.5, 78, 97, 93)], focus: [86, 87.5] },
      {
        id: "glass",
        name: "Smoked glass",
        note: "The low table, on a hardwood frame",
        regions: [[[14.5, 65], [52, 65], [51, 70], [34, 82], [15, 78]]],
        focus: [34, 69.5],
      },
    ],
    signature: { id: "stone", line: "Set one by one, so no two joints repeat.", zoom: 4.4, focus: [27, 47] },
  }),
  room({
    key: "int2",
    numeral: "II",
    kind: "Hospitality",
    visual: true,
    title: "A café in plaster and marble",
    line: "Soft light on rough plaster, one bright stone at its centre.",
    alt: "A café: textured plaster columns, a white veined-marble counter on a black fluted base, and arched niches lit from within.",
    materials: [
      {
        id: "plaster",
        name: "Mineral plaster",
        note: "Columns and walls, left rough",
        regions: [rect(31.5, 6, 46.5, 86), rect(54.5, 13, 60, 59)],
        focus: [43, 63],
      },
      {
        id: "marble",
        name: "Veined marble",
        note: "The counter, its veining carried around the corner",
        regions: [[[46.5, 63], [61, 59.5], [74, 61], [74, 70], [66.5, 78], [46.5, 74]]],
        focus: [55, 70.5],
      },
      {
        id: "fluted",
        name: "Fluted black timber",
        note: "The counter's base",
        regions: [[[46.5, 74], [66.5, 78.5], [74, 70], [74, 82], [66.5, 98], [47, 93]]],
        focus: [56, 86],
      },
      { id: "niches", name: "Lit plaster niches", note: "Arches, glowing from within", regions: [rect(51.5, 37, 98, 62)], focus: [67, 46] },
      {
        id: "floor",
        name: "Grey stone",
        note: "The floor, laid large",
        regions: [[[0, 62], [46, 75], [47, 93], [66, 98], [95, 82], [100, 77], [100, 100], [0, 100]]],
        focus: [24, 88],
      },
      { id: "oak", name: "Oak and bouclé", note: "The chairs", regions: [rect(89, 62, 98, 86)], focus: [92, 72] },
    ],
    signature: { id: "marble", line: "One bright stone, its veining carried around the corner.", zoom: 2.8 },
  }),
  room({
    key: "int3",
    numeral: "III",
    kind: "Retail",
    visual: true,
    title: "A jeweller's in champagne and velvet",
    line: "Everything turned toward the glow of the cases.",
    alt: "A jewellery boutique: a cascade of lit glass rods, champagne walls, gilded lattice screens, navy velvet chairs and glass display cases.",
    materials: [
      {
        id: "rods",
        name: "Glass rods",
        note: "A cascade, lit one by one",
        regions: [[[0, 0], [49, 0], [49, 25], [35, 26], [20, 22], [0, 15]]],
        focus: [29, 13],
      },
      {
        id: "lattice",
        name: "Gilded lattice",
        note: "Screens after an old geometry",
        regions: [rect(25, 34, 31, 47.5), rect(34.5, 35, 51, 54), rect(55, 34.5, 60.5, 47.5), rect(76, 30, 82, 56), rect(14.5, 23, 16.5, 62)],
        focus: [43, 40],
      },
      {
        id: "velvet",
        name: "Navy velvet",
        note: "Chairs for the long look",
        regions: [[[14, 63], [24, 62], [39, 62], [50, 63], [52, 72], [45, 76], [14, 76]]],
        focus: [37, 67],
      },
      { id: "champagne", name: "Champagne plaster", note: "The walls, warm under light", regions: [rect(0, 15, 14, 75), rect(82, 22, 100, 75)], focus: [91, 62] },
      {
        id: "brass",
        name: "Glass and brushed brass",
        note: "The cases",
        regions: [rect(0, 76, 100, 100), [[53, 58], [62, 57], [86, 73], [86, 76], [53, 76]]],
        focus: [62, 88],
      },
      { id: "fluted", name: "Fluted panels", note: "Behind, lit from below", regions: [rect(36, 17, 49, 35)], focus: [42.5, 27] },
    ],
    signature: { id: "lattice", line: "A geometry borrowed from old screens, cut in gilded metal.", zoom: 3.2 },
  }),
  room({
    key: "int4",
    numeral: "IV",
    kind: "Residence",
    visual: true,
    title: "A hall of walnut and light",
    line: "Double height, held together by one wall.",
    alt: "A double-height hall: a walnut slatted wall with light set into it, grey-blue lacquer panels with brass inlay, sheer linen drapery and a dark marble floor.",
    materials: [
      {
        id: "walnut",
        name: "Walnut and light",
        note: "The wall, lines of light set in",
        regions: [rect(44.5, 29, 60, 83), [[42, 0], [64, 0], [60, 29], [44.5, 29]]],
        focus: [52, 64],
      },
      { id: "lacquer", name: "Lacquer and brass", note: "Panels, inlaid", regions: [rect(38.5, 30, 44.5, 80), rect(60, 30, 66, 80)], focus: [41.5, 56] },
      { id: "sheers", name: "Linen sheers", note: "Drawn the full height", regions: [[[70, 8], [78, 5], [79, 80], [81, 90], [70, 85], [68.5, 40]]], focus: [73.5, 56] },
      {
        id: "marble",
        name: "Dark marble",
        note: "The floor",
        regions: [[[0, 86], [25, 91], [25, 100], [0, 100]], rect(20, 96, 85, 100)],
        focus: [11, 95],
      },
      { id: "boucle", name: "Cream bouclé", note: "Deep chairs, a long sofa", regions: [rect(25, 82, 37, 92), rect(64, 81, 81, 94), rect(42.5, 81, 61, 87)], focus: [31, 87] },
      { id: "veneer", name: "Walnut veneer", note: "The gallery's underside", regions: [[[0, 24], [33, 38], [33, 63], [0, 48]], rect(0, 4, 24, 26)], focus: [17, 50] },
      { id: "glazing", name: "Bronze-framed glass", note: "To the garden", regions: [rect(78, 0, 100, 92)], focus: [90, 30] },
    ],
    signature: { id: "walnut", line: "Light set into the walnut, line by line.", zoom: 2.6 },
  }),
];

/** The shared head of the chapter (the homepage's approved copy). */
export const chapter = {
  index: "03",
  label: "Interiors",
  title: "Interiors",
  lead: "Rooms composed around the way they are lived in.",
  body: "Where the morning light falls, what the hand touches first, how a hallway slows you down. We plan layouts, specify every surface and fitting, and oversee joinery and installation until the room is ready to use.",
  link: { label: "Plan an interior", href: "#consultation" },
};

export const demos = [
  { slug: "in-hand", letter: "A", name: "In hand" },
  { slug: "room-to-hand", letter: "B", name: "Room to hand" },
  { slug: "margins", letter: "C", name: "Margins" },
] as const;

/** Is the point (percent) inside the polygon? (Even–odd ray cast.) */
export function inside([x, y]: Pt, poly: Poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The material at a point, smaller regions first (a basket on a floor names the basket). */
export function materialAt(r: Room, p: Pt): Material | null {
  let best: Material | null = null;
  let bestArea = Infinity;
  for (const m of r.materials) {
    for (const poly of m.regions) {
      if (!inside(p, poly)) continue;
      const a = area(poly);
      if (a < bestArea) {
        bestArea = a;
        best = m;
      }
    }
  }
  return best;
}

function area(poly: Poly) {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return Math.abs(s / 2);
}
