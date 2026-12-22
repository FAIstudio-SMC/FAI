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
  // Contact leads to the studio's details (the footer); its chapter begins with the invitation above them.
  { label: "Contact", href: "#contact", from: "#consultation" },
] as const;

export const hero = {
  descriptor: ["Architecture · Interior Design · Furniture", "Spaces to inhabit. Objects to keep."],
};

export const studio = {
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

// The contact chapter's copy: see content/contact.ts (2026-12-22).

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

