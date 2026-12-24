import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./staging",
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report-staging" }]],
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  retries: 0,
  fullyParallel: false,
  use: {
    headless: true,
    trace: "off",
    screenshot: "off",
    video: "off",
    channel: process.env.PW_CHANNEL ?? (process.platform === "win32" ? "msedge" : undefined),
    baseURL: process.env.STAGING_HTTPS_ORIGIN ?? "https://voiceiotwaiter.web.app",
  },
  projects: [{ name: "staging-chromium", use: { browserName: "chromium" } }],
});
