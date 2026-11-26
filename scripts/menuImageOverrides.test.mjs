import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  imageOverridesFromMenuDocs,
  readMenuImageOverrides,
  sanitizeMenuImageUrl,
  writeMenuImageOverrides,
} from "./menuImageOverrides.mjs";

test("dish image snapshot keeps only http(s) links", () => {
  assert.equal(sanitizeMenuImageUrl("  https://cdn.example/hummus.jpg "), "https://cdn.example/hummus.jpg");
  assert.equal(sanitizeMenuImageUrl("javascript:alert(1)"), "");
  assert.equal(sanitizeMenuImageUrl(""), "");
  const overrides = imageOverridesFromMenuDocs([
    { id: "demo-item-pepsi", imageUrl: "https://cdn.example/pepsi.jpg" },
    { id: "demo-item-fish-tartare", imageUrl: "" },
    { id: "../secret", imageUrl: "https://cdn.example/nope.jpg" },
  ]);
  assert.deepEqual(overrides, { "demo-item-pepsi": "https://cdn.example/pepsi.jpg" });
});

test("saved dish images round-trip and a cleared image stays cleared", () => {
  const path = join(mkdtempSync(join(tmpdir(), "menu-images-")), "overrides.json");
  writeMenuImageOverrides({
    "demo-item-pepsi": "https://cdn.example/pepsi.jpg",
    "demo-item-fish-tartare": "https://cdn.example/tartare.jpg",
  }, path);
  writeMenuImageOverrides({
    "demo-item-pepsi": "https://cdn.example/pepsi-new.jpg",
  }, path);
  assert.deepEqual(readMenuImageOverrides(path), {
    "demo-item-pepsi": "https://cdn.example/pepsi-new.jpg",
  });
  assert.equal(readFileSync(path, "utf8").includes("tartare"), false);
});
