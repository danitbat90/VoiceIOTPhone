import { MESSAGES } from "@voice-iot-waiter/i18n";
import { describe, expect, it } from "vitest";
import type { GuestCartLine, GuestMenuCategory, GuestMenuItem } from "./entryFlow";
import {
  shownDishName,
  allergenNotice,
  allergenPickerOptions,
  cartItemCount,
  cartTotalAmount,
  categoryDishCount,
  dishStockState,
  displayedAllergenTags,
  isServiceCategory,
  topLevelCategories,
  visibleMenuItems,
} from "./guestMenuBrowse";

function item(partial: Partial<GuestMenuItem> & Pick<GuestMenuItem, "id" | "name" | "categoryId">): GuestMenuItem {
  return {
    description: "",
    price: 32,
    currency: "ILS",
    imageUrl: "",
    available: true,
    ...partial,
  };
}

const categories: GuestMenuCategory[] = [
  { id: "starters", name: "Starters", sortOrder: 1 },
  { id: "alcohol", name: "Alcohol", sortOrder: 2 },
  { id: "wine", name: "Wine", sortOrder: 1, parentCategoryId: "alcohol" },
  { id: "whisky", name: "Whisky", sortOrder: 2, parentCategoryId: "alcohol" },
];

const hummus = item({
  id: "hummus",
  categoryId: "starters",
  name: "Hummus",
  description: "Chickpeas and tahini",
  dietaryTags: ["vegan", "vegetarian"],
  allergens: ["sesame"],
  allergenDataStatus: "VERIFIED",
});
const salmon = item({
  id: "salmon",
  categoryId: "starters",
  name: "Salmon",
  description: "Herb fillet",
  dietaryTags: ["fish"],
  allergens: ["fish"],
  allergenDataStatus: "PARTIAL",
});
const red = item({ id: "red", categoryId: "wine", name: "Red wine", description: "Cabernet" });
const malt = item({ id: "malt", categoryId: "whisky", name: "Single malt", description: "Oak" });
const secret = item({ id: "secret", categoryId: "starters", name: "Secret bite", hidden: true });
const shakshuka = item({
  id: "shakshuka",
  categoryId: "starters",
  name: "Shakshuka",
  description: "Eggs and tomato",
  available: false,
});

const menu = { categories, items: [salmon, hummus, red, malt, secret, shakshuka] };

describe("guest menu browse", () => {
  it("IMP-23 searches across categories and restores the selected category when cleared", () => {
    expect(visibleMenuItems(menu, { query: "tahini", categoryId: null, vegOnly: false, hiddenAllergens: [] }).map((row) => row.id)).toEqual(["hummus"]);
    expect(visibleMenuItems(menu, { query: "HUMMUS", categoryId: null, vegOnly: false, hiddenAllergens: [] }).map((row) => row.id)).toEqual(["hummus"]);
    expect(visibleMenuItems(menu, { query: "oak", categoryId: "starters", vegOnly: false, hiddenAllergens: [] }).map(row => row.id)).toEqual(["malt"]);
    expect(visibleMenuItems(menu, { query: " ", categoryId: "starters", vegOnly: false, hiddenAllergens: [] }).map(row => row.id)).not.toContain("malt");
    expect(visibleMenuItems(menu, { query: "oak", categoryId: "alcohol", vegOnly: false, hiddenAllergens: [] }).map((row) => row.id)).toEqual(["malt"]);
  });

  it("recognizes a service-request category without treating food categories as service", () => {
    const service = { id: "service", name: "בקשת שירות", sortOrder: 9 };
    const water = item({ id: "water", categoryId: "service", name: "כוס מים", price: 0, dietaryTags: ["service-request"] });
    expect(isServiceCategory(service, [...categories, service], [...menu.items, water])).toBe(true);
    expect(isServiceCategory(categories[0], [...categories, service], [...menu.items, water])).toBe(false);
  });

  it("keeps parent categories and filters to a child category", () => {
    expect(topLevelCategories(categories).map((category) => category.id)).toEqual(["starters", "alcohol"]);
    expect(categoryDishCount(menu.items, categories, "alcohol")).toBe(2);
    expect(visibleMenuItems(menu, { query: "", categoryId: "alcohol", vegOnly: false, hiddenAllergens: [] }).map((row) => row.id)).toEqual(["red", "malt"]);
    expect(visibleMenuItems(menu, { query: "", categoryId: "wine", vegOnly: false, hiddenAllergens: [] }).map((row) => row.id)).toEqual(["red"]);
  });

  it("filters vegetarian and vegan dishes only from dietary tags", () => {
    const named = item({ id: "named", categoryId: "starters", name: "Vegetarian soup", dietaryTags: [] });
    const rows = visibleMenuItems(
      { categories, items: [...menu.items, named] },
      { query: "", categoryId: null, vegOnly: true, hiddenAllergens: [] },
    );
    expect(rows.map((row) => row.id)).toEqual(["hummus"]);
  });

  it("IMP-25 offers the complete translated list even without menu data", () => {
    const ids = allergenPickerOptions([]);
    expect(ids).toEqual(Object.keys(MESSAGES.en.guest.allergenLabels).sort());
    for (const locale of Object.values(MESSAGES)) {
      expect(Object.keys(locale.guest.allergenLabels).sort()).toEqual(ids);
    }
    expect(allergenPickerOptions([{ ...hummus, allergens: ["kiwi"] }])).toContain("kiwi");
  });

  it("hides listed allergens and never treats missing allergen data as safe", () => {
    const hiddenSesame = visibleMenuItems(menu, { query: "", categoryId: "starters", vegOnly: false, hiddenAllergens: ["sesame"] });
    expect(hiddenSesame.map((row) => row.id)).not.toContain("hummus");
    expect(hiddenSesame.map((row) => row.id)).toContain("shakshuka");
    expect(allergenNotice(shakshuka)).toBe("unverified");
    expect(allergenNotice(salmon)).toBe("partial");
    expect(allergenNotice(hummus)).toBeNull();
    expect(displayedAllergenTags(hummus)).toEqual(["sesame"]);
    expect(displayedAllergenTags(shakshuka)).toEqual([]);
    expect(allergenPickerOptions(menu.items)).toContain("sesame");
    const partial = visibleMenuItems(menu, { query: "", categoryId: null, vegOnly: false, hiddenAllergens: ["fish"] });
    expect(partial.map((row) => row.id)).not.toContain("salmon");
  });

  it("shows available, limited, and out-of-stock dishes and omits hidden ones", () => {
    expect(dishStockState(hummus)).toBe("available");
    expect(dishStockState(shakshuka)).toBe("out");
    expect(dishStockState({ ...hummus, remainingQuantity: 2 })).toBe("limited");
    expect(dishStockState({ ...hummus, remainingQuantity: 0 })).toBe("out");
    expect(dishStockState({ ...hummus, stockStatus: "LIMITED", stockLeft: 2 })).toBe("limited");
    expect(dishStockState({ ...hummus, stockStatus: "OUT_OF_STOCK" })).toBe("out");
    expect(dishStockState({ ...hummus, stockStatus: "HIDDEN" })).toBe("hidden");
    expect(dishStockState(secret)).toBe("hidden");
    expect(visibleMenuItems(menu, { query: "", categoryId: null, vegOnly: false, hiddenAllergens: [] }).map((row) => row.id)).not.toContain("secret");
    expect(visibleMenuItems(menu, { query: "", categoryId: "starters", vegOnly: false, hiddenAllergens: [] }).map((row) => row.name)).toContain("Shakshuka");
  });

  it("counts cart items and includes modifier prices", () => {
    const lines: GuestCartLine[] = [
      { lineId: "a", menuItemId: "hummus", quantity: 2, modifierOptionIds: ["tahini"], notes: "" },
      { lineId: "b", menuItemId: "salmon", quantity: 1, modifierOptionIds: [], notes: "" },
    ];
    const priced = [
      { ...hummus, modifierGroups: [{ id: "extra", name: "Extra", required: false, minSelections: 0, maxSelections: 1, options: [{ id: "tahini", name: "Tahini", priceDelta: 4, available: true }] }] },
      salmon,
    ];
    expect(cartItemCount(lines)).toBe(3);
    expect(cartTotalAmount(lines, priced)).toBe(32 * 2 + 4 * 2 + 32);
  });

  it("shows a stored guest-language name and keeps the Hebrew name when none is stored", () => {
    const margherita = item({
      id: "pizza",
      categoryId: "starters",
      name: "מרגריטה",
      localizedNames: { en: "Margherita" },
    });
    expect(shownDishName("מרגריטה", [margherita], "en", "pizza")).toBe("Margherita");
    expect(shownDishName("מרגריטה", [margherita], "he", "pizza")).toBe("מרגריטה");
    expect(shownDishName("מרגריטה", [margherita], "fr")).toBe("מרגריטה");
  });
});
