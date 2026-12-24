/*
 * Interiors, the walk through one house: where the camera rests, what can be changed there, and what it
 * can be changed to. Colours are named by the matter they come from, never by a product. Working copy
 * until the studio signs it off.
 *
 * The house is a visualisation, and says so on the page. It was made from a photograph by Huy Nguyen
 * (Unsplash, photo fQgYAnWVFeo): it is not a FAI project and must never be presented as one.
 */
export type ColourId = "chalk" | "sage" | "olive" | "midnight" | "ochre" | "cognac" | "clay" | "oxblood";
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

/** A colour of the strip, or the one the thing has in the picture where the strip has none like it. */
export type Shade = ColourId | "found";

/** What can change. A thing is the same thing in every view: one house, one choice. */
export type ThingId = "lounge" | "sofa" | "armchair" | "rug" | "wall" | "dining" | "bench";
export interface Thing {
  id: ThingId;
  name: string;
  matter: Matter;
  /** The colour it has in the pictures, and how its chip shows that. */
  native: Shade;
  shows?: string;
  /** Share of the old colour's variation kept; contrast; strength; how far a new colour travels (px). */
  take: readonly [number, number, number, number];
}
export const things: readonly Thing[] = [
  { id: "lounge", name: "Lounge chairs", matter: "hide", native: "cognac", take: [0.15, 1, 1, 620] },
  { id: "sofa", name: "Sofa", matter: "cloth", native: "found", shows: "#d2c6ba", take: [0.35, 1, 1, 900] },
  { id: "armchair", name: "Armchair", matter: "cloth", native: "found", shows: "#cbb9a4", take: [0.3, 1, 1, 420] },
  { id: "rug", name: "Rug", matter: "wool", native: "found", shows: "#a9a6a6", take: [0.3, 0.95, 1, 1100] },
  { id: "wall", name: "Wall", matter: "stone", native: "found", shows: "#8f7a69", take: [0.35, 0.95, 1, 760] },
  { id: "dining", name: "Dining chairs", matter: "hide", native: "cognac", take: [0.15, 1, 1, 900] },
  { id: "bench", name: "Window seat", matter: "cloth", native: "found", shows: "#c9b39d", take: [0.35, 1, 1, 620] },
];
export const thingOf = (id: ThingId) => things.find((t) => t.id === id)!;

/** The pictures' own size: every position below is in these pixels. */
export const PICTURE = [1672, 941] as const;

export interface Chip {
  id: ThingId;
  at: readonly [number, number];
  /** On a narrow screen, where less of the room is seen. */
  narrow?: readonly [number, number];
}
export interface Station {
  id: "weave" | "loft" | "dining" | "niche";
  /** Its picture, and where on the walk it lies (a leg is 1 long; the way to the table passes the flowers at 2). */
  picture: "01" | "02" | "04" | "05";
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
    id: "weave",
    picture: "01",
    way: 0,
    alt: "Woven cognac leather meets a dark timber leg: the corner of a lounge chair, close enough to touch.",
    gaze: 930,
    rise: 0.6,
    chips: [],
    turn: [],
  },
  {
    id: "loft",
    picture: "02",
    way: 1,
    line: "Come home to",
    alt: "A double-height living room: a long sofa, a round black table with yellow branches, two woven leather chairs, and the dining table and stairs beyond.",
    gaze: 1120,
    rise: 0.86,
    chips: [
      { id: "wall", at: [86, 520], narrow: [94, 505] },
      { id: "sofa", at: [330, 742], narrow: [330, 742] },
      { id: "armchair", at: [596, 626], narrow: [600, 626] },
      { id: "rug", at: [566, 738], narrow: [1130, 880] },
      { id: "lounge", at: [1330, 738], narrow: [1210, 716] },
    ],
    turn: [
      ["lounge", "olive", 0],
      ["armchair", "olive", 1100],
    ],
  },
  {
    id: "dining",
    picture: "04",
    way: 3,
    line: "Dinner in",
    alt: "The dining table laid for six under a waved lamp, leather chairs drawn up to it, the stairs rising to the right.",
    gaze: 800,
    rise: 0.78,
    chips: [
      { id: "wall", at: [92, 470], narrow: [96, 470] },
      { id: "dining", at: [614, 690], narrow: [614, 690] },
      { id: "bench", at: [1530, 592], narrow: [1500, 590] },
    ],
    turn: [["dining", "oxblood", 0]],
  },
  {
    id: "niche",
    picture: "05",
    way: 4,
    alt: "Under the stairs: a bronze pot with a trailing plant, two linen books, dark timber under a line of warm light.",
    gaze: 480,
    rise: 0.5,
    chips: [],
    turn: [],
  },
];

export type Palette = Record<ThingId, Shade>;
export const asFound = () => Object.fromEntries(things.map((t) => [t.id, t.native])) as Palette;

/** The house in a sentence: what "Begin with this room" takes along. */
export const brief = (p: Palette) =>
  `Interiors: ${things
    .filter((t) => p[t.id] !== "found")
    .map((t) => `${t.name.toLowerCase()} in ${p[t.id]}`)
    .join(", ")}.`;

export const copy = {
  label: "Interiors",
  lead: "Interiors and furniture, designed around the way you live.",
  /** Over the dark timber, at the end of the walk; the colour is the one the lounge chairs were given. */
  close: ["It began with", "a chair in"],
  cta: "Begin with this room",
  note: "Visualisation",
  palette: "Colours",
};
