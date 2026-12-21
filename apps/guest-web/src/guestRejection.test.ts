import { describe, expect, it } from "vitest";
import type { GuestMenuItem } from "./entryFlow";
import { groundedSafeAlternative, recordedRejectionReason } from "./guestRejection";

const hummus: GuestMenuItem = {
  id: "hummus",
  categoryId: "starters",
  name: "Hummus",
  description: "",
  price: 32,
  currency: "ILS",
  imageUrl: "",
  available: true,
  allergens: ["sesame"],
  allergenDataStatus: "VERIFIED",
};

describe("guest rejection copy", () => {
  it("keeps the recorded manager reason and ignores blanks", () => {
    expect(recordedRejectionReason("  Cannot confirm ingredients  ")).toBe("Cannot confirm ingredients");
    expect(recordedRejectionReason("")).toBeNull();
    expect(recordedRejectionReason(null)).toBeNull();
  });

  it("suggests only a grounded same-category dish and otherwise returns none", () => {
    const salad: GuestMenuItem = { ...hummus, id: "salad", name: "Salad", allergens: [] };
    const wine: GuestMenuItem = { ...hummus, id: "wine", name: "Wine", categoryId: "drinks", allergens: [] };
    expect(groundedSafeAlternative({
      menuItemId: "hummus", name: "Hummus", allergens: ["sesame"], guestAllergens: ["sesame"], allergyFlag: true, hasUnverifiedAllergy: false,
    }, [hummus, salad, wine])?.id).toBe("salad");
    expect(groundedSafeAlternative({
      menuItemId: "hummus", name: "Hummus", allergens: ["sesame"], guestAllergens: ["sesame"], allergyFlag: true, hasUnverifiedAllergy: false,
    }, [hummus, { ...salad, allergens: ["sesame"] }])).toBeNull();
    expect(groundedSafeAlternative({ name: "Missing stew" }, [hummus, salad])).toBeNull();
  });

  it("fails closed with missing context, free text, unverified data, or exhausted stock", () => {
    const salad = { ...hummus, id: "salad", name: "Salad", allergens: [] };
    const base = { name: "Hummus", menuItemId: "hummus", allergyFlag: true, guestAllergens: ["sesame"], hasUnverifiedAllergy: false };
    expect(groundedSafeAlternative({ name: "Hummus" }, [hummus, salad])).toBeNull();
    expect(groundedSafeAlternative({ ...base, allergyText: "unrecognized allergy" }, [hummus, salad])).toBeNull();
    expect(groundedSafeAlternative({ ...base, hasUnverifiedAllergy: undefined }, [hummus, salad])).toBeNull();
    expect(groundedSafeAlternative(base, [hummus, { ...salad, allergenDataStatus: undefined }])).toBeNull();
    expect(groundedSafeAlternative(base, [hummus, { ...salad, mayContain: ["sesame"] }])).toBeNull();
    expect(groundedSafeAlternative(base, [hummus, { ...salad, stockStatus: "LIMITED", stockLeft: 0 }])).toBeNull();
  });

  it("offers a grounded alternative for a non-allergy rejection when allergy context is clear", () => {
    const cola: GuestMenuItem = { ...hummus, id: "cola", name: "Cola", categoryId: "drinks", allergens: [] };
    const wine: GuestMenuItem = { ...hummus, id: "wine", name: "Wine", categoryId: "drinks", allergens: [] };
    expect(groundedSafeAlternative({
      menuItemId: "wine", name: "Wine", allergyFlag: false, guestAllergens: [], hasUnverifiedAllergy: false,
    }, [wine, cola])?.id).toBe("cola");
    expect(groundedSafeAlternative({
      menuItemId: "wine", name: "Wine", allergyFlag: true, guestAllergens: [], hasUnverifiedAllergy: true,
    }, [wine, cola])).toBeNull();
  });
});
