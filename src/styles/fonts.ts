import localFont from "next/font/local";

/*
 * Centralised font sources.
 *
 * The four files in public/fonts were supplied for permitted local design
 * evaluation only. They carry no licence metadata. Before any deployment,
 * replace them with licensed webfont files (Letters from Sweden: Ivar Fine;
 * Grilli Type: GT America) — only the paths below need to change.
 */

/** Editorial display face: masthead, statements, chapter titles. */
export const ivarFine = localFont({
  src: [{ path: "../../public/fonts/IvarFine-Light.woff2", weight: "300", style: "normal" }],
  variable: "--font-ivar",
  display: "swap",
  // next/font emits these unquoted: every name must be a valid identifier
  // sequence (e.g. "Bodoni 72" would invalidate the whole font-family value).
  fallback: ["Didot", "Times New Roman", "serif"],
  adjustFontFallback: "Times New Roman",
});

/** Supporting face: navigation, labels, body copy, interface. */
export const gtAmerica = localFont({
  src: [
    { path: "../../public/fonts/GTAmerica-Light.woff2", weight: "300", style: "normal" },
    { path: "../../public/fonts/GTAmerica-Regular.woff2", weight: "400", style: "normal" },
    { path: "../../public/fonts/GTAmerica-Medium.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-gt",
  display: "swap",
  fallback: ["Helvetica Neue", "Arial", "sans-serif"],
  adjustFontFallback: "Arial",
});
