import assert from "node:assert/strict";
import test from "node:test";
import { _resetMenuCatalogCacheForTests } from "./menuCatalogCache.js";
import { createAgentToolRuntime } from "./tools.js";

const RESTAURANT = "restaurant-catalog";
const BRANCH = "branch-a";
const OTHER_BRANCH = "branch-b";

function memoryDb(rowsByCollection) {
  return {
    collection(name) {
      const rows = rowsByCollection[name] ?? [];
      return {
        where(field, _op, value) {
          return {
            get: async () => ({
              docs: rows.filter((row) => row[field] === value).map((row) => ({
                id: row.id,
                data: () => row,
              })),
            }),
          };
        },
        doc(id) {
          const row = rows.find((entry) => entry.id === id);
          return {
            get: async () => ({
              exists: Boolean(row),
              data: () => row,
            }),
          };
        },
      };
    },
  };
}

function item(id, extra) {
  return {
    id,
    restaurantId: RESTAURANT,
    name: id,
    description: "",
    price: 20,
    currency: "ILS",
    available: true,
    ingredients: [`ingredient-${id}`],
    allergens: [`allergen-${id}`],
    ...extra,
  };
}

function catalogDb() {
  return memoryDb({
    menus: [
      { id: "menu-a", restaurantId: RESTAURANT, name: "Port", branchIds: [BRANCH], active: true },
      { id: "menu-b", restaurantId: RESTAURANT, name: "Other", branchIds: [OTHER_BRANCH], active: true },
      { id: "menu-paused", restaurantId: RESTAURANT, name: "Paused", branchIds: [BRANCH], active: false },
    ],
    menuCategories: [
      { id: "cat-a", restaurantId: RESTAURANT, menuId: "menu-a", name: "Starters", active: true },
      { id: "cat-b", restaurantId: RESTAURANT, menuId: "menu-b", name: "Mains", active: true },
      { id: "cat-paused", restaurantId: RESTAURANT, menuId: "menu-a", name: "Old", active: false },
      { id: "cat-paused-menu", restaurantId: RESTAURANT, menuId: "menu-paused", name: "Closed", active: true },
    ],
    menuItems: [
      item("hummus", { menuId: "menu-a", categoryId: "cat-a", name: "Hummus", price: 32, ingredients: ["chickpeas"] }),
      item("secret-steak", {
        menuId: "menu-b", categoryId: "cat-b", name: "Secret Steak", price: 90,
        ingredients: ["secret-cut"], allergens: ["secret-allergen"],
      }),
      item("paused-menu-dish", { menuId: "menu-paused", categoryId: "cat-paused-menu", name: "Paused Menu Dish" }),
      item("paused-category-dish", { menuId: "menu-a", categoryId: "cat-paused", name: "Paused Category Dish" }),
      item("inactive-dish", { menuId: "menu-a", categoryId: "cat-a", name: "Inactive Dish", available: false }),
      item("branch-off-dish", { menuId: "menu-a", categoryId: "cat-a", name: "Branch Off Dish", ingredients: ["hidden-herb"] }),
      item("foreign-dish", {
        restaurantId: "restaurant-other", menuId: "menu-foreign", categoryId: "cat-foreign",
        name: "Foreign Dish", ingredients: ["foreign-spice"], price: 11,
      }),
    ],
    modifierGroups: [
      {
        id: "mods-hummus",
        restaurantId: RESTAURANT,
        menuItemId: "hummus",
        name: "Extras",
        required: false,
        minSelections: 0,
        maxSelections: 1,
        options: [{ id: "olive-oil", name: "Olive oil", priceDelta: 2, available: true }],
      },
      {
        id: "mods-secret",
        restaurantId: RESTAURANT,
        menuItemId: "secret-steak",
        name: "Doneness",
        options: [{ id: "rare", name: "Rare", priceDelta: 0, available: true }],
      },
    ],
    menuItemBranchSettings: [
      {
        id: "branch-a_branch-off-dish",
        restaurantId: RESTAURANT,
        branchId: BRANCH,
        menuItemId: "branch-off-dish",
        available: false,
      },
    ],
  });
}

async function lookup(menuItemId) {
  _resetMenuCatalogCacheForTests();
  const runtime = createAgentToolRuntime(catalogDb(), {
    restaurant: { id: RESTAURANT, currency: "ILS" },
    branch: { id: BRANCH },
    session: { id: "session-catalog" },
  });
  return runtime.execute("get_menu_item", { menuItemId });
}

test("get_menu_item returns an item available in the current branch", async () => {
  const result = await lookup("hummus");
  assert.equal(result.found, true);
  assert.equal(result.item.name, "Hummus");
  assert.equal(result.item.price, 32);
  assert.deepEqual(result.item.ingredients, ["chickpeas"]);
  assert.equal(result.item.modifierGroups[0].name, "Extras");
});

test("get_menu_item hides an item that belongs only to another branch", async () => {
  const result = await lookup("secret-steak");
  assert.equal(result.found, false);
  assert.equal(result.item, undefined);
  const encoded = JSON.stringify(result);
  assert.equal(encoded.includes("Secret Steak"), false);
  assert.equal(encoded.includes("secret-cut"), false);
  assert.equal(encoded.includes("secret-allergen"), false);
  assert.equal(encoded.includes("Rare"), false);
  assert.equal(encoded.includes("90"), false);
});

test("get_menu_item hides an inactive menu or category", async () => {
  for (const name of ["Paused Menu Dish", "Paused Category Dish"]) {
    const result = await lookup(name === "Paused Menu Dish" ? "paused-menu-dish" : "paused-category-dish");
    assert.equal(result.found, false);
    assert.equal(result.item, undefined);
    assert.equal(JSON.stringify(result).includes(name), false);
  }
});

test("get_menu_item hides an item that is unavailable for the branch or the item", async () => {
  for (const id of ["inactive-dish", "branch-off-dish"]) {
    const result = await lookup(id);
    assert.equal(result.found, false);
    assert.equal(result.item, undefined);
    assert.equal(JSON.stringify(result).includes("hidden-herb"), false);
  }
});

test("get_menu_item hides an item from another restaurant", async () => {
  const result = await lookup("foreign-dish");
  assert.equal(result.found, false);
  assert.equal(result.item, undefined);
  assert.equal(JSON.stringify(result).includes("foreign-spice"), false);
  assert.equal(JSON.stringify(result).includes("Foreign Dish"), false);
});
