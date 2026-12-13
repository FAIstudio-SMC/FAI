import { SiteFooter } from "@/components/footer/SiteFooter";
import { SiteHeader } from "@/components/header/SiteHeader";
import { HeroCover } from "@/components/hero/HeroCover";
import { LineToPlaceMotion } from "@/components/experiences/line-to-place/motion/LineToPlaceMotion";
import { OpeningSequence } from "@/components/intro/OpeningSequence";
import { ScrollChoreography } from "@/components/motion/ScrollChoreography";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
import { ArchitectureShowcase } from "@/components/sections/ArchitectureShowcase";
import { Consultation } from "@/components/sections/Consultation";
import { FurnitureCollection } from "@/components/sections/FurnitureCollection";
import { InteriorsShowcase } from "@/components/sections/InteriorsShowcase";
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
        <InteriorsShowcase />
        <FurnitureCollection />
        <Consultation />
      </main>
      <SiteFooter />
      <ScrollChoreography />
      {/* Lenis: decided after measured evaluation (see docs/DESIGN.md, V2). */}
      <SmoothScroll enabledByDefault />
    </>
  );
}
