import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "browser",
  workers: 1,
  timeout: 45000,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:4197",
    viewport: { width: 1440, height: 900 },
    channel: "chrome",
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
    actionTimeout: 4000,
  },
});
