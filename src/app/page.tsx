import { SiteFooter } from "@/components/footer/SiteFooter";
import { SiteHeader } from "@/components/header/SiteHeader";
import { HeroCover } from "@/components/hero/HeroCover";
import { LineHouse } from "@/components/experiences/line-house/LineHouse";
import { OpeningSequence } from "@/components/intro/OpeningSequence";
import { ScrollChoreography } from "@/components/motion/ScrollChoreography";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
import { ArchitectureShowcase } from "@/components/sections/ArchitectureShowcase";
import { Invitation } from "@/components/sections/contact/Invitation";
import { CourtyardWalk } from "@/components/sections/interiors/CourtyardWalk";
import { ObjectsToKeep } from "@/components/sections/objects/ObjectsToKeep";
import { StudioStatement } from "@/components/sections/StudioStatement";
import { WholeDesign } from "@/components/sections/whole-design/WholeDesign";

export default function Home() {
  return (
    <>
      <OpeningSequence />
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        <HeroCover />
        <StudioStatement />
        {/* Line House: from a line to a place (a concept; it says so at its close). The earlier house is kept: experiences/line-to-place. */}
        <LineHouse />
        {/* Right there with you, for the whole design: uncovered by Line House, a plan built and furnished. */}
        <WholeDesign />
        <ArchitectureShowcase />
        {/* Interiors: one walk through the courtyard house in the visitor’s colours, a scroll from place to place (the earlier ones are kept: ResidenceWalk.tsx, LoftWalk.tsx, ColourRooms.tsx). */}
        <CourtyardWalk />
        {/* Objects to keep: two pieces met alone, then four from the collection sideways, then the way in. */}
        <ObjectsToKeep />
        {/* Contact: a whole screen, "Let’s make it yours.", where "it" opens into a window that keeps turning; one way in. The page rests on it. */}
        <Invitation />
      </main>
      {/* The contact chapter just above invites; the footer signs off with the studio's own line. */}
      <SiteFooter closing="signature" />
      <ScrollChoreography />
      {/* Lenis: decided after measured evaluation (see docs/DESIGN.md, V2). */}
      <SmoothScroll enabledByDefault />
    </>
  );
}
