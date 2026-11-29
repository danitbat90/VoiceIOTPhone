/** Keep in sync with packages/i18n/src/palettes.ts, functions/restaurantTheme.js, and firestore.rules. */
export const RESTAURANT_THEME_IDS = [
  "gaia-bronze",
  "navy-champagne",
  "mocha-luxury",
  "forest-gold",
  "burgundy-elegance",
  "black-silver",
  "sage-sand",
  "midnight-plum",
  "terracotta-caramel",
  "petrol-copper",
  "midnight-pearl",
  "olive-limestone",
  "aubergine-rose",
  "cobalt-porcelain",
  "noir-bronze",
  "blue-mist",
  "champagne-blush",
] as const;

export type RestaurantThemeId = (typeof RESTAURANT_THEME_IDS)[number];

export const DEFAULT_RESTAURANT_THEME_ID: RestaurantThemeId = "gaia-bronze";

export function isRestaurantThemeId(value: unknown): value is RestaurantThemeId {
  return typeof value === "string" && (RESTAURANT_THEME_IDS as readonly string[]).includes(value);
}

export function normalizeRestaurantThemeId(value: unknown): RestaurantThemeId {
  return isRestaurantThemeId(value) ? value : DEFAULT_RESTAURANT_THEME_ID;
}

export function canEditRestaurantTheme(role: string): boolean {
  return role === "PLATFORM_ADMIN" || role === "RESTAURANT_OWNER";
}
