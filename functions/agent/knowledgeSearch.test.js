import test from "node:test";
import assert from "node:assert/strict";
import { firestoreKnowledgeSearch, scoreText } from "./tools.js";

test("scoreText matches Hebrew guest phrases embedded in English KB copy", () => {
  const haystack = 'Blue lantern house secret … ask "מה הסוד של הבית?" or "what is the blue lantern secret?"';
  assert.ok(scoreText("מה הסוד של הבית ?", haystack) > 0);
  assert.ok(scoreText("blue lantern secret", haystack) > 0);
});

test("firestoreKnowledgeSearch retries without kind when FAQ filter misses GENERAL stories", async () => {
  const rows = new Map([
    ["kb-secret", {
      restaurantId: "demo-restaurant",
      branchId: null,
      active: true,
      kind: "GENERAL",
      language: "he",
      title: "Blue lantern house secret",
      content: 'Ask "מה הסוד של הבית?" for the Blue Lantern house secret flatbread amuse.',
      tags: ["secret"],
    }],
  ]);
  const db = {
    collection() {
      return {
        where() {
          return {
            async get() {
              return {
                docs: [...rows.entries()].map(([id, data]) => ({ id, data: () => data })),
              };
            },
          };
        },
      };
    },
  };
  const context = { restaurant: { id: "demo-restaurant" }, branch: { id: "demo-branch" } };
  const withWrongKind = await firestoreKnowledgeSearch(db, context, {
    query: "מה הסוד של הבית ?",
    kind: "FAQ",
    language: null,
    maxResults: 5,
  });
  assert.equal(withWrongKind.length, 1);
  assert.equal(withWrongKind[0].row.id, "kb-secret");
  assert.match(withWrongKind[0].row.title, /Blue lantern/i);
});
