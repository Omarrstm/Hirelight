import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// `vitest run`            -> offline unit tests (no network, no spend)
// `vitest run --mode live` -> tests/live: real Claude calls (npm run test:ai)
export default defineConfig(({ mode }) => {
  const live = mode === "live";
  return {
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
        // `server-only` throws outside a React Server bundle; in tests it's a no-op.
        "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
      },
    },
    test: {
      environment: "node",
      // Only vitest suites. The Supabase security tests (tests/*.test.mjs) stay on `node --test`.
      include: live ? ["tests/live/**/*.test.ts"] : ["tests/unit/**/*.test.ts"],
      testTimeout: live ? 180_000 : 20_000,
    },
  };
});
