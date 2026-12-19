import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { GUEST_ALLERGEN_IDS, guestAllergenSelection } from "./guestAllergens.js";

test("a named allergen is kept and still counts as an allergy flag", () => {
  const selected = guestAllergenSelection(["egg", "gluten", "gluten"], false);
  assert.equal(selected.allergyFlag, true);
  assert.deepEqual(selected.guestAllergens, ["gluten", "egg"]);
});

test("a flag with no named allergen still stays flagged", () => {
  const selected = guestAllergenSelection([], true);
  assert.equal(selected.allergyFlag, true);
  assert.deepEqual(selected.guestAllergens, []);
});

test("an unknown allergen is rejected", () => {
  assert.throws(() => guestAllergenSelection(["not-a-real-allergen"], true), { code: "invalid-argument" });
});

test("guest allergen ids match every translated label list", () => {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../packages/i18n/src/messages.ts"), "utf8");
  const blocks = [...source.matchAll(/allergenLabels:\s*\{([^{}]+)\}/g)];
  // HE, EN, RU, AR and the extra locale translations may share a factory.
  assert.ok(blocks.length >= 5);
  for (const block of blocks) {
    const keys = [...block[1].matchAll(/(?:^|[,;])\s*"?([A-Za-z-]+)"?\s*:/g)].map((match) => match[1]);
    assert.deepEqual(keys, GUEST_ALLERGEN_IDS);
  }
});

test("allergens are dropped when the line is not flagged", () => {
  const selected = guestAllergenSelection([], false);
  assert.equal(selected.allergyFlag, false);
  assert.deepEqual(selected.guestAllergens, []);
});

test("free text alone is unverified and always requires review", () => {
  assert.deepEqual(guestAllergenSelection([], false, "  Blue poppy <seed>  "), {
    allergyFlag: true, guestAllergens: [], allergyText: "Blue poppy <seed>",
  });
  assert.deepEqual(guestAllergenSelection(["egg"], false, ""), { allergyFlag: true, guestAllergens: ["egg"] });
  for (const malformed of [42, "a".repeat(161), "one\u0000two"]) {
    assert.throws(() => guestAllergenSelection([], false, malformed), { code: "invalid-argument" });
  }
});
