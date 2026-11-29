/** Keep in sync with packages/firebase-data/src/restaurantTheme.ts and firestore.rules. */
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
];

export const DEFAULT_RESTAURANT_THEME_ID = "gaia-bronze";

export function publicRestaurantThemeId(value) {
  return RESTAURANT_THEME_IDS.includes(value) ? value : DEFAULT_RESTAURANT_THEME_ID;
}
