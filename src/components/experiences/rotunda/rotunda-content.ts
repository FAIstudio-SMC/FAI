import { photos, type Photo } from "@/content/photos";

/*
 * The Rotunda — content. Rooms are ordered by the light they are seen in,
 * from morning to evening; the installation's sun follows the same day
 * (placement and choreography: rotunda-installation.ts).
 * Photographs are temporary reference imagery (see src/content/photos.ts):
 * names describe room types and design intent, never client projects.
 */
export interface RotundaRoom {
  photo: Photo;
  /** Short room name, shown in the gallery label. */
  name: string;
  /** One line of design thinking about the room. */
  note: string;
  materials: string[];
  /** Object-position style focus for the print's crop. */
  focus?: string;
}

export const rotunda = {
  index: "03",
  label: "Interiors",
  title: "Rooms, in the order light finds them.",
  lead: "Every interior we plan begins with how daylight moves through it. Step inside and follow one day around the room, from morning stone to evening timber.",
  rooms: [
    {
      photo: photos.heroRight,
      name: "Threshold",
      note: "A limewashed arch frames the climb; worn stone keeps its history.",
      materials: ["Limewash", "Stone"],
    },
    {
      photo: photos.heroLeft,
      name: "Hall",
      note: "A double height held between book-matched marble and walnut.",
      materials: ["Marble", "Walnut", "Glass"],
    },
    {
      photo: photos.int01Room,
      name: "Living",
      note: "Soft linen against a wall laid by hand, stone by stone.",
      materials: ["Linen", "Fieldstone"],
      focus: "50% 60%",
    },
    {
      photo: photos.int01Detail,
      name: "Stair",
      note: "Treads cantilevered from the stone, lighter than they look.",
      materials: ["Timber", "Stone", "Glass"],
    },
    {
      photo: photos.heroDetail,
      name: "Objects",
      note: "Ceramic and marble, placed where the afternoon settles.",
      materials: ["Ceramic", "Marble"],
    },
    {
      photo: photos.archi02,
      name: "Arrival",
      note: "Veined marble under a walnut ceiling: an arrival in quiet tones.",
      materials: ["Marble", "Walnut"],
    },
    {
      photo: photos.armchair,
      name: "Evening",
      note: "A leather chair turned towards the last light of the day.",
      materials: ["Leather", "Dark timber"],
    },
  ] satisfies RotundaRoom[],
};
