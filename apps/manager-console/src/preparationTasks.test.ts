import { describe, expect, it } from "vitest";
import { isActivePreparationTask, showsAllergyIndicator } from "./preparationTasks";

describe("preparation task visibility", () => {
  it("hides held tasks and shows an allergy indicator only after release", () => {
    expect(isActivePreparationTask("HELD")).toBe(false);
    expect(isActivePreparationTask("CANCELLED")).toBe(false);
    expect(isActivePreparationTask("SERVED")).toBe(false);
    expect(isActivePreparationTask("PENDING")).toBe(true);
    expect(showsAllergyIndicator({ status: "HELD", allergyFlag: true })).toBe(false);
    expect(showsAllergyIndicator({ status: "PENDING", allergyFlag: true })).toBe(true);
    expect(showsAllergyIndicator({ status: "IN_PROGRESS", allergyFlag: true })).toBe(true);
    expect(showsAllergyIndicator({ status: "PENDING", allergyFlag: false })).toBe(false);
    expect(showsAllergyIndicator({ status: "PENDING" })).toBe(false);
    expect(showsAllergyIndicator({ status: "READY", allergyFlag: true })).toBe(true);
  });
});
