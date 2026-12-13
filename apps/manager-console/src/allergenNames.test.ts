import { describe, expect, it } from "vitest";
import { allergenList, allergenName } from "./allergenNames";

describe("allergen names", () => {
  it("uses the existing Hebrew, English, and Russian labels", () => {
    expect(allergenName("en", "gluten")).toBe("Gluten");
    expect(allergenName("he", "gluten")).toBe("גלוטן");
    expect(allergenName("ru", "egg")).toBe("Яйцо");
    expect(allergenList("he", ["gluten", "egg"])).toBe("גלוטן, ביצה");
    expect(allergenName("en", "not-an-allergen")).toBe("not-an-allergen");
  });
});
