/*
 * Interiors, the walk through the residence: where the camera rests, what can be changed there, and what
 * it can be changed to. The strip of colours is the one the loft walk has (loft.ts), named by the matter
 * each comes from, never by a product. Working copy until the studio signs it off.
 *
 * The house is a visualisation (the studio asked for no tag saying so on the page): it is not a FAI
 * project, and no words here may present it as one.
 */
import { colourOf, colours, PICTURE } from "./loft";
import type { ColourId, Shade } from "./loft";

export { colourOf, colours, PICTURE };
export type { ColourId, Shade };

type Matter = "cloth" | "hide" | "wool" | "stone";

/** What can change. A thing is the same thing in every view: one house, one choice. */
export type ThingId = "art" | "sofa" | "table" | "rug" | "chairs" | "curtains" | "dining" | "dtable";
export interface Thing {
  id: ThingId;
  name: string;
  matter: Matter;
  /** The colour it has in the pictures, and how its tag shows that. */
  native: Shade;
  shows?: string;
  /** Share of the old colour's variation kept; contrast; strength; how far a new colour travels (px). */
  take: readonly [number, number, number, number];
}
export const things: readonly Thing[] = [
  { id: "art", name: "Painting", matter: "hide", native: "oxblood", take: [0.2, 0.95, 0.46, 520] },
  { id: "sofa", name: "Sofa", matter: "cloth", native: "chalk", take: [0.3, 1, 1, 1150] },
  { id: "table", name: "Marble table", matter: "stone", native: "cognac", shows: "#a07a5c", take: [0.55, 0.9, 1, 420] },
  { id: "rug", name: "Rug", matter: "wool", native: "clay", take: [0.35, 0.9, 0.9, 900] },
  { id: "chairs", name: "Armchairs", matter: "hide", native: "oxblood", take: [0.15, 1, 0.52, 860] },
  { id: "curtains", name: "Curtains", matter: "cloth", native: "chalk", take: [0.35, 0.95, 0.76, 640] },
  { id: "dining", name: "Dining chairs", matter: "hide", native: "cognac", take: [0.15, 0.95, 0.8, 900] },
  { id: "dtable", name: "Dining table", matter: "stone", native: "cognac", shows: "#5f3a26", take: [0.3, 0.95, 0.4, 620] },
];
export const thingOf = (id: ThingId) => things.find((t) => t.id === id)!;

/** A legend: a line from a point on the thing to its circle, where the name stands (picture px). */
interface Lead {
  at: readonly [number, number];
  to: readonly [number, number];
}
export interface Chip extends Lead {
  id: ThingId;
  /** On a narrow screen, where less of the room is seen. */
  narrow?: Lead;
}
export interface Station {
  id: "vessel" | "living" | "dining" | "ring";
  /** Its picture, and where on the walk it lies: the way through the doorway is the long one. */
  picture: "01" | "02" | "03" | "04";
  way: number;
  alt: string;
  /** Where a narrow screen looks (picture px), and which part of a picture too tall for the screen is kept (0 top … 1 foot). */
  gaze: number;
  rise: number;
  chips: readonly Chip[];
  /** The words on it, followed by the colour last chosen here. */
  line?: string;
  /** What it becomes in front of the visitor: thing, colour, when (ms). */
  turn: readonly (readonly [ThingId, ColourId, number])[];
}

export const stations: readonly Station[] = [
  {
    id: "vessel",
    picture: "01",
    way: 0,
    alt: "An old two-handled earthenware vase on a table of red and cream marble, with linen books beside it.",
    gaze: 812,
    rise: 0.55,
    chips: [],
    turn: [],
  },
  {
    id: "living",
    picture: "02",
    way: 1,
    line: "Come home to",
    alt: "A tall living room of travertine and walnut: a curved sofa, two leather armchairs round a marble table, a large painting, a courtyard with a pool behind the glass, and the dining room through the doorway.",
    gaze: 1084,
    rise: 0.74,
    chips: [
      { id: "art", at: [896, 336], to: [940, 294] },
      { id: "sofa", at: [338, 742], to: [382, 703], narrow: { at: [952, 872], to: [996, 831] } },
      { id: "table", at: [842, 726], to: [883, 685] },
      { id: "rug", at: [946, 780], to: [987, 742], narrow: { at: [1186, 902], to: [1225, 872] } },
      { id: "chairs", at: [1290, 706], to: [1332, 665], narrow: { at: [1168, 706], to: [1210, 664] } },
    ],
    turn: [
      ["chairs", "olive", 0],
      ["art", "olive", 1100],
    ],
  },
  {
    id: "dining",
    picture: "03",
    way: 3,
    line: "Dinner in",
    alt: "The dining room: a long oval walnut table with twelve suede chairs under a wide alabaster lamp, a planted courtyard behind the glass, a bronze ring on a walnut credenza to the right.",
    gaze: 836,
    rise: 0.62,
    chips: [
      { id: "curtains", at: [252, 424], to: [294, 382], narrow: { at: [156, 438], to: [190, 403] } },
      { id: "dining", at: [694, 752], to: [736, 713] },
      { id: "dtable", at: [772, 666], to: [813, 627], narrow: { at: [738, 666], to: [777, 627] } },
    ],
    turn: [["dining", "sage", 0]],
  },
  {
    id: "ring",
    picture: "04",
    way: 4.3,
    alt: "A bronze ring on a walnut credenza, its shadow on a wall of travertine.",
    gaze: 560,
    rise: 0.5,
    chips: [],
    turn: [],
  },
];

export type Palette = Record<ThingId, Shade>;
export const asFound = () => Object.fromEntries(things.map((t) => [t.id, t.native])) as Palette;

/** The house in a sentence: what "Begin yours now" takes along. */
export const brief = (p: Palette) =>
  `Interiors: ${things
    .filter((t) => p[t.id] !== "found")
    .map((t) => `${t.name.toLowerCase()} in ${p[t.id]}`)
    .join(", ")}.`;

export const copy = {
  label: "Interiors",
  lead: "Interiors and furniture, designed around the way you live.",
  /** On the travertine, at the end of the walk: a line each. */
  close: ["One studio.", "One team.", "Start to finish."],
  cta: "Begin yours now",
  palette: "Colours",
};
