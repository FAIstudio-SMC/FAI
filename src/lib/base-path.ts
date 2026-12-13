/*
 * Where the site lives. Locally and on a root domain, at "/"; on GitHub Pages, under the
 * repository's path ("/FAI"). next.config sets NEXT_PUBLIC_BASE_PATH (and a trailing slash
 * for the static export) from the Pages workflow; next/link, static image imports and the
 * framework's own files follow it by themselves, but plain root-relative URLs (an <a href>,
 * a fetched file, a string image src, a texture) must be given it with these helpers.
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const TRAILING_SLASH = process.env.NEXT_PUBLIC_TRAILING_SLASH === "1";

/** A file in public/, e.g. withBase("/images/plan.webp"). */
export const withBase = (path: string) => `${BASE_PATH}${path}`;

/** A page of the site, e.g. pageHref("/architecture/courtyard-house") or pageHref("/#consultation"). */
export function pageHref(path: string) {
  const [route, hash] = path.split("#");
  const slashed = TRAILING_SLASH && !route.endsWith("/") ? `${route}/` : route;
  return `${BASE_PATH}${slashed}${hash !== undefined ? `#${hash}` : ""}`;
}
