import type { StaticImageData } from "next/image";

import caneBench from "@/assets/photos/it-cane-bench.jpg";
import daybed from "@/assets/photos/it-daybed.jpg";
import diningTable from "@/assets/photos/it-dining-table.jpg";
import hourglassTable from "@/assets/photos/it-hourglass-table.jpg";
import livingRoom from "@/assets/photos/it-living-room.jpg";
import readingChair from "@/assets/photos/it-reading-chair.jpg";
import sideTable from "@/assets/photos/it-side-table.jpg";
import vanity from "@/assets/photos/it-vanity.jpg";
import velvetChairs from "@/assets/photos/it-velvet-chairs.jpg";

/*
 * The homepage's contact chapter (2026-12-22): one sentence, "Let's make it yours.", in which the word
 * "it" opens into a tall window, whose picture keeps turning through rooms and pieces while in view.
 *
 * Pictures: the owner's campaign images (temporary reference material), whole (3:4); the window crops
 * them around their `focus`. None repeats a photograph met earlier on the page, and they alternate
 * light rooms with rich ones so that each turn is seen. Copy is provisional: the reply time is to be confirmed by the studio.
 */

/** A picture "it" can become. Its alt text is kept for the image itself; the frame is hidden from
 *  assistive technology, where the sentence reads simply "Let’s make it yours." */
export interface ItPicture {
  name: string;
  src: StaticImageData;
  alt: string;
  /** What the window keeps in view when it crops the picture (object-position). */
  focus: string;
}

export const contact = {
  title: { before: "Let’s make", it: "it", after: "yours." },
  // "large or small" is kept together (no-break spaces), so the lead breaks at its pause, after "small,".
  lead: "Whatever you have in mind, large\u00a0or\u00a0small, we would be glad to hear about it.",
  reply: "We reply within two working days, and meet you on site, in the studio or by video.",
  /** Until the contact page exists, the way in leads to the studio's details in the footer. */
  link: { label: "Get in touch", href: "#contact" },
  its: [
    { name: "a reading chair", src: readingChair, alt: "A green velvet armchair by a lamp and a wall of books", focus: "62% 66%" },
    { name: "a living room", src: livingRoom, alt: "A curved bouclé sofa in a sunlit living room", focus: "58% 60%" },
    { name: "a pair of velvet chairs", src: velvetChairs, alt: "Two terracotta velvet chairs in a walnut-panelled room", focus: "0% 62%" },
    { name: "a travertine vanity", src: vanity, alt: "A travertine vanity and a bouclé stool in soft light", focus: "62% 62%" },
    { name: "a table set for friends", src: diningTable, alt: "An oval travertine table set with candles and flowers", focus: "48% 62%" },
    { name: "a cane bench", src: caneBench, alt: "An olive velvet bench on a cane-wrapped walnut base", focus: "40% 78%" },
    { name: "a side table", src: sideTable, alt: "A walnut side table with a bonsai beside someone reading", focus: "46% 54%" },
    { name: "a side table on terracotta", src: hourglassTable, alt: "A black side table and a cream armchair against a terracotta wall", focus: "42% 50%" },
    { name: "a daybed", src: daybed, alt: "A taupe bouclé daybed on a carved walnut base, in leaf shadow", focus: "56% 86%" },
  ] satisfies ItPicture[],
};
