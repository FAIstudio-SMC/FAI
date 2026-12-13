import type { Vec3 } from "../line-house-scene";

/*
 * Line to Place — the motion study (from a line to a place): words and anchors.
 * Anchors are three.js metres on the two-storey Line House (x east, y up, z
 * south); `group` says which part of the house a note rides with as it stands
 * up (0 the line, 1 the floor, 2 the frame, storey by storey).
 */

export type Side = "left" | "right" | "above" | "below";

export interface MotionNote {
  text: string;
  at: Vec3;
  group: 0 | 1 | 2;
  side: Side;
  /** Portrait screens: another anchor or side, or `false` to leave the note out. */
  portrait?: { at?: Vec3; side?: Side } | false;
}

export const lineMotion = {
  label: "Architecture · Concept study",
  study: "Line House · Motion study",
  title: "Line to Place: from a line to a place",
  /** Printed on the site, where the stroke begins. */
  word: "Line",
  cue: "Scroll to build",
  captions: [
    { index: "i", text: "A house that begins as a single line." },
    { index: "ii", text: "The line becomes stone: fifty-four metres of it, the spine of the house." },
    { index: "iii", text: "Against it, five bronze columns raise two floors, and a stone hearth climbs through both." },
    { index: "iv", text: "Then light gives it form." },
    { index: "v", text: "Matter rises out of the ground: travertine, timber, bronze and glass." },
  ],
  notes: [
    { text: "The way in", at: [28.5, 3.55, 9.0], group: 2, side: "below", portrait: { side: "left" } },
    { text: "A hearth through both floors", at: [31.2, 9.45, 6.9], group: 2, side: "above", portrait: false },
    { text: "Five columns, two storeys", at: [40.8, 7.35, 10.2], group: 2, side: "right", portrait: { side: "below" } },
  ] satisfies MotionNote[],
  /** The last word, answering the first. */
  finale: { word: "Place" },
  /** The close: the photograph gathered into a band, held between two lines, beneath the headline. */
  close: {
    headline: ["A place held", "between the lines."],
    plan: "Key plan · The photograph’s viewpoint",
    planAlt:
      "Key plan of Line House: the line of stone, the two-storey house against it with its five columns and its hearth, the deck, the way in, and where the photograph was taken from.",
    scale: "10 m",
    credit: "Line House · An unbuilt concept by FAI Studio",
    link: { label: "Explore architecture", href: "/#architecture" },
  },
  credit: "Line House is an original concept by FAI Studio, drawn and modelled for this study. Not a built project.",
};
