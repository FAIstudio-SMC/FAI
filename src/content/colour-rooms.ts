/*
 * Interiors, the two rooms in colour: what can be changed in each, and what it can be changed to.
 * Colours are named by the matter they come from, never by a product. Working copy until the studio
 * signs it off. The rooms are visualisations, and say so on the page.
 */
export type ColourId = "chalk" | "sage" | "olive" | "midnight" | "ochre" | "cognac" | "clay" | "oxblood";
export type RoomId = "living" | "dining";
/** The matter a colour is worked into: each takes it a little differently. */
type Matter = "cloth" | "hide" | "wool" | "stone";

export interface Colour extends Record<Matter, string> {
  id: ColourId;
}

/** The strip, in the order it is walked. */
export const colours: readonly Colour[] = [
  { id: "chalk", cloth: "#dfd3c1", hide: "#ded2be", wool: "#d9cbb4", stone: "#d1bea9" },
  { id: "sage", cloth: "#a6a48e", hide: "#8f8f76", wool: "#8f9078", stone: "#969a86" },
  { id: "olive", cloth: "#595739", hide: "#5c5638", wool: "#605d3a", stone: "#55573c" },
  { id: "midnight", cloth: "#2f3c4a", hide: "#2c3a4b", wool: "#38434f", stone: "#303d4b" },
  { id: "ochre", cloth: "#c49b59", hide: "#b88738", wool: "#a97a43", stone: "#c39d62" },
  { id: "cognac", cloth: "#88532f", hide: "#b8662b", wool: "#a8632f", stone: "#8f5b36" },
  { id: "clay", cloth: "#924f38", hide: "#a4553a", wool: "#9a4c34", stone: "#9a5742" },
  { id: "oxblood", cloth: "#5a231f", hide: "#64231f", wool: "#64241f", stone: "#5c2320" },
];
export const colourOf = (id: ColourId) => colours.find((c) => c.id === id)!;

export interface Thing {
  id: string;
  name: string;
  matter: Matter;
  /** Where its chip hangs (picture px), and on a narrow screen, where less of the room is seen. */
  at: readonly [number, number];
  narrow?: readonly [number, number];
  /** How near it stands (0 far … 1 near), so its chip moves with it. */
  near: number;
  /** The colour it has in the picture itself, and how its chip shows that. */
  native: ColourId;
  shows?: string;
  /** For the renderer: its channel among the masks, the picture's own colour of it (linear), and how it takes another. */
  slot: number;
  ref: readonly [number, number, number];
  /** Share of the old colour's variation kept; contrast; strength; how far a new colour travels (px). */
  take: readonly [number, number, number, number];
  /** How the new colour goes on: spreading from the touch, woven row by row, or in brush strokes. */
  laid?: "woven" | "brushed";
}

export interface Room {
  id: RoomId;
  /** The words on the picture, followed by the colour last chosen here. */
  line: string;
  alt: string;
  things: readonly Thing[];
  /** Where a narrow screen looks (picture px), and the point the camera walks towards. */
  gaze: number;
  toward: readonly [number, number];
  /** Which part of a picture too tall for the screen is kept (0 top … 1 foot). */
  rise: number;
  /** What it becomes in front of the visitor: thing, colour, when (ms). */
  turn: readonly (readonly [string, ColourId, number])[];
}

/** The pictures' size, and the ground each stands on. */
export const PICTURE = [1672, 941] as const;

export const rooms: readonly [Room, Room] = [
  {
    id: "living",
    line: "Come home to",
    alt: "A double-height living room: a curved sofa and two leather armchairs round a marble table, a long hearth under a painting, and the dining room beyond.",
    things: [
      { id: "art", name: "Painting", matter: "hide", at: [975, 318], narrow: [1092, 340], near: 0.28, native: "oxblood", slot: 3, ref: [0.065, 0.017, 0.01], take: [0.2, 0.95, 0.6, 520], laid: "brushed" },
      { id: "sofa", name: "Sofa", matter: "cloth", at: [262, 676], near: 0.45, native: "chalk", slot: 0, ref: [0.3, 0.205, 0.128], take: [0.3, 1, 1, 1150] },
      { id: "table", name: "Table", matter: "stone", at: [712, 706], narrow: [846, 712], near: 0.44, native: "cognac", shows: "#a07a5c", slot: 4, ref: [0.3, 0.19, 0.12], take: [0.55, 0.9, 1, 420] },
      { id: "rug", name: "Rug", matter: "wool", at: [968, 716], narrow: [1104, 846], near: 0.42, native: "clay", slot: 2, ref: [0.17, 0.075, 0.043], take: [0.35, 0.9, 0.9, 900], laid: "woven" },
      { id: "chairs", name: "Armchairs", matter: "hide", at: [1206, 684], near: 0.52, native: "oxblood", slot: 1, ref: [0.075, 0.018, 0.013], take: [0, 1, 1, 860] },
    ],
    gaze: 1286,
    toward: [1500, 430],
    rise: 0.7,
    turn: [
      ["rug", "ochre", 0],
      ["art", "olive", 1150],
      ["chairs", "olive", 2300],
    ],
  },
  {
    id: "dining",
    line: "Dinner in",
    alt: "The dining room: twelve chairs at an oval table under an alabaster lamp, dark branches in a bronze vase, olive trees behind the glass.",
    things: [
      { id: "curtains", name: "Curtains", matter: "cloth", at: [236, 410], near: 0.5, native: "chalk", slot: 2, ref: [0.62, 0.44, 0.29], take: [0.35, 0.95, 1, 640], laid: "brushed" },
      { id: "branches", name: "Branches", matter: "hide", at: [836, 424], near: 0.66, native: "oxblood", slot: 6, ref: [0.12, 0.018, 0.012], take: [0.15, 0.9, 1, 330] },
      { id: "chairs", name: "Chairs", matter: "hide", at: [662, 676], near: 0.7, native: "cognac", slot: 0, ref: [0.42, 0.17, 0.058], take: [0.15, 0.95, 1, 760] },
      { id: "table", name: "Table", matter: "stone", at: [838, 690], near: 0.66, native: "cognac", shows: "#5f3a26", slot: 1, ref: [0.115, 0.045, 0.022], take: [0.3, 0.9, 0.6, 520] },
    ],
    gaze: 836,
    toward: [836, 420],
    rise: 0.7,
    turn: [
      ["branches", "olive", 0],
      ["chairs", "oxblood", 1150],
    ],
  },
];

/** Seen from the living room through the doorway: things of the dining room, on the living room's own masks. */
export const peek: readonly { of: string; slot: number; take: Thing["take"] }[] = [
  { of: "chairs", slot: 5, take: [0.15, 0.95, 1, 200] },
  { of: "branches", slot: 6, take: [0.15, 0.9, 1, 200] },
];

export type Palette = Record<RoomId, Record<string, ColourId>>;
export const asFound = (): Palette => ({
  living: Object.fromEntries(rooms[0].things.map((t) => [t.id, t.native])),
  dining: Object.fromEntries(rooms[1].things.map((t) => [t.id, t.native])),
});

/** Both rooms in a sentence each: what "Begin with this room" takes along. */
export const brief = (p: Palette) =>
  rooms.map((r) => `${r.id === "living" ? "Living room" : "Dining room"}: ${r.things.map((t) => `${p[r.id][t.id]} ${t.name.toLowerCase()}`).join(", ")}.`).join(" ");

export const copy = {
  label: "Interiors",
  lead: "Interiors and furniture, designed around the way you live.",
  cta: "Begin with this room",
  note: "Visualisation",
  palette: "Colours",
};
