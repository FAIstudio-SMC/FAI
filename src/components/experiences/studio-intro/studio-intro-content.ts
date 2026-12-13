/*
 * Studio introduction — copy (draft wording for the studio's review).
 *
 * One sentence, set as a descending cascade: the studio's order of attention,
 * from the largest thing a room offers (its light) to the smallest (the
 * objects in it). Each step carries a short note in the margin of a drawing.
 */
export interface IntroStep {
  /** Part of the statement; the steps read as one sentence after the kicker. */
  phrase: string;
  /** The category the step stands for, used as the note's heading. */
  term: string;
  /** What the studio means by it, in a few words. */
  note: string;
}

export const studioIntro = {
  index: "01",
  label: "Studio",
  kicker: "We design from the light inwards:",
  steps: [
    { phrase: "first the light,", term: "Light", note: "Studied on site, hour by hour" },
    { phrase: "then the space it reveals,", term: "Proportion", note: "Heights, thresholds, the reach of an arm" },
    { phrase: "the surfaces it falls on,", term: "Material", note: "Limewash, travertine, walnut, linen" },
    { phrase: "and last, the objects you keep.", term: "Objects", note: "Chosen for craft and patience with time" },
  ] satisfies IntroStep[],
  paragraph:
    "FAI STUDIO designs interiors and the furniture that completes them, with an architecture practice for the buildings that hold them. One studio, from the first light to the last drawer.",
  /** The hour on the clock while the wall waits for the sun, and once it has arrived. */
  dawn: { before: "Before first light", after: "First light" },
};
