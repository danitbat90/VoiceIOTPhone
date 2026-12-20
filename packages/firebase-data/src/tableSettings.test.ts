import { describe, expect, it } from "vitest";
import { customTableArea, normalizeTableArea, tableSeatsOf, tableShapeOf, tableSizeOf, validateTableSettings } from "./tableSettings";

describe("physical table settings", () => {
  const valid = { label: " 14 ", seats: 6, tableShape: "RECTANGLE", tableSize: "LARGE" } as const;
  it("normalizes a label and retains explicitly selected settings", () => {
    expect(validateTableSettings(valid)).toEqual({ ...valid, label: "14" });
  });
  it("does not infer a legacy table's seat count", () => {
    expect(tableSeatsOf(undefined)).toBeNull();
    expect(tableShapeOf(undefined)).toBe("ROUND");
    expect(tableSizeOf(undefined)).toBe("MEDIUM");
  });
  it("preserves named custom areas and rejects malformed values", () => {
    expect(customTableArea("  Roof garden ")).toBe("CUSTOM:Roof garden");
    expect(normalizeTableArea("CUSTOM:מרפסת")).toBe("CUSTOM:מרפסת");
    expect(customTableArea(" ")).toBeNull();
    expect(normalizeTableArea("ROOF")).toBeNull();
  });
  it("rejects invalid or out of range fields", () => {
    for (const seats of [0, -1, 41, 1.5, NaN]) expect(() => validateTableSettings({ ...valid, seats })).toThrow();
    for (const label of [" ", "x".repeat(25)]) expect(() => validateTableSettings({ ...valid, label })).toThrow();
  });
});
