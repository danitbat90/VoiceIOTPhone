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

  it("accepts bounded raster uploads while rejecting spoofed and active-content images", () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9LRawAAAAASUVORK5CYII=";
    expect(normalizeMenuItemImageUrl(png)).toBe(png);
    expect(() => normalizeMenuItemImageUrl("data:image/png;base64,PHN2Zz4=")).toThrow();
    expect(() => normalizeMenuItemImageUrl("data:image/svg+xml;base64,PHN2Zz4=")).toThrow();
    expect(() => normalizeMenuItemImageUrl("data:image/png;base64,iVBORw0KGgo" + "A".repeat(40000))).toThrow();
  });
});
