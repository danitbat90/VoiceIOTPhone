import assert from "node:assert/strict";
import test from "node:test";
import { publicRasterImage } from "./publicRasterImage.js";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9LRawAAAAASUVORK5CYII=";
test("public images accept HTTPS or bounded raster data after signature check", () => {
  assert.equal(publicRasterImage(png), png);
  assert.equal(publicRasterImage("https://example.com/dish.jpg"), "https://example.com/dish.jpg");
  assert.equal(publicRasterImage("data:image/jpeg;base64,/9j/4AAQSkZJ"), "data:image/jpeg;base64,/9j/4AAQSkZJ");
});
test("public images reject oversized, malformed, active-content and credentialed URLs", () => {
  for (const value of ["data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,PGgxPg==", "data:image/png;base64,PHN2Zz4=", "javascript:alert(1)", "http://example.com/a.png", "https://user:secret@example.com/logo.png", "data:image/png;base64,iVBORw0KGgo" + "A".repeat(40000)]) {
    assert.equal(publicRasterImage(value), "", value.slice(0, 60));
  }
});
