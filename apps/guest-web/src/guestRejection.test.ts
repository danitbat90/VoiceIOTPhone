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
      menuItemId: "hummus", name: "Hummus", allergens: ["sesame"], allergyFlag: true,
    }, [hummus, salad, wine])?.id).toBe("salad");
    expect(groundedSafeAlternative({
      menuItemId: "hummus", name: "Hummus", allergens: ["sesame"], allergyFlag: true,
    }, [hummus, { ...salad, allergens: ["sesame"] }])).toBeNull();
    expect(groundedSafeAlternative({ name: "Missing stew" }, [hummus, salad])).toBeNull();
  });
});
