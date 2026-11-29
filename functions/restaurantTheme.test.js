import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DEFAULT_RESTAURANT_THEME_ID, RESTAURANT_THEME_IDS, publicRestaurantThemeId } from "./restaurantTheme.js";

test("restaurant themes match the data contract and fall back safely", () => {
  const source = readFileSync(new URL("../packages/firebase-data/src/restaurantTheme.ts", import.meta.url), "utf8");
  const declared = [...source.matchAll(/"([a-z0-9-]+)"/g)].map((match) => match[1])
    .filter((id) => id !== "gaia-bronze" || source.includes(`"${id}"`));
  for (const id of RESTAURANT_THEME_IDS) {
    assert.equal(source.includes(`"${id}"`), true, id);
  }
  assert.equal(new Set(declared.filter((id) => RESTAURANT_THEME_IDS.includes(id))).size, RESTAURANT_THEME_IDS.length);
  assert.equal(DEFAULT_RESTAURANT_THEME_ID, "gaia-bronze");
  assert.equal(publicRestaurantThemeId("forest-gold"), "forest-gold");
  assert.equal(publicRestaurantThemeId(undefined), "gaia-bronze");
  assert.equal(publicRestaurantThemeId("neon"), "gaia-bronze");
});
