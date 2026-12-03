import { defineConfig, devices } from "playwright/test";

const externalServer = process.env.GITARRENPLAN_TEST_URL;
const baseURL = externalServer || "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: "line",
  use: {
    baseURL,
    reducedMotion: "reduce",
    trace: "retain-on-failure"
  },
  projects: [{
    name: "chromium",
    use: { ...devices["Desktop Chrome"] }
  }],
  webServer: externalServer ? undefined : {
    command: "python3 -m http.server 4173 --bind 127.0.0.1",
    url: baseURL,
    reuseExistingServer: !process.env.CI
  }
});
