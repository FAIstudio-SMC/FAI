import { defineConfig } from "@playwright/test";

/*
 * Browser checks for the homepage prototype.
 *   npm run test:e2e   functional acceptance checks (tests/acceptance.spec.ts)
 *   npm run shots      visual evidence -> docs/evidence/v2 (tests/visual.spec.ts)
 * By default a production build is started on PORT (3100). Point BASE_URL at an
 * already running server (e.g. http://localhost:3000 for `npm run dev`) to reuse it.
 * Uses the locally installed Google Chrome; set PW_CHANNEL="" to use Playwright's
 * bundled Chromium instead (requires `npx playwright install chromium`).
 */
const PORT = Number(process.env.PORT ?? 3100);
const channel = process.env.PW_CHANNEL ?? "chrome";

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.BASE_URL ?? `http://localhost:${PORT}`,
    ...(channel ? { channel } : {}),
    trace: "retain-on-failure",
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: `npm run build && npx next start -p ${PORT}`,
        url: `http://localhost:${PORT}`,
        reuseExistingServer: true,
        timeout: 300_000,
      },
});
