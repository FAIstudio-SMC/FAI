import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Keep visual review captures free of the dev overlay badge.
  devIndicators: false,
  images: {
    formats: ["image/avif", "image/webp"],
    // 80 for editorial photography; 75 kept as the framework default.
    qualities: [75, 80],
  },
};

export default nextConfig;
