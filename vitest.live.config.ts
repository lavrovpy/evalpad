import { defineConfig } from "vitest/config";

// Live model checks. They spend a real request, so they run only on `pnpm test:live`
// with LIVE_BASE_URL, LIVE_API_KEY and LIVE_MODEL set.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/live/**/*.test.ts"],
    testTimeout: 120_000,
  },
});
