import { describe, expect, it } from "vitest";
import { normalizeMenuItemImageUrl } from "./menuOrders";

describe("normalizeMenuItemImageUrl", () => {
  it("allows an empty image URL", () => {
    expect(normalizeMenuItemImageUrl("")).toBe("");
    expect(normalizeMenuItemImageUrl("   ")).toBe("");
  });

  it("keeps http(s) dish photo links", () => {
    expect(normalizeMenuItemImageUrl("https://cdn.example.com/steak.jpg"))
      .toBe("https://cdn.example.com/steak.jpg");
  });

  it("rejects non-http links", () => {
    expect(() => normalizeMenuItemImageUrl("ftp://cdn.example.com/steak.jpg"))
      .toThrow(/http or https/i);
    expect(() => normalizeMenuItemImageUrl("not-a-url"))
      .toThrow(/valid http/i);
  });
});
