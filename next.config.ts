import type { NextConfig } from "next";
import { isAiMockEnabled } from "./src/lib/ai/mock-guard";

// Fail fast: `next build` / `next start` (and any Vercel build) refuse to run with AI_MOCK=1.
isAiMockEnabled();

const nextConfig: NextConfig = {
  cacheComponents: true,
  // PDF export: load Chromium from node_modules at runtime instead of bundling it.
  serverExternalPackages: ["puppeteer-core", "@sparticuz/chromium", "puppeteer"],
  // Files the export routes read at runtime: the embedded PDF fonts and the Chromium binary.
  outputFileTracingIncludes: {
    "/api/export/**": ["./src/lib/export/fonts/**", "./node_modules/@sparticuz/chromium/bin/**"],
  },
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
