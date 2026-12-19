import { describe, expect, it } from "vitest";
import { resolveMenuStock } from "./management";

describe("four-state menu stock", () => {
  it("hides hidden dishes and keeps limited counts from stored stock", () => {
    expect(resolveMenuStock({ available: true, stockStatus: "HIDDEN" }).hidden).toBe(true);
    expect(resolveMenuStock({ available: true, stockStatus: "LIMITED", stockLeft: 3 })).toEqual({
      stockStatus: "LIMITED", stockLeft: 3, available: true, hidden: false,
    });
    expect(resolveMenuStock({ available: false })).toEqual({
      stockStatus: "OUT_OF_STOCK", stockLeft: null, available: false, hidden: false,
    });
  });

  it("lets a branch override restaurant stock without inventing a remaining count", () => {
    expect(resolveMenuStock(
      { available: true, stockStatus: "AVAILABLE" },
      { available: true, stockStatus: "LIMITED", stockLeft: 2 },
    ).stockLeft).toBe(2);
    expect(resolveMenuStock(
      { available: true, stockStatus: "LIMITED", stockLeft: 5 },
      { available: false, stockStatus: "OUT_OF_STOCK" },
    ).available).toBe(false);
    expect(resolveMenuStock(
      { available: true },
      { available: true, stockStatus: "LIMITED" },
    ).stockStatus).toBe("OUT_OF_STOCK");
  });
});
