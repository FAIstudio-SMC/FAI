import type { SVGProps } from "react";

import type { Threshold } from "@/content/architecture-projects";

/* Each house's way in, drawn small: its opening's own shape (see ArchitectureShowcase). */
const SHAPES: Record<Threshold, string> = {
  arch: "M1 29V10a9 9 0 0 1 18 0v19z",
  slot: "M1 29V1h8v28z",
  band: "M1 22V10h32v12z",
  window: "M1 24V4h20v20z",
};
const BOX: Record<Threshold, string> = { arch: "0 0 20 30", slot: "0 0 10 30", band: "0 0 34 30", window: "0 0 22 30" };

export function ThresholdGlyph({ threshold, ...rest }: { threshold: Threshold } & SVGProps<SVGSVGElement>) {
  return (
    <svg {...rest} viewBox={BOX[threshold]} aria-hidden="true" focusable="false">
      <path d={SHAPES[threshold]} />
    </svg>
  );
}
