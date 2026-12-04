import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    remotePatterns: [{ protocol: "https", hostname: "media.valorant-api.com" }],
  },
  // three + drei ship ESM that Next should bundle rather than externalize.
  transpilePackages: ["three"],
  // Don't write ISR/prerender output back into .next/server (breaks with EROFS on a
  // read-only root filesystem). Cache stays in memory; .next/cache can be a tmpfs.
  experimental: {
    isrFlushToDisk: false,
  },
};

export default nextConfig;
