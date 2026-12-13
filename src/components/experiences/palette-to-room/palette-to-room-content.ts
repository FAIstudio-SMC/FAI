import { withBase } from "@/lib/base-path";

/*
 * Palette to Room, still life I — copy and the plate's geometry.
 * The plate is a Cycles render (scripts/palette-to-room/build_still_life.py); every position below is in
 * its pixels (2560 × 1600), so type and touch stay registered to the picture at any viewport.
 */

const DIR = withBase("/lab/palette-to-room");

export const PLATE = { width: 2560, height: 1600 } as const;

/** The velvet's crop (plate pixels, from the top left), rendered three ways for the touch study. */
export const VELVET = { x: 1164, y: 653, width: 802, height: 233 } as const;

export const paletteToRoom = {
  label: "Interior Design & Furniture",
  index: "Palette to Room — still life I",
  title: ["A room is felt", "before it is seen."],
  plate: {
    src: `${DIR}/still-life.webp`,
    alt: "A still life on a pill-shaped travertine plinth: an olive velvet cushion pressed by a bronze sphere, a cream bouclé sphere resting on a cognac leather runner that falls to the floor, and a turned walnut side table behind, against warm plaster.",
  },
  velvet: {
    rest: `${DIR}/velvet-rest.webp`,
    light: `${DIR}/velvet-light.webp`,
    dark: `${DIR}/velvet-dark.webp`,
    mask: `${DIR}/velvet-mask.png`,
  },
  wallMask: `${DIR}/wall-mask.png`,
  hint: {
    before: "Touch the velvet",
    after: "With the pile it lightens; against it, it deepens.",
  },
  materials: [
    "Olive velvet",
    "Travertine, honed",
    "Cognac leather, saddle-stitched",
    "Bouclé wool",
    "Walnut, hand-turned",
    "Bronze",
  ],
  note: "A rendered study. Forms after FAI pieces; material scans CC0 (Poly Haven, ambientCG).",
} as const;
