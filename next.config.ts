import type { NextConfig } from "next";

// cacheComponents is intentionally OFF: this app is fully dynamic (sessions,
// live DB data), and we don't want prerendering fights with cookies().
const nextConfig: NextConfig = {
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
