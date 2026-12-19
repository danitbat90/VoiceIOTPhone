import { describe, expect, it } from "vitest";
import { siblingCategoryOrder } from "./management";

const categories = [
  { id: "starters", menuId: "menu-a", parentCategoryId: null, sortOrder: 0, name: "פתיחה" },
  { id: "mains", menuId: "menu-a", parentCategoryId: null, sortOrder: 1, name: "עיקריות" },
  { id: "desserts", menuId: "menu-a", parentCategoryId: null, sortOrder: 2, name: "קינוחים" },
  { id: "salads", menuId: "menu-a", parentCategoryId: "starters", sortOrder: 0, name: "סלטים" },
];

describe("category reorder", () => {
  it("moves a sibling category without mixing nested groups", () => {
    expect(siblingCategoryOrder(categories, "menu-a", "mains", -1)).toEqual(["mains", "starters", "desserts"]);
    expect(siblingCategoryOrder(categories, "menu-a", "starters", -1)).toEqual(["starters", "mains", "desserts"]);
    expect(siblingCategoryOrder(categories, "menu-a", "salads", 1)).toEqual(["salads"]);
  });
});
