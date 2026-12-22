/*
 * Interiors, "As you say": what the room can be said to be. Colours are named by the matter they
 * come from, never by a product. Working copy until the studio signs it off.
 */
export type ColourId = "chalk" | "sage" | "olive" | "midnight" | "ochre" | "cognac" | "clay" | "oxblood";
export type Part = "wall" | "sofa" | "rug" | "table";
export type Light = "daylight" | "lamplight";
export interface RoomState {
  wall: ColourId;
  sofa: ColourId;
  rug: ColourId;
  table: ColourId;
  light: Light;
}

export interface Colour {
  id: ColourId;
  /** As paint on the wall, as leather, as the rug's field with the two colours woven beside it, and as stone. */
  paint: string;
  leather: string;
  rug: readonly [string, string, string];
  stone: string;
}

const CREAM = "#d3bf9f";

export const colours: readonly Colour[] = [
  { id: "chalk", paint: "#dfd3c1", leather: "#ded2be", rug: ["#e6dac5", "#b7a182", "#d9ccb4"], stone: "#d1bea9" },
  { id: "sage", paint: "#a6a48e", leather: "#8f8f76", rug: ["#8f9078", "#5f6047", CREAM], stone: "#969a86" },
  { id: "olive", paint: "#595739", leather: "#5c5638", rug: ["#605d3a", "#b0863f", CREAM], stone: "#55573c" },
  { id: "midnight", paint: "#2f3c4a", leather: "#2c3a4b", rug: ["#38434f", "#8c9296", CREAM], stone: "#303d4b" },
  { id: "ochre", paint: "#c49b59", leather: "#b88738", rug: ["#ba8c42", "#7d4a2c", CREAM], stone: "#c39d62" },
  { id: "cognac", paint: "#88532f", leather: "#b8662b", rug: ["#a8632f", "#5e3b26", CREAM], stone: "#8f5b36" },
  { id: "clay", paint: "#924f38", leather: "#a4553a", rug: ["#9a4c34", "#b98a3c", CREAM], stone: "#9a5742" },
  { id: "oxblood", paint: "#5a231f", leather: "#64231f", rug: ["#64241f", "#a8583a", CREAM], stone: "#5c2320" },
];
export const colourOf = (id: ColourId) => colours.find((c) => c.id === id)!;

/** The room as the visitor finds it, and the one it is turned into in front of them. */
export const found: RoomState = { wall: "chalk", sofa: "chalk", rug: "clay", table: "chalk", light: "daylight" };
export const first: RoomState = { wall: "olive", sofa: "cognac", rug: "ochre", table: "chalk", light: "lamplight" };

/**
 * What can be changed, and where its chip hangs (photograph px). Adding a piece to the room is a line
 * here and a surface in the shader; the words on the wall never grow.
 */
export const things: readonly { id: Part | "light"; name: string; at: readonly [number, number] }[] = [
  { id: "wall", name: "Wall", at: [300, 1040] },
  { id: "light", name: "Lamp", at: [699, 920] },
  { id: "sofa", name: "Sofa", at: [430, 1606] },
  { id: "table", name: "Table", at: [1120, 1738] },
  { id: "rug", name: "Rug", at: [290, 1888] },
];

const article = (word: string) => (/^[aeiou]/.test(word) ? "an" : "a");
/** The room in a sentence: what "Begin with this room" takes along. */
export const brief = (r: RoomState) =>
  `${(["wall", "sofa", "rug", "table"] as const).map((p) => `${article(r[p])} ${r[p]} ${p}`).join(", ")}, by ${r.light}.`;

export const copy = {
  label: "Interiors",
  /** Followed by whatever was chosen last: "olive", "lamplight". */
  title: ["Come home", "to"],
  lead: "Interiors and furniture, designed around the way you live.",
  cta: "Begin with this room",
  note: "Visualisation",
  palette: "Colours",
};
