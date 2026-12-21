import test from "node:test";
import assert from "node:assert/strict";
import { groundedSafeAlternative } from "../../apps/guest-web/src/guestRejection.ts";
const base = { id: "h", name: "Hummus", categoryId: "starters", available: true, allergenDataStatus: "VERIFIED", allergens: ["sesame"] };
const salad = { ...base, id: "s", name: "Salad", allergens: [] };
const rejected = { menuItemId: "h", name: "Hummus", allergyFlag: true, guestAllergens: ["sesame"], hasUnverifiedAllergy: false };
test("known allergy alternatives use verified catalog and available same-category dishes only", () => {
  assert.equal(groundedSafeAlternative(rejected, [base, salad])?.id, "s");
  for (const change of [{ allergenDataStatus: undefined }, { mayContain: ["sesame"] }, { stockStatus: "OUT_OF_STOCK" }, { stockStatus: "LIMITED", stockLeft: 0 }, { categoryId: "drinks" }]) {
    assert.equal(groundedSafeAlternative(rejected, [base, { ...salad, ...change }]), null);
  }
});
test("unknown or free-text allergy context never returns a recommendation", () => {
  for (const row of [{ name: "Hummus" }, { ...rejected, hasUnverifiedAllergy: undefined }, { ...rejected, allergyText: "unmapped" }, { ...rejected, guestAllergens: [] }]) {
    assert.equal(groundedSafeAlternative(row, [base, salad]), null);
  }
});
test("alcohol or quantity rejection can offer a grounded same-category dish when allergy context is clear", () => {
  const wine = { id: "w", name: "Wine", categoryId: "drinks", available: true, allergenDataStatus: "VERIFIED", allergens: [] };
  const cola = { ...wine, id: "c", name: "Cola" };
  assert.equal(groundedSafeAlternative({ menuItemId: "w", name: "Wine", allergyFlag: false, guestAllergens: [], hasUnverifiedAllergy: false }, [wine, cola])?.id, "c");
  assert.equal(groundedSafeAlternative({ menuItemId: "w", name: "Wine", allergyFlag: true, guestAllergens: [], hasUnverifiedAllergy: true }, [wine, cola]), null);
});
