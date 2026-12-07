import assert from "node:assert/strict";
import test from "node:test";
import { callerCanOperate, canonicalizeOrderLine, canonicalOrderSubtotal } from "./canonicalOrder.js";

test("canonical order line ignores client snapshots and computes server totals", () => {
  const line = canonicalizeOrderLine(
    { menuItemId: "steak", name: "forged", unitPrice: 1, quantity: 2, modifierOptionIds: ["medium"], specialInstructions: "" },
    { id: "steak", name: "Steak", price: 70 },
    [{ id: "doneness", name: "Doneness", required: true, minSelections: 1, maxSelections: 1, options: [{ id: "medium", name: "Medium", priceDelta: 3 }] }],
  );
  assert.equal(line.name, "Steak");
  const localized = canonicalizeOrderLine(
    { quantity: 1, modifierOptionIds: [] },
    { id: "pizza", name: "מרגריטה", localizedNames: { en: "Margherita" }, price: 62 },
    [],
  );
  assert.equal(localized.name, "מרגריטה");
  assert.equal(line.unitPrice, 70);
  assert.equal(line.lineTotal, 146);
  assert.equal(canonicalOrderSubtotal([line]), 146);
});

test("canonical order rejects missing and foreign modifier ids", () => {
  const item = { id: "steak", name: "Steak", price: 70 };
  const groups = [{ id: "doneness", required: true, minSelections: 1, maxSelections: 1, options: [{ id: "medium", name: "Medium" }] }];
  assert.throws(() => canonicalizeOrderLine({ quantity: 1, modifierOptionIds: [] }, item, groups), /Invalid modifier/);
  assert.throws(() => canonicalizeOrderLine({ quantity: 1, modifierOptionIds: ["foreign"] }, item, groups), /Invalid modifier|does not belong/);
});

test("branch operation authorization is role and tenant scoped", () => {
  assert.equal(callerCanOperate({ active: true, role: "PLATFORM_ADMIN" }, "r", "b"), true);
  assert.equal(callerCanOperate({ active: true, role: "RESTAURANT_OWNER", restaurantIds: ["r"] }, "r", "b"), true);
  assert.equal(callerCanOperate({ active: true, role: "SHIFT_MANAGER", restaurantId: "r", branchId: "b" }, "r", "b"), true);
  assert.equal(callerCanOperate({ active: true, role: "SHIFT_MANAGER", restaurantId: "r", branchId: "other" }, "r", "b"), false);
  assert.equal(callerCanOperate({ active: false, role: "PLATFORM_ADMIN" }, "r", "b"), false);
});
