import { defineConfig } from "@playwright/test";

export default defineConfig({
  timeout: 90_000,
  retries: 0,
  use: {
    headless: true,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
