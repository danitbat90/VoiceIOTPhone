import test from "node:test";
import assert from "node:assert/strict";
import { _resetMenuCatalogCacheForTests, getCachedMenuCatalog, invalidateLocalMenuCatalog } from "./menuCatalogCache.js";

function fakeVersionDb(state) {
  return {
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              state.versionReads += 1;
              const version = name === "agentMenuCatalogVersions"
                ? state.restaurantVersions[id]
                : state.branchVersions[id];
              return version === undefined
                ? { exists: false, data: () => undefined }
                : { exists: true, data: () => ({ version }) };
            },
          };
        },
      };
    },
  };
}

const context = {
  restaurant: { id: "r1" },
  branch: { id: "b1" },
};

test("menu catalog is loaded once and reused across agent turns", async () => {
  _resetMenuCatalogCacheForTests();
  const state = { restaurantVersions: { r1: 1 }, branchVersions: { r1__b1: 2 }, versionReads: 0 };
  const db = fakeVersionDb(state);
  let loads = 0;
  const loader = async () => { loads += 1; return [{ id: "salmon" }]; };

  const first = await getCachedMenuCatalog(db, context, loader);
  const second = await getCachedMenuCatalog(db, context, loader);

  assert.equal(first.meta.status, "MISS");
  assert.equal(typeof first.meta.loadMs, "number");
  assert.ok(first.meta.loadMs >= 0);
  assert.equal(second.meta.status, "HIT");
  assert.equal(second.meta.loadMs, 0);
  assert.equal(loads, 1);
  assert.deepEqual(second.catalog, [{ id: "salmon" }]);
  // Two tiny version docs are read once; the second turn reuses the short version cache.
  assert.equal(state.versionReads, 2);
});

test("local invalidation refreshes only when the menu/availability changed", async () => {
  _resetMenuCatalogCacheForTests();
  const state = { restaurantVersions: { r1: 1 }, branchVersions: { r1__b1: 1 }, versionReads: 0 };
  const db = fakeVersionDb(state);
  let loads = 0;
  const loader = async () => [{ revision: ++loads }];

  await getCachedMenuCatalog(db, context, loader);
  invalidateLocalMenuCatalog("r1", "b1");
  const refreshed = await getCachedMenuCatalog(db, context, loader);

  assert.equal(loads, 2);
  assert.equal(refreshed.meta.status, "MISS");
  assert.deepEqual(refreshed.catalog, [{ revision: 2 }]);
});
