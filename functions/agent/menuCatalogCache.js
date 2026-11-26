import { FieldValue } from "firebase-admin/firestore";

const DEFAULT_CATALOG_TTL_MS = 4 * 60 * 60 * 1000;
const DEFAULT_VERSION_CHECK_TTL_MS = 5 * 1000;

function positiveIntFromEnv(name, fallback) {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

const catalogTtlMs = () => positiveIntFromEnv("AGENT_MENU_CACHE_TTL_MS", DEFAULT_CATALOG_TTL_MS);
const versionCheckTtlMs = () => positiveIntFromEnv("AGENT_MENU_VERSION_CHECK_TTL_MS", DEFAULT_VERSION_CHECK_TTL_MS);

const catalogCache = new Map();
const versionCache = new Map();
const inflightLoads = new Map();

function cacheKey(context) {
  return `${String(context.restaurant.id)}::${String(context.branch.id)}`;
}

function restaurantVersionId(context) {
  return String(context.restaurant.id);
}

function branchVersionId(context) {
  return `${String(context.restaurant.id)}__${String(context.branch.id)}`;
}

function versionNumber(snapshot) {
  if (!snapshot?.exists) return 0;
  const parsed = Number(snapshot.data()?.version ?? 0);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

async function readVersionPair(db, context, { force = false } = {}) {
  const key = cacheKey(context);
  const now = Date.now();
  const cached = versionCache.get(key);
  if (!force && cached && cached.expiresAt > now) {
    return { restaurantVersion: cached.restaurantVersion, branchVersion: cached.branchVersion, fromCache: true };
  }

  const [restaurantSnap, branchSnap] = await Promise.all([
    db.collection("agentMenuCatalogVersions").doc(restaurantVersionId(context)).get(),
    db.collection("agentMenuBranchVersions").doc(branchVersionId(context)).get(),
  ]);
  const value = {
    restaurantVersion: versionNumber(restaurantSnap),
    branchVersion: versionNumber(branchSnap),
    expiresAt: now + versionCheckTtlMs(),
  };
  versionCache.set(key, value);
  return { restaurantVersion: value.restaurantVersion, branchVersion: value.branchVersion, fromCache: false };
}

/**
 * Return a canonical menu catalog cached across agent turns in the current Functions process.
 *
 * The full menu is rebuilt only on:
 * - cold process start / first use,
 * - the 4-hour safety TTL,
 * - an event-driven restaurant menu version change,
 * - an event-driven branch availability/settings version change.
 *
 * To make invalidation work across different Cloud Functions instances, warm instances check two
 * tiny version documents at most once per AGENT_MENU_VERSION_CHECK_TTL_MS (5s by default). They do
 * not re-query menu collections on every guest message.
 */
export async function getCachedMenuCatalog(db, context, loadFreshCatalog) {
  const key = cacheKey(context);
  const now = Date.now();
  const versions = await readVersionPair(db, context);
  const cached = catalogCache.get(key);

  if (cached
    && cached.expiresAt > now
    && cached.restaurantVersion === versions.restaurantVersion
    && cached.branchVersion === versions.branchVersion) {
    return {
      catalog: cached.catalog,
      meta: {
        status: "HIT",
        ageMs: Math.max(0, now - cached.loadedAt),
        loadMs: 0,
        restaurantVersion: cached.restaurantVersion,
        branchVersion: cached.branchVersion,
      },
    };
  }

  if (inflightLoads.has(key)) {
    const waitedFrom = Date.now();
    const loaded = await inflightLoads.get(key);
    return {
      catalog: loaded.catalog,
      meta: {
        ...loaded.meta,
        status: "WAITED_FOR_REFRESH",
        // Wall time spent waiting on the in-flight load (not the loader itself).
        loadMs: Math.max(0, Date.now() - waitedFrom),
      },
    };
  }

  const loadPromise = (async () => {
    const loadStartedAt = Date.now();
    const catalog = await loadFreshCatalog();
    const loadedAt = Date.now();
    const loadMs = Math.max(0, loadedAt - loadStartedAt);
    const entry = {
      catalog,
      loadedAt,
      expiresAt: loadedAt + catalogTtlMs(),
      restaurantVersion: versions.restaurantVersion,
      branchVersion: versions.branchVersion,
    };
    catalogCache.set(key, entry);
    return {
      catalog,
      meta: {
        status: cached ? "REFRESH" : "MISS",
        ageMs: 0,
        loadMs,
        restaurantVersion: entry.restaurantVersion,
        branchVersion: entry.branchVersion,
      },
    };
  })();

  inflightLoads.set(key, loadPromise);
  try {
    return await loadPromise;
  } finally {
    inflightLoads.delete(key);
  }
}

function removeMatchingCatalogEntries(restaurantId, branchId = null) {
  const restaurantPrefix = `${String(restaurantId)}::`;
  for (const key of catalogCache.keys()) {
    if (!key.startsWith(restaurantPrefix)) continue;
    if (branchId && key !== `${String(restaurantId)}::${String(branchId)}`) continue;
    catalogCache.delete(key);
    versionCache.delete(key);
  }
}

export function invalidateLocalMenuCatalog(restaurantId, branchId = null) {
  if (!restaurantId) return;
  removeMatchingCatalogEntries(restaurantId, branchId);
}

async function bumpVersion(db, collectionName, id, extra = {}) {
  if (!id) return;
  await db.collection(collectionName).doc(id).set({
    ...extra,
    version: FieldValue.increment(1),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}

async function restaurantIdForChange(db, data) {
  const direct = String(data?.restaurantId ?? "").trim();
  if (direct) return direct;
  const menuItemId = String(data?.menuItemId ?? "").trim();
  if (!menuItemId) return "";
  const itemSnap = await db.collection("menuItems").doc(menuItemId).get();
  return itemSnap.exists ? String(itemSnap.data()?.restaurantId ?? "").trim() : "";
}

/**
 * Called by Firestore write triggers. Static menu changes invalidate every branch for a restaurant;
 * branch-setting changes invalidate only that restaurant/branch catalog.
 */
export async function handleMenuCatalogDocumentChange(db, collectionName, beforeSnapshot, afterSnapshot) {
  const before = beforeSnapshot?.exists ? beforeSnapshot.data() : null;
  const after = afterSnapshot?.exists ? afterSnapshot.data() : null;
  const rows = [before, after].filter(Boolean);
  if (!rows.length) return;

  if (collectionName === "menuItemBranchSettings") {
    const pairs = new Map();
    for (const row of rows) {
      const restaurantId = await restaurantIdForChange(db, row);
      const branchId = String(row?.branchId ?? "").trim();
      if (restaurantId && branchId) pairs.set(`${restaurantId}::${branchId}`, { restaurantId, branchId });
    }
    await Promise.all([...pairs.values()].map(async ({ restaurantId, branchId }) => {
      invalidateLocalMenuCatalog(restaurantId, branchId);
      await bumpVersion(db, "agentMenuBranchVersions", `${restaurantId}__${branchId}`, { restaurantId, branchId });
    }));
    return;
  }

  const restaurants = new Set();
  for (const row of rows) {
    const restaurantId = await restaurantIdForChange(db, row);
    if (restaurantId) restaurants.add(restaurantId);
  }
  await Promise.all([...restaurants].map(async (restaurantId) => {
    invalidateLocalMenuCatalog(restaurantId);
    await bumpVersion(db, "agentMenuCatalogVersions", restaurantId, { restaurantId });
  }));
}

export function _resetMenuCatalogCacheForTests() {
  catalogCache.clear();
  versionCache.clear();
  inflightLoads.clear();
}
