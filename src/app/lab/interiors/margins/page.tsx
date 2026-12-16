import type { Metadata } from "next";

import { DemoFrame } from "../DemoFrame";
import { Margins } from "./Margins";

export const metadata: Metadata = {
  title: "Interiors · C, Margins — demo · FAI STUDIO",
  robots: { index: false, follow: false },
};

export default function MarginsDemo() {
  return (
    <DemoFrame current="margins">
      <Margins />
    </DemoFrame>
  );
}
