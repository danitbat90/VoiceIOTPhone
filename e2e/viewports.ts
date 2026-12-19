import type { Page } from "@playwright/test";
import { expect, type Gaia } from "./fixtures";

const languages = [
  ["he", "עברית"], ["en", "English"], ["ar", "العربية"],
  ["ru", "Русский"], ["es", "Español"], ["fr", "Français"],
] as const;
const palettes = ["gaia-bronze", "forest-gold", "navy-champagne"] as const;
export const screens = [
  [320, 568], [360, 800], [375, 812], [390, 844], [412, 915], [430, 932],
  [768, 1024], [1024, 768], [1280, 800], [1366, 768], [1440, 900], [1920, 1080],
].map(([width, height], i) => {
  const [locale, language] = languages[i % languages.length];
  const theme = (i + Math.floor(i / languages.length)) % 2 ? "dark" as const : "light" as const;
  const palette = palettes[(i + Math.floor(i / languages.length)) % palettes.length];
  return { width, height, locale, language, theme, palette, name: `${width}x${height}-${locale}-${palette}-${theme}` };
});

export async function renderJoin(gaia: Gaia, screen: typeof screens[number]) {
  const manager = await gaia.actor("manager");
  await gaia.restaurant.update({ themeId: screen.palette });
  await manager.call("openTableSession", { tableId: gaia.tableId, guestLimit: 4 });
  const page = await gaia.scan(screen.locale, screen.theme);
  await page.setViewportSize({ width: screen.width, height: screen.height });
  await expect(page.locator("#guest-display-name")).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return page;
}

export async function assertWidth(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(overflow, `${label}: horizontal page overflow in px`).toBeLessThanOrEqual(1);
}
