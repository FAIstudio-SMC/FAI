import type { Metadata, Viewport } from "next";
import { preload } from "react-dom";

import { logoAsset } from "@/components/brand/BrandLogo";
import { CustomCursor } from "@/components/cursor/CustomCursor";
import { BASE_PATH } from "@/lib/base-path";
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
 * Homepage only (other routes, such as prototypes under /lab, have no opening).
 * It plays on every full load of the homepage (the owner's call: not once per
 * session). Coming Back from a house's story (after stepping through its opening), there
 * is no opening (the return point is kept in that history entry's state): data-return holds the page, blank, until ThresholdBehaviour has put the wall
 * back where the visitor left it (released after 2.5s regardless).
 * No attribute (static page) when: reduced motion, a deep link (#section), Save-Data or a 2g-class connection, or scripts
 * unavailable. "3g" is deliberately not skipped: Chrome reports it for any
 * round trip ≥ 270ms, i.e. ordinary broadband far from the server; the CSS
 * choreography already protects genuinely slow loads. If the app bundle never
 * loads, the CSS choreography still runs and this script releases the page
 * (scroll) after 5.2s.
 */
/** The homepage's own paths (under the base path on GitHub Pages: "/FAI/"). */
const HOME_PATHS = [`${BASE_PATH}/`, BASE_PATH || "/", `${BASE_PATH}/index.html`];
const INTRO_DECISION = `(function(){var d=document.documentElement;try{var r=window.matchMedia("(prefers-reduced-motion: reduce)").matches,h=location.hash&&location.hash.length>1,c=navigator.connection,w=!!(c&&(c.saveData||/2g$/.test(c.effectiveType||"")));var home=${JSON.stringify(HOME_PATHS)}.indexOf(location.pathname)>-1,n=performance.getEntriesByType&&performance.getEntriesByType("navigation")[0],s=history.state&&history.state.faiReturn,b=home&&!!n&&n.type==="back_forward"&&!!s&&typeof s.door==="number";if(b){d.setAttribute("data-return",JSON.stringify(s));if("scrollRestoration"in history)history.scrollRestoration="manual";setTimeout(function(){d.setAttribute("data-return-shown","")},2500)}else if(home&&!r&&!h&&!w){d.setAttribute("data-intro","pending");if("scrollRestoration"in history)history.scrollRestoration="manual";setTimeout(function(){if(d.getAttribute("data-intro")==="pending")d.setAttribute("data-intro","done")},5200)}}catch(e){}})();`;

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
