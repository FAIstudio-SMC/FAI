import type { Metadata, Viewport } from "next";
import { preload } from "react-dom";

import { logoAsset } from "@/components/brand/BrandLogo";
import { CustomCursor } from "@/components/cursor/CustomCursor";
import { gtAmerica, ivarFine } from "@/styles/fonts";

import "@/styles/tokens.css";
import "@/styles/typography.css";
import "@/styles/layout.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "FAI STUDIO — Architecture, Interiors & Furniture",
  description:
    "FAI STUDIO designs buildings, the interiors within them and the furniture that completes them. Spaces to inhabit. Objects to keep.",
};

export const viewport: Viewport = {
  themeColor: "#f5f1e9",
};

/*
 * Runs before first paint. Decides whether the opening sequence plays, so the
 * cover is either painted from the very first frame or never painted at all.
 * No attribute (static page) when: reduced motion, already seen this session,
 * a deep link (#section), or scripts unavailable.
 */
const INTRO_DECISION = `(function(){var d=document.documentElement;try{var r=window.matchMedia("(prefers-reduced-motion: reduce)").matches,s=!1;try{s=sessionStorage.getItem("fai:intro-seen")==="1"}catch(e){}var h=location.hash&&location.hash.length>1;if(!r&&!s&&!h){d.setAttribute("data-intro","pending");if("scrollRestoration"in history)history.scrollRestoration="manual"}}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  // The opening shows the logo within the first frames: fetch its mask early.
  // CSS mask images are fetched in CORS mode, so the preload must match.
  preload(logoAsset.src, { as: "image", fetchPriority: "high", crossOrigin: "anonymous" });

  return (
    <html lang="en" className={`${ivarFine.variable} ${gtAmerica.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_DECISION }} />
      </head>
      <body>
        {children}
        <CustomCursor />
      </body>
    </html>
  );
}
