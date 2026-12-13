import { withBase } from "@/lib/base-path";

import type { Vec3 } from "./line-house-scene";

/*
 * Line to Place — words and annotations for the static plates.
 * Anchors are three.js metres (x east, y up, z south) on the Line House model.
 */

export type Side = "left" | "right" | "above" | "below";

export interface Note {
  text: string;
  at: Vec3;
  /** Which side of the anchor the label sits. */
  side?: Side;
  /** Portrait screens: another anchor or side, or `false` to leave it out. */
  portrait?: { at?: Vec3; side?: Side } | false;
}

/** Column grid bubbles on the plan: 1–5 along the roof, A–B across it. */
export const GRID_BUBBLES: { label: string; at: Vec3 }[] = [
  ...[16.8, 22.8, 28.8, 34.8, 40.8].map((x, i) => ({ label: String(i + 1), at: [x, 0.5, 19.0] as Vec3 })),
  { label: "A", at: [9.8, 0.5, 1.5] },
  { label: "B", at: [9.8, 0.5, 11.4] },
];

export const lineToPlace = {
  label: "Architecture · Concept study",
  title: ["Line", "to Place"] as const,
  lead: "A house that begins as a single line: one wall of travertine, sixty metres long, that turns at its end to hold a court of water.",
  credit: "Line House — an original concept by FAI Studio, drawn and modelled for this study. Not a built project.",
  coverNotes: [
    { text: "i. Line", at: [8, 0, 3.4], side: "below" },
    { text: "ii. Form", at: [30.6, 0, 18.2], side: "below" },
    { text: "iii. Matter", at: [56.5, 4.8, -0.3], side: "above", portrait: { at: [45.6, 0.45, 15.0], side: "left" } },
  ] satisfies Note[],

  plan: {
    index: "I",
    heading: "It begins as a line.",
    body: "One wall, six hundred millimetres thick, set along the north edge of the site. To the street it offers privacy; to the rooms behind it, shade and a quiet surface for the light. It is cut once, to let you in.",
    sheet: ["Line House", "Ground plan, cut at +1.65", "FAI Studio · Architecture"],
    rooms: [
      { text: "Entrance", at: [15.0, 0.5, -1.9], side: "above", portrait: { at: [15.0, 0.5, -2.2], side: "left" } },
      { text: "Living", at: [23.9, 0.5, 8.4], side: "below" },
      { text: "Kitchen", at: [30.0, 0.5, 8.4], side: "below" },
      { text: "Dining", at: [36.0, 0.5, 8.4], side: "below" },
      { text: "Veranda", at: [31.8, 0.5, 11.85], side: "below" },
      { text: "Court of water", at: [52.4, 0.5, 6.0], side: "below" },
      { text: "Garden steps", at: [13.6, 0.5, 16.3], side: "left" },
    ] satisfies Note[],
    dimensions: [
      { text: "2.4", at: [15.6, 0.5, 18.4], side: "above" },
      { text: "6.0", at: [19.8, 0.5, 18.4], side: "above" },
      { text: "6.0", at: [25.8, 0.5, 18.4], side: "above" },
      { text: "6.0", at: [31.8, 0.5, 18.4], side: "above" },
      { text: "6.0", at: [37.8, 0.5, 18.4], side: "above" },
      { text: "2.4", at: [42.0, 0.5, 18.4], side: "above" },
      { text: "14.4", at: [7.2, 0.5, -3.2], side: "above" },
      { text: "1.2", at: [15.0, 0.5, -3.2], side: "above" },
      { text: "44.7", at: [37.95, 0.5, -3.2], side: "above" },
    ] satisfies Note[],
  },

  form: {
    index: "II",
    heading: "A roof is laid against it.",
    body: "A single plane, 28.8 by 12.6 metres and 420 thick, held by ten bronze columns. It stops 300 short of the wall, so a line of sky runs the length of the house. Beneath it, one glass room, and at its centre a walnut cabinet that holds the kitchen.",
    notes: [
      { text: "The cut: the only way in", at: [15.0, 4.8, 0], side: "above", portrait: { side: "right" } },
      { text: "A slot of sky, 300", at: [24.0, 4.32, 0.45], side: "above", portrait: false },
      { text: "Roof plane, 420", at: [14.4, 4.1, 9.0], side: "left", portrait: false },
      { text: "Ten bronze columns", at: [34.8, 1.4, 11.4], side: "below", portrait: { side: "left" } },
      { text: "The turn", at: [54.0, 4.8, -0.3], side: "above" },
    ] satisfies Note[],
  },

  matter: {
    index: "III",
    heading: "Then, matter.",
    body: "One stone from the garden to the court: vein-cut travertine, honed, laid in courses of 1200 by 600. Walnut overhead, bronze where the roof is held, water brimming at the end. The wall turns back on itself, as the I of FAI turns into the U of STUDIO, and becomes a place.",
    notes: [
      { text: "Travertine, vein-cut, honed", at: [46.5, 3.4, -0.3], side: "above", portrait: { side: "left" } },
      { text: "Gravel roof", at: [37.5, 4.32, 5.0], side: "above" },
      { text: "Walnut ceiling, oiled", at: [43.2, 3.86, 4.5], side: "right", portrait: false },
      { text: "Bronze, Ø 160", at: [40.8, 1.8, 11.4], side: "left", portrait: { side: "below" } },
      { text: "Water, flush with the stone", at: [52.0, 0.43, 7.0], side: "right", portrait: { side: "below" } },
    ] satisfies Note[],
  },

  place: {
    index: "IV",
    heading: "And a place to live.",
    body: "Inside, the wall is the room's quietest surface, washed by the slot of sky above. The view always runs to the end of the line, where the wall turns around the water.",
    caption: "Concept visualisation, rendered in Blender Cycles from the same model. Furniture is illustrative.",
    image: { src: withBase("/lab/line-to-place/renders/place.webp"), width: 2400, height: 1500, alt: "The living room of the Line House: a long travertine wall with bronze columns on the left, a walnut ceiling, a bouclé sofa in front of a walnut cabinet, and at the end of the view the wall turning around a court of water." },
  },

  end: "End of prototype",
};
