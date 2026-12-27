import assert from "node:assert/strict";
import test from "node:test";
import {
  applyCachedGuestMenu,
  cacheMenuCatalogTranslations,
  serveCachedText,
} from "./menuTranslations.js";

function memoryDb(seed) {
  const store = structuredClone(seed);
  return {
    store,
    collection(name) {
      return {
        doc(id) {
          return {
            id,
            async get() {
              const data = store[name]?.[id];
              return { exists: Boolean(data), data: () => data, id };
            },
            async set(patch, options) {
              store[name] ??= {};
              store[name][id] = options?.merge ? { ...(store[name][id] ?? {}), ...patch } : { ...patch };
            },
            collection(child) {
              return {
                doc(childId) {
                  return {
                    async get() {
                      const data = store[`${name}/${id}/${child}`]?.[childId];
                      return { exists: Boolean(data), data: () => data, id: childId };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

const ownerDb = () => memoryDb({
  users: {
    "owner-a": { active: true, role: "RESTAURANT_OWNER", restaurantIds: ["restaurant-a"] },
    "manager-a": { active: true, role: "SHIFT_MANAGER", restaurantId: "restaurant-a", branchId: "branch-a" },
  },
  restaurants: { "restaurant-a": { name: "Harbor" } },
  restaurantAiConfigs: { "restaurant-a": { translationProvider: "GEMINI" } },
  menuCategories: {
    "category-a": { restaurantId: "restaurant-a", menuId: "menu-a", name: "עיקריות" },
  },
  menuItems: {
    "item-a": { restaurantId: "restaurant-a", name: "חומוס", description: "חומוס טרי" },
  },
  modifierGroups: {
    "group-a": {
      restaurantId: "restaurant-a",
      name: "רטבים",
      options: [{ id: "opt-a", name: "טחינה", priceDelta: 0, available: true }],
    },
  },
});

async function fakeTranslate(_config, _secrets, input) {
  return { translatedText: `${input.targetLanguage}:${input.text}` };
}

test("cached serving uses stored translations and never invents a guest-time translation", () => {
  assert.equal(serveCachedText("חומוס", { he: "חומוס", en: "Hummus" }, "en", { status: "READY", source: "חומוס" }), "Hummus");
  assert.equal(serveCachedText("חומוס", { he: "חומוס", en: "Hummus" }, "he"), "חומוס");
  assert.equal(serveCachedText("חומוס", { en: "Hummus" }, "en", { status: "ERROR", source: "חומוס" }), "חומוס");
  assert.equal(serveCachedText("חומוס חדש", { en: "Hummus" }, "en", { status: "READY", source: "חומוס" }), "חומוס חדש");
});

test("missing-only translation preserves manual names and keeps them on provider failure", async () => {
  const db = ownerDb();
  const item = db.store.menuItems["item-a"];
  item.localizedNames = { en: "House hummus" };
  const data = { restaurantId: "restaurant-a", kind: "dish", id: "item-a", missingOnly: true };
  await assert.rejects(cacheMenuCatalogTranslations(db, "owner-a", data, {
    translateText: async () => { throw new Error("Unavailable"); },
  }));
  assert.equal(db.store.menuItems["item-a"].localizedNames.en, "House hummus");
  await cacheMenuCatalogTranslations(db, "owner-a", data, { translateText: fakeTranslate });
  assert.equal(db.store.menuItems["item-a"].localizedNames.en, "House hummus");
  assert.equal(db.store.menuItems["item-a"].localizedDescriptions.ar, "ar:חומוס טרי");
});

test("owner save caches Hebrew plus five guest languages without changing canonical Hebrew", async () => {
  const db = ownerDb();
  await cacheMenuCatalogTranslations(db, "owner-a", { restaurantId: "restaurant-a", kind: "dish", id: "item-a" }, {
    translateText: fakeTranslate,
  });
  const item = db.store.menuItems["item-a"];
  assert.equal(item.name, "חומוס");
  assert.equal(item.description, "חומוס טרי");
  assert.deepEqual(item.localizedNames, {
    he: "חומוס",
    en: "en:חומוס",
    ru: "ru:חומוס",
    ar: "ar:חומוס",
    es: "es:חומוס",
    fr: "fr:חומוס",
  });
  assert.equal(item.localizedDescriptions.en, "en:חומוס טרי");
  assert.equal(item.translationStatus, "READY");
});

test("translation failure keeps Hebrew and records a retryable error", async () => {
  const db = ownerDb();
  await assert.rejects(
    () => cacheMenuCatalogTranslations(db, "owner-a", { restaurantId: "restaurant-a", kind: "category", id: "category-a" }, {
      translateText: async () => { throw new Error("provider down"); },
    }),
    /Hebrew was kept/,
  );
  const category = db.store.menuCategories["category-a"];
  assert.equal(category.name, "עיקריות");
  assert.deepEqual(category.localizedNames, { he: "עיקריות" });
  assert.equal(category.translationStatus, "ERROR");
});

test("shift managers cannot cache menu translations", async () => {
  const db = ownerDb();
  await assert.rejects(
    () => cacheMenuCatalogTranslations(db, "manager-a", { restaurantId: "restaurant-a", kind: "option", id: "group-a" }, {
      translateText: fakeTranslate,
    }),
    /restaurant owner/,
  );
  assert.equal(db.store.modifierGroups["group-a"].name, "רטבים");
});

test("guest menu overlay serves cached category, description, and option text", () => {
  const served = applyCachedGuestMenu({
    categories: [{ id: "category-a", name: "עיקריות" }],
    items: [{
      id: "item-a",
      name: "חומוס",
      description: "חומוס טרי",
      localizedNames: {},
      modifierGroups: [{ id: "group-a", name: "רטבים", options: [{ id: "opt-a", name: "טחינה" }] }],
    }],
  }, {
    categories: new Map([["category-a", {
      name: "עיקריות",
      localizedNames: { en: "Mains" },
      translationStatus: "READY",
      translationSourceName: "עיקריות",
    }]]),
    items: new Map([["item-a", {
      name: "חומוס",
      description: "חומוס טרי",
      localizedNames: { en: "Hummus" },
      localizedDescriptions: { en: "Fresh hummus" },
      translationStatus: "READY",
      translationSourceName: "חומוס",
      translationSourceDescription: "חומוס טרי",
    }]]),
    modifiers: new Map([["group-a", {
      name: "רטבים",
      localizedNames: { en: "Sauces" },
      translationStatus: "READY",
      translationSourceName: "רטבים",
      options: [{ id: "opt-a", name: "טחינה", localizedNames: { en: "Tahini" } }],
    }]]),
  }, "en");
  assert.equal(served.categories[0].name, "Mains");
  assert.equal(served.categories[0].localizedNames.en, "Mains");
  assert.equal(served.items[0].name, "חומוס");
  assert.equal(served.items[0].localizedNames.en, "Hummus");
  assert.equal(served.items[0].description, "Fresh hummus");
  assert.equal(served.items[0].modifierGroups[0].name, "Sauces");
  assert.equal(served.items[0].modifierGroups[0].options[0].name, "Tahini");
});

test("guest menu never displays a stale cached name over a newly edited canonical item", () => {
  const menu = { items: [{ id: "i", name: "New dish", description: "New description" }], categories: [] };
  const cache = { categories: new Map(), items: new Map([["i", { name: "Old dish", localizedNames: { en: "Stale translation" }, localizedDescriptions: { en: "Stale description" }, translationSourceName: "Old dish", translationSourceDescription: "Old description", translationStatus: "READY" }]]), modifiers: new Map() };
  const result = applyCachedGuestMenu(menu, cache, "en");
  assert.equal(result.items[0].name, "New dish");
  assert.deepEqual(result.items[0].localizedNames, {});
  assert.equal(result.items[0].description, "New description");
});
