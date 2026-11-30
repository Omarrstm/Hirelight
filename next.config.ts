import type { NextConfig } from "next";
import { isAiMockEnabled } from "./src/lib/ai/mock-guard";

// Fail fast: `next build` / `next start` refuse to run with AI_MOCK=1.
isAiMockEnabled();

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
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
