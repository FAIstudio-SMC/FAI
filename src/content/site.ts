/*
 * Homepage copy and navigation. Provisional: confirm services, product names
 * and contact details with the studio. Anything marked `placeholder` must be
 * replaced before launch and is visibly labelled in the interface.
 */

export const navItems = [
  { label: "Studio", href: "#studio" },
  { label: "Architecture", href: "#architecture" },
  { label: "Interiors", href: "#interiors" },
  { label: "Furniture", href: "#furniture" },
  { label: "Contact", href: "#contact" },
] as const;

export const hero = {
  descriptor: ["Architecture · Interior Design · Furniture", "Spaces to inhabit. Objects to keep."],
};

export const studio = {
  index: "01",
  label: "Studio",
  statementLines: ["High-End", "Interiors &", "Exteriors"],
  body: "From the first line to the final crafted detail, FAI creates spaces that feel entirely your own.",
  disciplines: [
    { label: "Architecture", href: "#architecture" },
    { label: "Interior design", href: "#interiors" },
    { label: "Curated furniture", href: "#furniture" },
  ],
};

// Architecture: see content/architecture-projects.ts (the chapter and its houses, 2026-12-13).

export const interiors = {
  index: "03",
  label: "Interiors",
  title: "Interiors",
  lead: "Rooms composed around the way they are lived in.",
  body: "Where the morning light falls, what the hand touches first, how a hallway slows you down. We plan layouts, specify every surface and fitting, and oversee joinery and installation until the room is ready to use.",
  materials: ["Lime plaster", "Travertine", "Walnut", "Linen", "Brushed bronze"],
  link: { label: "Plan an interior", href: "#consultation" },
  captions: {
    room: "Living room — stone wall, linen upholstery",
    detail: "Cantilevered treads, hand-laid stone",
  },
};

export const furniture = {
  index: "04",
  label: "Furniture",
  title: "Objects to keep",
  intro: "A curated collection chosen for craft, proportion and patience with time. Each piece can be specified within our interiors or ordered on its own.",
  link: { label: "Request the collection catalogue", href: "#consultation" },
  /** Sample pieces illustrated with temporary stock imagery — not FAI products. */
  items: [
    { photo: "caneChair", name: "Hoop lounge chair", material: "Solid timber frame, hand-woven cord" },
    { photo: "armchair", name: "Tailored armchair", material: "Cream leather, dark-stained legs" },
    { photo: "sofa", name: "Low velvet sofa", material: "Blush velvet, piped seams" },
  ] as const,
};

export const consultation = {
  index: "05",
  label: "Consultation",
  title: "Begin with a conversation.",
  lead: "Every commission starts with a consultation — on site, in the studio or by video call. We listen, look and measure before we draw.",
  steps: [
    { n: "01", title: "Consultation", text: "We walk the site or the rooms with you and agree on what the project truly needs." },
    { n: "02", title: "Concept", text: "Plans, materials and furniture are developed together as a single proposal." },
    { n: "03", title: "Delivery", text: "We coordinate builders, makers and installers until the final object is in place." },
  ],
  link: { label: "Arrange a consultation", href: "#contact" },
};

export const footer = {
  // Non-breaking space keeps "a room" together on the second line.
  cta: "Begin with a site, a room or a single chair.",
  intro: "Tell us about the place you want to make.",
  index: [
    { label: "Studio", href: "#studio" },
    { label: "Architecture", href: "#architecture" },
    { label: "Interiors", href: "#interiors" },
    { label: "Furniture", href: "#furniture" },
    { label: "Consultation", href: "#consultation" },
  ],
  contact: [
    { label: "Email", value: "To be confirmed", placeholder: true },
    { label: "Telephone", value: "To be confirmed", placeholder: true },
  ],
  social: [
    { label: "Instagram", placeholder: true },
    { label: "Pinterest", placeholder: true },
  ],
  legal: {
    copyright: "© 2026 FAI STUDIO",
    privacy: "Privacy policy",
    imagery: "Imagery shown is temporary reference material",
  },
};

