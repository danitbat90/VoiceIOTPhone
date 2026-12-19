import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase/firestore";

const firestore = vi.hoisted(() => {
  const writes: Array<{ op: string; path: string; data: Record<string, unknown> }> = [];
  const docs = new Map<string, Record<string, unknown>>();
  return { writes, docs };
});

vi.mock("firebase/firestore", () => ({
  Timestamp: { now: () => ({}) },
  addDoc: vi.fn(async (ref: { path: string }, data: Record<string, unknown>) => {
    const id = "created-restaurant";
    const path = `${ref.path}/${id}`;
    firestore.docs.set(path, { ...data });
    firestore.writes.push({ op: "add", path, data: { ...data } });
    return { id };
  }),
  arrayUnion: vi.fn(),
  collection: vi.fn((_db: unknown, name: string) => ({ path: name })),
  doc: vi.fn((_db: unknown, collectionName: string, id: string) => ({ path: `${collectionName}/${id}`, id })),
  getDoc: vi.fn(async (ref: { path: string; id: string }) => {
    const data = firestore.docs.get(ref.path);
    return { id: ref.id, exists: () => data !== undefined, data: () => data };
  }),
  onSnapshot: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  serverTimestamp: vi.fn(() => "server-time"),
  setDoc: vi.fn(),
  updateDoc: vi.fn(async (ref: { path: string }, data: Record<string, unknown>) => {
    firestore.writes.push({ op: "update", path: ref.path, data: { ...data } });
    firestore.docs.set(ref.path, { ...firestore.docs.get(ref.path), ...data });
  }),
  where: vi.fn(),
  writeBatch: vi.fn(),
}));

import { createRestaurant, getRestaurantProfile, updateRestaurantProfile } from "./management";
import { DEFAULT_RESTAURANT_THEME_ID, RESTAURANT_THEME_IDS, canEditRestaurantTheme, normalizeRestaurantThemeId } from "./restaurantTheme";

const db = {} as Firestore;

describe("restaurant theme contract", () => {
  beforeEach(() => {
    firestore.writes.length = 0;
    firestore.docs.clear();
  });

  it("registers the premium themes and the original bronze default", () => {
    expect(RESTAURANT_THEME_IDS).toEqual([
      "gaia-bronze",
      "navy-champagne",
      "mocha-luxury",
      "forest-gold",
      "burgundy-elegance",
      "black-silver",
      "sage-sand",
      "midnight-plum",
      "terracotta-caramel",
      "petrol-copper",
      "midnight-pearl",
      "olive-limestone",
      "aubergine-rose",
      "cobalt-porcelain",
      "noir-bronze",
      "blue-mist",
      "champagne-blush",
    ]);
    expect(DEFAULT_RESTAURANT_THEME_ID).toBe("gaia-bronze");
    expect(normalizeRestaurantThemeId(undefined)).toBe("gaia-bronze");
    expect(normalizeRestaurantThemeId("neon")).toBe("gaia-bronze");
    expect(canEditRestaurantTheme("RESTAURANT_OWNER")).toBe(true);
    expect(canEditRestaurantTheme("PLATFORM_ADMIN")).toBe(true);
    expect(canEditRestaurantTheme("SHIFT_MANAGER")).toBe(false);
    expect(canEditRestaurantTheme("HOSTESS")).toBe(false);
    expect(canEditRestaurantTheme("WAITER")).toBe(false);
  });

  it("creates a restaurant on the default theme", async () => {
    await createRestaurant(db, {
      name: "Harbor",
      timezone: "Asia/Jerusalem",
      contactEmail: "owner@harbor.example",
      phone: "03-0000000",
    });
    expect(firestore.writes[0]?.data.themeId).toBe("gaia-bronze");
    expect(firestore.writes[0]?.data.voiceEnabled).toBe(true);
  });

  it("loads a restaurant without a saved theme as bronze and does not write", async () => {
    firestore.docs.set("restaurants/legacy", { name: "Harbor" });
    const loaded = await getRestaurantProfile(db, "legacy");
    expect(loaded?.themeId).toBe("gaia-bronze");
    expect(firestore.writes).toEqual([]);
  });

  it("saves a known theme and rejects an invented one", async () => {
    firestore.docs.set("restaurants/harbor", { name: "Harbor", themeId: "gaia-bronze" });
    await updateRestaurantProfile(db, "harbor", { themeId: "midnight-plum" });
    expect(firestore.docs.get("restaurants/harbor")?.themeId).toBe("midnight-plum");
    await updateRestaurantProfile(db, "harbor", { themeId: "petrol-copper" });
    expect(firestore.docs.get("restaurants/harbor")?.themeId).toBe("petrol-copper");
    await expect(updateRestaurantProfile(db, "harbor", { themeId: "neon" })).rejects.toThrow(/theme/i);
    expect(firestore.docs.get("restaurants/harbor")?.themeId).toBe("petrol-copper");
  });
});
