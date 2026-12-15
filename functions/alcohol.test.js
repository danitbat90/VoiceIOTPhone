import assert from "node:assert/strict";
import test from "node:test";
import { categoryChainIsAlcohol, menuItemIsAlcohol } from "./alcohol.js";

test("wine, beer, cocktails, and spirits need approval even without an isAlcohol flag", () => {
  assert.equal(menuItemIsAlcohol({ name: "קיאנטי", courseType: "wine" }), true);
  assert.equal(menuItemIsAlcohol({ name: "הייניקן", courseType: "beer", portionDescription: "בירה" }), true);
  assert.equal(menuItemIsAlcohol({ name: "מוחיטו", courseType: "cocktail" }), true);
  assert.equal(menuItemIsAlcohol({ name: "וודקה", courseType: "drink", portionDescription: "אלכוהול" }), true);
  assert.equal(menuItemIsAlcohol({ name: "Wine", courseType: "drink", isAlcohol: true }), true);
});

test("soft drinks and food that mention wine stay off the alcohol hold", () => {
  assert.equal(menuItemIsAlcohol({ name: "פפסי", courseType: "drink", portionDescription: "שתיה קלה" }), false);
  assert.equal(menuItemIsAlcohol({ name: "מים", courseType: "drink", portionDescription: "בקבוק קטן" }), false);
  assert.equal(menuItemIsAlcohol({ name: "סטייק", courseType: "main", description: "רוטב יין אדום" }), false);
  assert.equal(menuItemIsAlcohol({ name: "Ginger ale", courseType: "drink", categoryId: "ginger" }, new Map([
    ["ginger", { name: "Ginger ale" }],
  ])), false);
});

test("a child of the alcohol category is alcohol even when the item itself has no course marker", () => {
  const categories = new Map([
    ["red", { name: "יינות אדומים", parentCategoryId: "alcohol" }],
    ["alcohol", { name: "אלכוהול", parentCategoryId: null }],
    ["soda", { name: "שתיה קלה", parentCategoryId: null }],
  ]);
  assert.equal(categoryChainIsAlcohol("red", categories), true);
  assert.equal(menuItemIsAlcohol({ name: "יין הבית", courseType: "drink", categoryId: "red" }, categories), true);
  assert.equal(menuItemIsAlcohol({ name: "קולה", courseType: "drink", categoryId: "soda" }, categories), false);
});
