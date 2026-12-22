import type { Metadata } from "next";

import { pageHref } from "@/lib/base-path";

import { AsYouSay } from "./AsYouSay";

export const metadata: Metadata = {
  title: "Interiors · As you say — demo · FAI STUDIO",
  robots: { index: false, follow: false },
};

export default function AsYouSayDemo() {
  return (
    <main id="main" tabIndex={-1}>
      <AsYouSay contactHref={pageHref("/#consultation")} />
    </main>
  );
}
