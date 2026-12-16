import type { Metadata } from "next";

import { DemoFrame } from "../DemoFrame";
import { InHand } from "./InHand";

export const metadata: Metadata = {
  title: "Interiors · A, In hand — demo · FAI STUDIO",
  robots: { index: false, follow: false },
};

export default function InHandDemo() {
  return (
    <DemoFrame current="in-hand">
      <InHand />
    </DemoFrame>
  );
}
