import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  retries: 0,
  use: {
    headless: true,
    // The fixture captures masked failures and traces only after sign-in/pairing.
    trace: "off",
    channel: process.env.PW_CHANNEL,
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
