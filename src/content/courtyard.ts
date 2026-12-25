/*
 * Interiors, the courtyard house: where the camera rests, what can be changed there, and what it can be
 * changed to. Colours are named by the matter they come from, never by a product. Working copy until the
 * studio signs it off.
 *
 * The house is a visualisation (the studio asked for no tag saying so on the page): it is not a FAI
 * project, and no words here may present it as one.
 */
import { colourOf, colours, PICTURE } from "./loft";
import type { ColourId, Shade } from "./loft";

export { colourOf, colours, PICTURE };
export type { ColourId, Shade };

type Matter = "cloth" | "hide" | "wool" | "stone";

/** The rooms with things to change. Each has its own colours: what is chosen in one leaves the other as it is. */
export type Room = "living" | "dining";
/** What can change. A thing is the same thing in every view, also when it is seen from the other room. */
export type ThingId = "art" | "sofa" | "table" | "rug" | "chairs" | "curtains" | "drapes" | "branches" | "dining" | "dtable" | "side";
export interface Thing {
  id: ThingId;
  room: Room;
  name: string;
  matter: Matter;
  /** The colour it has in the pictures, and how its legend shows that. */
  native: Shade;
  shows?: string;
  /** Share of the old colour's variation kept; contrast; strength; how far a new colour travels (px). */
  take: readonly [number, number, number, number];
}
export const things: readonly Thing[] = [
  { id: "art", room: "living", name: "Painting", matter: "hide", native: "oxblood", take: [0.2, 0.95, 0.46, 520] },
  { id: "sofa", room: "living", name: "Sofa", matter: "cloth", native: "chalk", take: [0.3, 1, 1, 1150] },
  { id: "table", room: "living", name: "Marble table", matter: "stone", native: "cognac", shows: "#a07a5c", take: [0.55, 0.9, 1, 420] },
  { id: "rug", room: "living", name: "Rug", matter: "wool", native: "clay", take: [0.35, 0.9, 0.9, 900] },
  { id: "chairs", room: "living", name: "Armchairs", matter: "hide", native: "oxblood", take: [0.15, 1, 0.62, 860] },
  { id: "curtains", room: "living", name: "Curtains", matter: "cloth", native: "chalk", take: [0.35, 0.95, 0.8, 640] },
  { id: "drapes", room: "dining", name: "Curtains", matter: "cloth", native: "chalk", take: [0.35, 0.95, 0.8, 640] },
  { id: "branches", room: "dining", name: "Branches", matter: "hide", native: "oxblood", take: [0.15, 0.9, 1, 330] },
  { id: "dining", room: "dining", name: "Dining chairs", matter: "hide", native: "cognac", take: [0.15, 0.95, 0.9, 900] },
  { id: "dtable", room: "dining", name: "Dining table", matter: "stone", native: "cognac", shows: "#5f3a26", take: [0.3, 0.85, 0.42, 620] },
  { id: "side", room: "dining", name: "Dresser", matter: "stone", native: "cognac", shows: "#5c3720", take: [0.3, 0.95, 0.5, 420] },
];
export const thingOf = (id: ThingId) => things.find((t) => t.id === id)!;

/** A legend: a line from a point on the thing to its circle, where the name stands (picture px). */
interface Lead {
  at: readonly [number, number];
  to: readonly [number, number];
}
export interface Chip extends Lead {
  id: ThingId;
  /** On a narrow screen, where less of the room is seen; null: not in view there. */
  narrow?: Lead | null;
}
export interface Station {
  id: "stone" | "living" | "dining" | "paper";
  /** Where on the walk it lies: the way through the doorway is the long one. */
  way: number;
  alt: string;
  /** Where a narrow screen looks (picture px), and which part of a picture too tall for the screen is kept (0 top … 1 foot). */
  gaze: number;
  rise: number;
  /** How much closer the camera rests than the photograph was taken. */
  scale: number;
  chips: readonly Chip[];
  /** The words on it, followed by the colour last chosen here. */
  line?: string;
  /** What it becomes in front of the visitor: thing, colour, when (ms). */
  turn: readonly (readonly [ThingId, ColourId, number])[];
}

export const stations: readonly Station[] = [
  {
    id: "stone",
    way: 0,
    alt: "Red and cream marble, close enough to touch: a dark seam runs through it to the edge of the table.",
    gaze: 1010,
    rise: 0.6,
    scale: 1,
    chips: [],
    turn: [],
  },
  {
    id: "living",
    way: 1,
    line: "Come home to",
    alt: "A tall living room of travertine and walnut: a curved sofa, two leather armchairs round a marble table, a large painting above a long fire, a courtyard with a pool behind the glass, and the dining room through the doorway.",
    gaze: 1010,
    rise: 0.6,
    scale: 1,
    chips: [
      { id: "curtains", at: [562, 236], to: [585, 214], narrow: null },
      { id: "art", at: [912, 324], to: [935, 302] },
      { id: "sofa", at: [300, 652], to: [323, 630], narrow: { at: [742, 806], to: [765, 784] } },
      { id: "table", at: [826, 694], to: [849, 672] },
      { id: "rug", at: [968, 742], to: [991, 720], narrow: { at: [960, 752], to: [983, 730] } },
      { id: "chairs", at: [1212, 676], to: [1235, 654], narrow: { at: [1112, 694], to: [1135, 672] } },
    ],
    turn: [
      ["chairs", "olive", 0],
      ["art", "olive", 1100],
    ],
  },
  {
    id: "dining",
    way: 3,
    line: "Dinner in",
    alt: "The dining room: a long oval walnut table with twelve suede chairs under a wide alabaster lamp, red branches in a bronze vase, olive trees behind the glass, a bronze ring on a walnut dresser to the right.",
    gaze: 836,
    rise: 0.62,
    scale: 1.024,
    chips: [
      { id: "drapes", at: [236, 452], to: [259, 430] },
      { id: "branches", at: [978, 400], to: [1001, 378], narrow: { at: [918, 384], to: [941, 362] } },
      { id: "dtable", at: [758, 650], to: [781, 628] },
      { id: "dining", at: [694, 706], to: [717, 684] },
      { id: "side", at: [1430, 616], to: [1453, 594] },
    ],
    turn: [["dining", "sage", 0]],
  },
  {
    id: "paper",
    way: 4,
    alt: "The outline of the lamp over the table, drawn in one fine line on warm paper.",
    gaze: 836,
    rise: 0.62,
    scale: 1.024,
    chips: [],
    turn: [],
  },
];

/** The underside of the lamp, in the dining room's picture. */
export const RIM = "M548.5 242 C548.5 217 686 194.5 832 194.5 C978 194.5 1116 217 1116 242 C1116 269 935 302.5 832 302.5 C729 302.5 548.5 269 548.5 242Z";

/** Without the camera (no motion wanted, or it cannot be drawn): the same places, one after another. */
export const plain = [
  { file: "tx", size: [1672, 941], alt: stations[0].alt },
  { file: "m1", size: [1672, 941], alt: stations[1].alt },
  { file: "m2", size: [1672, 941], alt: "The dining room beyond the walnut and travertine doorway." },
  { file: "mb", size: [1664, 936], alt: "The view across the threshold to the dining table." },
  { file: "m3", size: [1672, 941], alt: stations[2].alt },
] as const;

export type Palette = Record<ThingId, Shade>;
export const asFound = () => Object.fromEntries(things.map((t) => [t.id, t.native])) as Palette;

/** The house in a sentence: what "Begin yours now" takes along. */
export const brief = (p: Palette) =>
  (["living", "dining"] as const)
    .map((room) => {
      const said = things.filter((t) => t.room === room && p[t.id] !== "found").map((t) => `${t.name.toLowerCase()} in ${p[t.id]}`);
      return `${room === "living" ? "Living" : "Dining"} room: ${said.join(", ")}.`;
    })
    .join(" ");

export const copy = {
  label: "Interiors",
  lead: "Interiors and furniture, designed around the way you live.",
  /** On the paper, under the lamp, at the end of the walk: a line each. */
  close: ["One studio.", "One team.", "Start to", "finish."],
  cta: "Begin yours now",
  palette: "Colours",
  /** The looks a visitor keeps, each for the room it was made in: for as long as the tab is open, without signing in. */
  looks: { save: "Save this look", saved: "Saved", same: "Already saved", title: { living: "Your living room", dining: "Your dining room" }, note: "Kept for this visit", close: "Close" },
};
