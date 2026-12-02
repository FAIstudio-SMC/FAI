import { SiteFooter } from "@/components/footer/SiteFooter";
import { SiteHeader } from "@/components/header/SiteHeader";
import { HeroCover } from "@/components/hero/HeroCover";
import { OpeningSequence } from "@/components/intro/OpeningSequence";
import { ScrollChoreography } from "@/components/motion/ScrollChoreography";
import { ArchitectureShowcase } from "@/components/sections/ArchitectureShowcase";
import { Consultation } from "@/components/sections/Consultation";
import { FurnitureCollection } from "@/components/sections/FurnitureCollection";
import { InteriorsShowcase } from "@/components/sections/InteriorsShowcase";
import { StudioStatement } from "@/components/sections/StudioStatement";

export default function Home() {
  return (
    <>
      <OpeningSequence />
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        <HeroCover />
        <StudioStatement />
        <ArchitectureShowcase />
        <InteriorsShowcase />
        <FurnitureCollection />
        <Consultation />
      </main>
      <SiteFooter />
      <ScrollChoreography />
    </>
  );
}
