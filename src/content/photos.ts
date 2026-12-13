import type { StaticImageData } from "next/image";

import heroMain from "@/assets/photos/hero-main.jpg";
import heroLeft from "@/assets/photos/hero-left.jpg";
import heroRight from "@/assets/photos/hero-right.jpg";
import heroDetail from "@/assets/photos/hero-detail.jpg";
import archi01 from "@/assets/photos/archi-01.jpg";
import archi02 from "@/assets/photos/archi-02.jpg";
import int01Room from "@/assets/photos/int-01-room.jpg";
import int01Detail from "@/assets/photos/int-01-detail.jpg";
import caneChair from "@/assets/photos/furniture-cane-chair.jpg";
import armchair from "@/assets/photos/furniture-chair.jpg";
import sofa from "@/assets/photos/furniture-sofa.jpg";
import studioArch from "@/assets/photos/studio-arch.jpg";
import projectCourtyard from "@/assets/photos/project-courtyard.jpg";
import projectPavilion from "@/assets/photos/project-pavilion.jpg";
import tones from "@/assets/photos/tones.json";

/*
 * Photography manifest. All images are owner-supplied TEMPORARY reference
 * material (stock/conceptual). They are not verified FAI STUDIO projects or
 * products and must not be presented as completed client work.
 * Derivatives are generated from public/images by `npm run images`.
 */
export interface Photo {
  src: StaticImageData;
  alt: string;
  /** Average colour, painted while the image loads. */
  tone: string;
  /** Default focal point for object-position. */
  focus?: string;
}

const tone = (key: keyof typeof tones) => tones[key];

export const photos = {
  heroMain: {
    src: heroMain,
    alt: "Living room with grey plaster walls, dark timber ceiling beams, a walnut sideboard beneath an abstract terracotta painting, and a grey armchair on wide dark floorboards.",
    tone: tone("hero-main"),
    focus: "50% 34%",
  },
  heroLeft: {
    src: heroLeft,
    alt: "Double-height hall with book-matched marble, walnut-clad walls and ceiling, and a frameless glass balustrade.",
    tone: tone("hero-left"),
    focus: "40% 50%",
  },
  heroRight: {
    src: heroRight,
    alt: "Whitewashed arched opening framing a worn stone staircase with a sculpted dark handrail.",
    tone: tone("hero-right"),
    focus: "50% 45%",
  },
  heroDetail: {
    src: heroDetail,
    alt: "Cream ceramic ring vase resting on stacked white marble blocks against a warm beige wall.",
    tone: tone("hero-detail"),
    focus: "60% 40%",
  },
  archi01: {
    src: archi01,
    alt: "Two-storey house with stone-clad piers and tall timber-framed windows glowing at dusk, set among palms above a lawn with stepping stones.",
    tone: tone("archi-01"),
    focus: "45% 55%",
  },
  archi02: {
    src: archi02,
    alt: "Entrance hall lined with veined marble panels beneath a walnut ceiling, with a timber staircase and polished stone floor.",
    tone: tone("archi-02"),
    focus: "38% 50%",
  },
  int01Room: {
    src: int01Room,
    alt: "White linen sofa with botanical-print cushions against a hand-laid irregular stone wall.",
    tone: tone("int-01-room"),
    focus: "50% 50%",
  },
  int01Detail: {
    src: int01Detail,
    alt: "Dark timber stair treads cantilevered from a hand-laid stone wall behind a glass balustrade.",
    tone: tone("int-01-detail"),
    focus: "50% 50%",
  },
  caneChair: {
    src: caneChair,
    alt: "Lounge chair with a round wooden frame and a woven cord seat on a dark timber floor against grey plaster.",
    tone: tone("furniture-cane-chair"),
    focus: "50% 58%",
  },
  armchair: {
    src: armchair,
    alt: "Cream leather armchair with sweeping curved arms on slim dark legs, in warm low light.",
    tone: tone("furniture-chair"),
    focus: "50% 55%",
  },
  sofa: {
    src: sofa,
    alt: "Blush velvet three-seat sofa with pale cushions behind a round smoked-glass coffee table with a copper rim.",
    tone: tone("furniture-sofa"),
    focus: "50% 50%",
  },
  studioArch: {
    src: studioArch,
    alt: "A tall travertine arch in late sun opening onto a living room with a low cream sofa, a lamp and an ochre painting; a slender tree in a bronze urn stands beside it, and leaf shadows fall across the stone and a reflecting pool.",
    tone: tone("studio-arch"),
    focus: "50% 50%",
  },
  // Architecture placeholders (2026-12-13), until the studio's own projects are supplied: an
  // owner-supplied image (apparently generated; rights unconfirmed) and a Line House concept render.
  projectCourtyard: {
    src: projectCourtyard,
    alt: "A deep travertine arch in late sun opening onto a glazed living room; a slender tree in a bronze urn stands beside a reflecting pool, and leaf shadows fall across the stone.",
    tone: tone("project-courtyard"),
    focus: "38% 55%",
  },
  projectPavilion: {
    src: projectPavilion,
    alt: "A long single-storey pavilion beneath a thin cantilevered roof, its glass walls open to a stone terrace and a gravel garden of low grasses in the evening light.",
    tone: tone("project-pavilion"),
    focus: "60% 50%",
  },
} satisfies Record<string, Photo>;

export type PhotoKey = keyof typeof photos;
