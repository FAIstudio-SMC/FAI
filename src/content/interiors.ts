/*
 * Interiors: "In hand" (homepage chapter, 2026-12-17). The owner's four interiors: int1 is a
 * photograph of a residence; int2–int4 are renders, labelled as visualisations (not completed work).
 * Room titles and material names are descriptive working titles read from the images, until the
 * studio names the projects.
 *
 * Regions are polygons in percent of the whole image (x, y), drawn by eye: enough to name what is
 * under the sample card, not a cut-out. `focus` is where a material is best seen (where the card
 * rests). Each room is shown in a square frame, cropped about `crop` (object-position, percent); a
 * material is listed only if its focus falls inside that crop.
 */
import type { StaticImageData } from "next/image";

import int1Hd from "@/assets/interiors/int1-hd.webp";
import int1Plate from "@/assets/interiors/int1-plate.webp";
import int2Hd from "@/assets/interiors/int2-hd.webp";
import int2Plate from "@/assets/interiors/int2-plate.webp";
import int3Hd from "@/assets/interiors/int3-hd.webp";
import int3Plate from "@/assets/interiors/int3-plate.webp";
import int4Hd from "@/assets/interiors/int4-hd.webp";
import int4Plate from "@/assets/interiors/int4-plate.webp";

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
  key: string;
  numeral: string;
  kind: string;
  /** A visualisation (render) rather than a photograph. */
  visual: boolean;
  title: string;
  line: string;
  /** "From the café": where a sample on the board was taken. */
  place: string;
  alt: string;
  plate: StaticImageData;
  hd: StaticImageData;
  /** object-position of the square crop, percent. */
  crop: Pt;
  materials: readonly Material[];
  /** The materials the card visits while it is left alone; the first is the room's own (where it is dealt). */
  tour: readonly string[];
  /** The surface the visitor passes through, into the next room or out of it. */
  passage: string;
}

const rect = (x0: number, y0: number, x1: number, y1: number): Poly => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

const library: readonly Room[] = [
  {
    key: "int1",
    numeral: "I",
    kind: "Residence",
    visual: false,
    title: "A house of stone and timber",
    line: "Open to the garden on two levels, warm in every season.",
    place: "the house",
    alt: "A double-height living room: a linen sofa on a grey wool rug, a hand-laid stone wall, a slatted timber wall and a hardwood gallery above.",
    plate: int1Plate,
    hd: int1Hd,
    crop: [50, 70],
    materials: [
      { id: "stone", name: "Hand-laid stone", note: "The garden wall, brought inside", regions: [rect(15.5, 39.5, 38.5, 56)], focus: [30, 46] },
      {
        id: "slats",
        name: "Slatted timber",
        note: "A sliding wall and the soffit, oiled",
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
        focus: [24, 88],
      },
      { id: "rattan", name: "Woven rattan", note: "A basket by the door", regions: [rect(76.5, 78, 97, 93)], focus: [86, 86.5] },
      {
        id: "glass",
        name: "Smoked glass",
        note: "The low table, on a hardwood frame",
        regions: [[[14.5, 65], [52, 65], [51, 70], [34, 82], [15, 78]]],
        focus: [34, 69.5],
      },
    ],
    tour: ["stone", "slats", "linen"],
    passage: "slats",
  },
  {
    key: "int2",
    numeral: "II",
    kind: "Hospitality",
    visual: true,
    title: "A café in plaster and marble",
    line: "Soft light on rough plaster, one bright stone at its centre.",
    place: "the café",
    alt: "A café: textured plaster columns, a white veined-marble counter on a black fluted base, and arched niches lit from within.",
    plate: int2Plate,
    hd: int2Hd,
    crop: [88.6, 50],
    materials: [
      {
        id: "marble",
        name: "Veined marble",
        note: "The counter, its veining carried around the corner",
        regions: [[[46.5, 63], [61, 59.5], [74, 61], [74, 70], [66.5, 78], [46.5, 74]]],
        focus: [55, 70.5],
      },
      {
        id: "plaster",
        name: "Mineral plaster",
        note: "Columns and walls, left rough",
        regions: [rect(31.5, 6, 46.5, 86), rect(54.5, 13, 60, 59)],
        focus: [57, 30],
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
        focus: [82, 95],
      },
      { id: "oak", name: "Oak and bouclé", note: "The chairs", regions: [rect(89, 62, 98, 86)], focus: [92, 72] },
    ],
    tour: ["marble", "plaster", "niches"],
    passage: "fluted",
  },
  {
    key: "int3",
    numeral: "III",
    kind: "Retail",
    visual: true,
    title: "A jeweller's in champagne and velvet",
    line: "Everything turned toward the glow of the cases.",
    place: "the jeweller's",
    alt: "A jewellery boutique: a cascade of lit glass rods, champagne walls, gilded lattice screens, navy velvet chairs and glass display cases.",
    plate: int3Plate,
    hd: int3Hd,
    crop: [70, 50],
    materials: [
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
      {
        id: "rods",
        name: "Glass rods",
        note: "A cascade, lit one by one",
        regions: [[[0, 0], [49, 0], [49, 25], [35, 26], [20, 22], [0, 15]]],
        focus: [31, 13],
      },
      { id: "champagne", name: "Champagne plaster", note: "The walls, warm under light", regions: [rect(0, 15, 14, 75), rect(82, 22, 100, 75)], focus: [87, 60] },
      {
        id: "brass",
        name: "Glass and brushed brass",
        note: "The cases",
        regions: [rect(0, 76, 100, 100), [[53, 58], [62, 57], [86, 73], [86, 76], [53, 76]]],
        focus: [62, 88],
      },
      { id: "fluted", name: "Fluted panels", note: "Behind, lit from below", regions: [rect(36, 17, 49, 35)], focus: [42.5, 27] },
    ],
    tour: ["lattice", "velvet", "rods"],
    passage: "fluted",
  },
  {
    key: "int4",
    numeral: "IV",
    kind: "Residence",
    visual: true,
    title: "A hall of walnut and light",
    line: "Double height, held together by one wall.",
    place: "the hall",
    alt: "A double-height hall: a walnut slatted wall with light set into it, grey-blue lacquer panels with brass inlay, sheer linen drapery and a dark marble floor.",
    plate: int4Plate,
    hd: int4Hd,
    crop: [50, 50],
    materials: [
      {
        id: "walnut",
        name: "Walnut and light",
        note: "The wall, lines of light set in",
        regions: [rect(44.5, 29, 60, 83), [[42, 0], [64, 0], [60, 29], [44.5, 29]]],
        focus: [52, 60],
      },
      { id: "lacquer", name: "Lacquer and brass", note: "Panels, inlaid", regions: [rect(38.5, 30, 44.5, 80), rect(60, 30, 66, 80)], focus: [41.5, 56] },
      { id: "sheers", name: "Linen sheers", note: "Drawn the full height", regions: [[[70, 8], [78, 5], [79, 80], [81, 90], [70, 85], [68.5, 40]]], focus: [73.5, 50] },
      { id: "boucle", name: "Cream bouclé", note: "Deep chairs, a long sofa", regions: [rect(25, 82, 37, 92), rect(64, 81, 81, 94), rect(42.5, 81, 61, 87)], focus: [31, 87] },
      {
        id: "marble",
        name: "Dark marble",
        note: "The floor",
        regions: [[[0, 86], [25, 91], [25, 100], [0, 100]], rect(20, 96, 85, 100)],
        focus: [11, 95],
      },
      { id: "veneer", name: "Walnut veneer", note: "The gallery's underside", regions: [[[0, 24], [33, 38], [33, 63], [0, 48]], rect(0, 4, 24, 26)], focus: [17, 46] },
      { id: "glazing", name: "Bronze-framed glass", note: "To the garden", regions: [rect(78, 0, 100, 92)], focus: [90, 30] },
    ],
    tour: ["walnut", "lacquer", "sheers"],
    passage: "walnut",
  },
];

/**
 * The two projects on the homepage (2026-12-17): the house (a photograph) and the jeweller's (a
 * visualisation), as far apart as daylight and glow; the visitor passes from one to the other through
 * vertical lines, the house's slatted timber dissolving into the jeweller's fluted panels.
 */
export const rooms: readonly Room[] = ["int1", "int3"].map((key) => library.find((r) => r.key === key)!);

/** The chapter's close: the visitor's board. */
export const board = {
  label: "Your board",
  title: "A room begins in the hand.",
  body: "Before the first drawing, we gather what a room will be made of and hold it up to the place, with you.",
  /** The board begins with the samples the visitor kept; the rest come from the rooms they walked through. */
  all: "Here is a first board, made of the samples you lingered over.",
  begun: "Here is a first board, begun with the samples you lingered over.",
  walked: "Here is a first board, from the rooms you have just walked through.",
};

export const sampleKey = (room: Room, id: string) => `${room.key}:${id}`;

/** Where the samples a visitor keeps are remembered for the rest of their visit (this tab only). */
export const keptKey = "fai:kept";

export function sampleOf(key: string) {
  const [roomKey, id] = key.split(":");
  const room = rooms.find((r) => r.key === roomKey)!;
  return { room, material: room.materials.find((m) => m.id === id)! };
}

/** Is the point (percent) inside the polygon? (Even–odd ray cast.) */
function inside([x, y]: Pt, poly: Poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function area(poly: Poly) {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return Math.abs(s / 2);
}

/** The material at a point, smaller regions first (a basket on a floor names the basket). */
export function materialAt(room: Room, p: Pt): Material | null {
  let best: Material | null = null;
  let bestArea = Infinity;
  for (const m of room.materials) {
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

/**
 * A square sample of a material, cut from the full-resolution image as CSS background values that
 * hold at any size: about 400 image pixels across, centred on the material's focus.
 */
export function swatch(room: Room, m: Material) {
  const s = Math.min(0.4, 400 / room.hd.width);
  const sy = (s * room.hd.width) / room.hd.height;
  const at = (f: number, v: number) => Math.min(1, Math.max(0, (f / v - 0.5) / (1 / v - 1))) * 100;
  return {
    backgroundSize: `${(100 / s).toFixed(2)}% auto`,
    backgroundPosition: `${at(m.focus[0] / 100, s).toFixed(2)}% ${at(m.focus[1] / 100, sy).toFixed(2)}%`,
  };
}
