import type { Metadata } from "next";

import { DemoFrame } from "../DemoFrame";
import { RoomToHand } from "./RoomToHand";

export const metadata: Metadata = {
  title: "Interiors · B, Room to hand — demo · FAI STUDIO",
  robots: { index: false, follow: false },
};

export default function RoomToHandDemo() {
  return (
    <DemoFrame current="room-to-hand">
      <RoomToHand />
    </DemoFrame>
  );
}
