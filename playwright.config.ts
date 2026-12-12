import { defineConfig, devices } from "@playwright/test";

import { APP_NAME } from "./src/brand.ts";

// The tests run against the production build, served under the same sub-path as on
// GitHub Pages, so a wrong asset path fails here and not after a deploy.
const PORT = 4319;
const BASE_PATH = `/${APP_NAME}/`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}${BASE_PATH}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `pnpm build && pnpm preview --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}${BASE_PATH}`,
    reuseExistingServer: false,
    env: { BASE_PATH },
    timeout: 120_000,
  },
});
