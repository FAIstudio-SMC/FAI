import type { PhotoKey } from "./photos";

/*
 * Architecture: the houses shown in the homepage chapter, each with its own case study
 * (/architecture/<slug>).
 *
 * PLACEHOLDERS (2026-12-13). The names, facts and stories below were written for the layout,
 * and the photographs are temporary (see photos.ts). They are not FAI STUDIO projects. Replace
 * them with the studio's own houses before launch; the case studies say "Placeholder" and are
 * kept out of search until then.
 *
 * Each house has a way in, its threshold: the shape of its opening in the chapter's wall,
 * taken from the house itself (its door, its windows, its plan).
 */
export type Threshold = "arch" | "slot" | "band" | "window";

/** A crop of a photograph: its focal point, and how far in (1: the whole frame). */
export interface Crop {
  photo: PhotoKey;
  focus: string;
  zoom?: number;
  caption?: string;
}

export interface StoryPart {
  /** The part's name in the story's index. */
  part: string;
  heading: string;
  body: string;
  image?: Crop;
  /** A drawing in place of a photograph (see CaseStudy). */
  drawing?: "courtyard-plan";
}

export interface ArchitectureProject {
  slug: string;
  name: string;
  /** The kind of commission, e.g. "New residence". */
  kind: string;
  year: string;
  threshold: Threshold;
  photo: PhotoKey;
  /** Where the photograph sits in its opening on the homepage. */
  focus: string;
  /** One line: why this house is worth stepping into. */
  hook: string;
  facts: { label: string; value: string }[];
  /** The case study's opening paragraph. */
  lead: string;
  story: StoryPart[];
  placeholder: boolean;
}

export const architectureChapter = {
  label: "Architecture",
  title: "Architecture",
  intro: "Every house begins at its threshold, where the site, the light and the life inside first meet. Step through any of them.",
  close: {
    kicker: "Your house",
    title: ["The next", "is yours"],
    body: "Bring us a site, a ruin, or a view you can’t stop thinking about. The first conversation is a walk around it, and the first line is drawn together.",
    link: { label: "Begin a project", href: "#consultation" },
  },
};

export const architectureProjects: ArchitectureProject[] = [
  {
    slug: "courtyard-house",
    name: "Courtyard House",
    kind: "New residence",
    year: "2025",
    threshold: "arch",
    photo: "projectCourtyard",
    focus: "34% 58%",
    hook: "A house drawn around one olive tree, older than the street it stands on.",
    facts: [
      { label: "Location", value: "Coastal hillside" },
      { label: "Area", value: "640 m² on a 2,100 m² plot" },
      { label: "Scope", value: "Architecture, interiors, furniture" },
      { label: "Timeline", value: "2022 – 2025" },
    ],
    lead: "A house drawn around one olive tree, older than the street it stands on. Every room turns to face it.",
    story: [
      {
        part: "The site",
        heading: "The tree was here first. The brief was simply not to lose it.",
        body: "A steep, south-facing plot with one old olive at its centre. Before any drawing, we spent a day there, from first light to dusk, marking where the shade fell and where the wind turned.",
        image: { photo: "projectCourtyard", focus: "0% 100%", zoom: 1.5, caption: "The pool’s edge, where the old terrace wall stood" },
      },
      {
        part: "The idea",
        heading: "Four wings around one courtyard, each opening to the tree.",
        body: "The plan is a ring of rooms around the courtyard. Every room, from the kitchen to the bedrooms, has a window or a door onto the tree, and none looks into another.",
        drawing: "courtyard-plan",
      },
      {
        part: "The making",
        heading: "Travertine from one quarry, laid in the order it was cut.",
        body: "The walls are clad in travertine from a single bed, so the stone runs on from one wall to the next. Its rounded arches were set out on site, full size, before a block was cut.",
        image: { photo: "projectCourtyard", focus: "86% 12%", zoom: 2.4, caption: "Travertine, laid in the quarry’s own order" },
      },
      {
        part: "Living in it",
        heading: "In the afternoon the tree draws on every wall.",
        body: "The family moved in at the end of summer. The courtyard is where the day begins and ends, and the tree’s shadow tells the time better than any clock in the house.",
      },
    ],
    placeholder: true,
  },
  {
    slug: "garden-house",
    name: "Garden House",
    kind: "Renovation & extension",
    year: "2024",
    threshold: "slot",
    photo: "archi01",
    focus: "47% 50%",
    hook: "An old garden house, opened to the palms it once turned its back on.",
    facts: [
      { label: "Location", value: "Garden suburb" },
      { label: "Area", value: "410 m², of which 150 m² new" },
      { label: "Scope", value: "Architecture, interiors" },
      { label: "Timeline", value: "2022 – 2024" },
    ],
    lead: "An old garden house, opened to the palms it once turned its back on. The new rooms stand between stone piers, two storeys tall.",
    story: [
      {
        part: "The site",
        heading: "A closed house in an open garden.",
        body: "The house faced the street and showed the garden its smallest windows. The garden, planted by the owner’s grandparents, had become the best room the family could not see.",
        image: { photo: "archi01", focus: "12% 92%", zoom: 1.6, caption: "Stepping stones across the lawn, kept where they were" },
      },
      {
        part: "The idea",
        heading: "Turn the house around without taking it down.",
        body: "The garden side is rebuilt as a row of tall stone piers with timber glazing between them, so the living rooms open to the palms on two floors.",
        image: { photo: "archi01", focus: "52% 38%", zoom: 1.7, caption: "Stone piers and timber glazing, two storeys tall" },
      },
      {
        part: "The making",
        heading: "Stone from the old walls, reused in the new piers.",
        body: "The garden walls we took down went into the piers, laid by the same masons, so the new face of the house is made of the old one.",
        image: { photo: "archi01", focus: "62% 30%", zoom: 2.3 },
      },
      {
        part: "Living in it",
        heading: "At dusk the house glows like a lantern among the trees.",
        body: "The family now lives on the garden side of the house. The street side has become the quiet part: a study, a library, the guest rooms.",
      },
    ],
    placeholder: true,
  },
  {
    slug: "pavilion-house",
    name: "Pavilion House",
    kind: "New residence",
    year: "2025",
    threshold: "band",
    photo: "projectPavilion",
    focus: "56% 46%",
    hook: "One long roof, set low so the hills stay in view from every room.",
    facts: [
      { label: "Location", value: "Rural hillside" },
      { label: "Area", value: "380 m² on one floor" },
      { label: "Scope", value: "Architecture, landscape, interiors" },
      { label: "Status", value: "In design" },
    ],
    lead: "One long roof, set low so the hills stay in view from every room. Beneath it, the rooms are as open as the weather allows.",
    story: [
      {
        part: "The site",
        heading: "A ridge with a view in every direction, and wind from all of them.",
        body: "The plot runs along a ridge of dry grasses. The view is the house’s reason to exist; the wind is its first problem.",
        image: { photo: "projectPavilion", focus: "18% 92%", zoom: 1.7, caption: "Gravel and low grasses, planted to need no water" },
      },
      {
        part: "The idea",
        heading: "A roof first, and the rooms tucked beneath it.",
        body: "A single thin roof shelters a stone terrace and a run of glass rooms. Its overhang is set by the summer sun: shade at noon, light all winter.",
        image: { photo: "projectPavilion", focus: "62% 34%", zoom: 1.6 },
      },
      {
        part: "The making",
        heading: "A plinth of local stone, and steel kept as thin as it can be.",
        body: "The terrace and the walls behind the house are of local stone; the roof rests on slender columns, so from inside the structure almost disappears.",
        image: { photo: "projectPavilion", focus: "72% 52%", zoom: 2.2 },
      },
      {
        part: "Living in it",
        heading: "A house that is mostly terrace.",
        body: "Most of the year the glass slides away and the living room becomes the terrace. The hills do the rest.",
      },
    ],
    placeholder: true,
  },
  {
    slug: "marble-hall",
    name: "Marble Hall",
    kind: "Interior architecture",
    year: "2023",
    threshold: "window",
    photo: "archi02",
    focus: "38% 50%",
    hook: "A hall of book-matched marble, where the stair is the first thing you meet.",
    facts: [
      { label: "Location", value: "City residence" },
      { label: "Area", value: "Entrance hall and stair, three floors" },
      { label: "Scope", value: "Interior architecture, joinery" },
      { label: "Timeline", value: "2022 – 2023" },
    ],
    lead: "A hall of book-matched marble, where the stair is the first thing you meet. Three floors are joined by one material and one gesture.",
    story: [
      {
        part: "The site",
        heading: "A dark stairwell at the centre of a fine house.",
        body: "The house had generous rooms and a hall that apologised for itself: narrow, unlit, a stair squeezed against the wall.",
        image: { photo: "archi02", focus: "20% 80%", zoom: 1.6, caption: "Timber treads, cantilevered from the wall" },
      },
      {
        part: "The idea",
        heading: "Make the hall the house’s best room.",
        body: "The stair moved to the wall that gets the light, and the hall opened up through all three floors, lined in a single marble so the eye travels up with you.",
        image: { photo: "archi02", focus: "64% 30%", zoom: 1.7 },
      },
      {
        part: "The making",
        heading: "Slabs from one block, opened like the pages of a book.",
        body: "Each pair of panels was cut from neighbouring slices of the same block and set as mirror images, so the veins meet at every joint.",
        image: { photo: "archi02", focus: "72% 22%", zoom: 2.4, caption: "Book-matched marble, walnut above" },
      },
      {
        part: "Living in it",
        heading: "Now the house begins at the front door.",
        body: "Guests are met by light from three floors up. The family says they use the stair more than the lift, which was the point.",
      },
    ],
    placeholder: true,
  },
];

export const projectBySlug = (slug: string) => architectureProjects.find((p) => p.slug === slug);
