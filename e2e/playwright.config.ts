import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  reporter: [["list"], ["html", { open: "never" }]],
  // Each menu write fans out to local Firebase trigger processes.
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  retries: 0,
  use: {
    headless: true,
    // The fixture captures masked failures and traces only after sign-in/pairing.
    trace: "off",
    channel: process.env.PW_CHANNEL ?? (process.platform === "win32" ? "msedge" : undefined),
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
