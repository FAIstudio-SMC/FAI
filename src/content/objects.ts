import type { StaticImageData } from "next/image";

import frameCutout from "@/assets/photos/object-frame-cutout.jpg";
import frameRoom from "@/assets/photos/object-frame-room.jpg";
import diningChairCutout from "@/assets/photos/object-dining-chair-cutout.jpg";
import diningChairRoom from "@/assets/photos/object-dining-chair-room.jpg";
import sphereCutout from "@/assets/photos/object-sphere-cutout.jpg";
import sphereRoom from "@/assets/photos/object-sphere-room.jpg";
import pedestal from "@/assets/photos/object-pedestal.jpg";
import lounge from "@/assets/photos/object-lounge.jpg";
import bench from "@/assets/photos/object-bench.jpg";
import daybed from "@/assets/photos/object-daybed.jpg";
import shelf from "@/assets/photos/object-shelf.jpg";
import diningTable from "@/assets/photos/object-dining-table.jpg";

/*
 * "Objects to keep" — the furniture chapter.
 * Photographs: the owner's FAI furniture campaign images (masters from scripts/furniture/prepare-objects.mjs).
 * Piece names and materials are working titles read from the images, pending the owner's product data.
 */
export interface ObjectImage {
  src: StaticImageData;
  alt: string;
}

export interface ObjectPiece {
  name: string;
  material: string;
  photo: ObjectImage;
}

/** A piece met first alone (its studio cut-out), then in the room it belongs to. */
export interface SpecimenPiece extends ObjectPiece {
  cutout: ObjectImage;
}

/*
 * Every photographed piece. The homepage shows a short selection of them (picked by name in `objects`),
 * so the chapter stays brief: two met alone, then four in the row. Any other can be swapped in by name.
 */
const specimenLibrary = [
  {
    name: "Frame armchair",
    material: "Walnut, olive velvet",
    cutout: { src: frameCutout, alt: "The walnut frame armchair, three-quarter view" },
    photo: { src: frameRoom, alt: "A walnut frame armchair with an olive velvet seat on a terracotta ground" },
  },
  {
    name: "Dining chair",
    material: "Terracotta velvet, walnut, brass",
    cutout: { src: diningChairCutout, alt: "The terracotta velvet dining chair, front view" },
    photo: { src: diningChairRoom, alt: "Two terracotta velvet dining chairs in a walnut-panelled room" },
  },
  {
    name: "Sphere side table",
    material: "Walnut, travertine",
    cutout: { src: sphereCutout, alt: "The walnut and travertine sphere side table" },
    photo: { src: sphereRoom, alt: "A walnut side table balanced on a travertine sphere, in dappled sun" },
  },
] satisfies SpecimenPiece[];

const pieceLibrary = [
  {
    name: "Pedestal table",
    material: "Two tiers of mahogany",
    photo: { src: pedestal, alt: "A two-tier mahogany pedestal table standing among water lilies" },
  },
  {
    name: "Lounge chair",
    material: "Bouclé, walnut",
    photo: { src: lounge, alt: "A bouclé lounge chair with walnut sides in a sunlit archway" },
  },
  {
    name: "Cane bench",
    material: "Olive velvet, woven cane, walnut",
    photo: { src: bench, alt: "An olive velvet bench on a cane-wrapped walnut base, in a single beam of light" },
  },
  {
    name: "Daybed",
    material: "Taupe bouclé, carved walnut",
    photo: { src: daybed, alt: "A taupe bouclé daybed on a carved walnut base, in leaf shadow" },
  },
  { name: "Shelf", material: "Black lacquer", photo: { src: shelf, alt: "A tall black shelf of tilted planes in a dark room" } },
  {
    name: "Oval dining table",
    material: "Travertine, walnut, bouclé",
    photo: { src: diningTable, alt: "An oval travertine dining table with bouclé chairs in a white room" },
  },
] satisfies ObjectPiece[];

function pick<T extends ObjectPiece>(from: readonly T[], names: readonly string[]): T[] {
  return names.map((name) => {
    const piece = from.find((p) => p.name === name);
    if (!piece) throw new Error(`No piece named ${name}`);
    return piece;
  });
}

export const objects = {
  intro:
    "A collection chosen for craft, proportion and patience with time. Each piece can be specified within our interiors or ordered on its own.",
  made: "Made to order",
  enquire: "Enquire",
  enquireHref: "#consultation",
  specimens: pick(specimenLibrary, ["Frame armchair", "Sphere side table"]),
  collection: {
    label: "More from the collection",
    statement: "Pieces chosen to be lived with, room by room.",
    pieces: pick(pieceLibrary, ["Pedestal table", "Lounge chair", "Shelf", "Oval dining table"]),
  },
  coda: {
    label: "The collection",
    line: "Every piece can live in one of our interiors, or begin one of your own.",
    /** Until a collection page exists, the way in is the consultation. */
    button: { label: "Explore the collection", href: "#consultation" },
  },
};
