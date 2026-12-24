import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    // Posters and backdrops come straight from TMDB's image server.
    remotePatterns: [{ protocol: "https", hostname: "image.tmdb.org", pathname: "/t/p/**" }],
    // The widths a picture can be asked for. These are the usual ones plus 2560, so a still across a
    // 2560 pixel screen is a file of that width and not the 3840 one.
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 2560, 3840],
  },
  experimental: {
    // Loads only the icons we use from the icon set, not all of them.
    optimizePackageImports: ["@phosphor-icons/react"],
  },
  /**
   * A person's profile is at /@username, and its pages are in app/(app)/people/[username]: a folder whose name
   * starts with "@" means something else to Next.js (a slot), so the "@" address is handed to the plain one.
   * The address bar keeps the "@". The sign-in gate (proxy.ts) runs before this, on the address as it was typed.
   * A signed-out visitor never reaches this: the gate hands them the public version of the page (app/visitor).
   */
  async rewrites() {
    return [
      { source: "/@:username", destination: "/people/:username" },
      { source: "/@:username/:screen*", destination: "/people/:username/:screen*" },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
