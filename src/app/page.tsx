import { SiteFooter } from "@/components/footer/SiteFooter";
import { SiteHeader } from "@/components/header/SiteHeader";
import { HeroCover } from "@/components/hero/HeroCover";
import { LineToPlaceMotion } from "@/components/experiences/line-to-place/motion/LineToPlaceMotion";
import { OpeningSequence } from "@/components/intro/OpeningSequence";
import { ScrollChoreography } from "@/components/motion/ScrollChoreography";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
import { ArchitectureShowcase } from "@/components/sections/ArchitectureShowcase";
import { Invitation } from "@/components/sections/contact/Invitation";
import { ResidenceWalk } from "@/components/sections/interiors/ResidenceWalk";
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
        {/* Line House: from a line to a place (an unbuilt concept; it says so at its close). */}
        <LineToPlaceMotion variant="home" />
        {/* Right there with you, for the whole design: uncovered by Line House, a plan built and furnished. */}
        <WholeDesign />
        <ArchitectureShowcase />
        {/* Interiors: one walk through one house in the visitor’s colours, a scroll from place to place (the earlier ones are kept: LoftWalk.tsx, ColourRooms.tsx). */}
        <ResidenceWalk />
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
