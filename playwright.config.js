import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  workers: 1,
  timeout: 30000,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: "http://127.0.0.1:8093",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    {
      name: "mobile",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: "python -m http.server 8093 --bind 127.0.0.1 --directory web",
    url: "http://127.0.0.1:8093",
    timeout: 10000,
    stdout: "ignore",
    stderr: "ignore",
  },
});
