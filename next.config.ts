import type { NextConfig } from "next";

/*
 * GitHub Pages: the deploy workflow sets PAGES_BASE_PATH (e.g. "/FAI"), and the site is built
 * as a static export under that path: plain files, a page per route (with a trailing slash, so
 * each is a folder with its index.html), and images served as prepared (Pages has no image
 * service). Cache Components (and the Partial Prefetching that needs it) are left off there: a
 * static export cannot carry them, and every page here is fully static anyway. Unset (local
 * development, `next build`), nothing here changes.
 */
const pagesBase = process.env.PAGES_BASE_PATH;
const forPages = pagesBase !== undefined;

const nextConfig: NextConfig = {
  cacheComponents: !forPages,
  partialPrefetching: !forPages,
  // Keep visual review captures free of the dev overlay badge.
  devIndicators: false,
  images: {
    formats: ["image/avif", "image/webp"],
    // 80 for editorial photography; 75 kept as the framework default.
    qualities: [75, 80],
    ...(forPages ? { unoptimized: true } : {}),
  },
  ...(forPages ? { output: "export" as const, basePath: pagesBase, trailingSlash: true } : {}),
  env: {
    NEXT_PUBLIC_BASE_PATH: forPages ? pagesBase : "",
    NEXT_PUBLIC_TRAILING_SLASH: forPages ? "1" : "",
  },
};

export default nextConfig;
