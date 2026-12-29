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
    return {
      id: ref.id,
      exists: () => data !== undefined,
      data: () => data,
    };
  }),
  onSnapshot: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  serverTimestamp: vi.fn(() => "server-time"),
  setDoc: vi.fn(async (ref: { path: string }, data: Record<string, unknown>) => {
    firestore.writes.push({ op: "set", path: ref.path, data: { ...data } });
  }),
  updateDoc: vi.fn(async (ref: { path: string }, data: Record<string, unknown>) => {
    firestore.writes.push({ op: "update", path: ref.path, data: { ...data } });
    firestore.docs.set(ref.path, { ...firestore.docs.get(ref.path), ...data });
  }),
  where: vi.fn(),
  writeBatch: vi.fn(),
}));

import { createRestaurant, getRestaurantProfile, updateRestaurantProfile } from "./management";

const db = {} as Firestore;

describe("restaurant payment provider defaults", () => {
  beforeEach(() => {
    firestore.writes.length = 0;
    firestore.docs.clear();
  });

  it("creates a restaurant with paymentProviderId none", async () => {
    const id = await createRestaurant(db, {
      name: "Harbor",
      timezone: "Asia/Jerusalem",
      contactEmail: "owner@harbor.example",
      phone: "03-0000000",
    });

    expect(id).toBe("created-restaurant");
    expect(firestore.writes).toHaveLength(1);
    expect(firestore.writes[0]?.op).toBe("add");
    expect(firestore.writes[0]?.data.paymentProviderId).toBe("none");
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["empty", ""],
    ["unknown", "bit"],
  ] as const)("loads a %s provider as none without writing", async (_label, paymentProviderId) => {
    const stored: Record<string, unknown> = { name: "Harbor" };
    if (paymentProviderId !== undefined) stored.paymentProviderId = paymentProviderId;
    firestore.docs.set("restaurants/legacy", stored);

    const loaded = await getRestaurantProfile(db, "legacy");

    expect(loaded?.paymentProviderId).toBe("none");
    expect(firestore.writes).toEqual([]);
    expect(firestore.docs.get("restaurants/legacy")).toBe(stored);
    expect(stored.paymentProviderId).toBe(paymentProviderId);
  });

  it("loads an explicit demo provider as demo without writing", async () => {
    const stored = { name: "Harbor", paymentProviderId: "demo" };
    firestore.docs.set("restaurants/demo", stored);

    const loaded = await getRestaurantProfile(db, "demo");

    expect(loaded?.paymentProviderId).toBe("demo");
    expect(firestore.writes).toEqual([]);
    expect(firestore.docs.get("restaurants/demo")).toEqual({ name: "Harbor", paymentProviderId: "demo" });
  });

  it("loads an explicit none provider as none without writing", async () => {
    const stored = { name: "Harbor", paymentProviderId: "none" };
    firestore.docs.set("restaurants/closed", stored);

    const loaded = await getRestaurantProfile(db, "closed");

    expect(loaded?.paymentProviderId).toBe("none");
    expect(firestore.writes).toEqual([]);
    expect(stored).toEqual({ name: "Harbor", paymentProviderId: "none" });
  });

  it.each([
    ["missing", undefined, false],
    ["null", null, false],
    ["true", true, true],
    ["false", false, false],
  ] as const)("loads PayPlus flag %s as %s without writing", async (_label, payplusPaymentsEnabled, expected) => {
    const stored: Record<string, unknown> = { name: "Harbor" };
    if (payplusPaymentsEnabled !== undefined) stored.payplusPaymentsEnabled = payplusPaymentsEnabled;
    firestore.docs.set("restaurants/payplus", stored);

    const loaded = await getRestaurantProfile(db, "payplus");

    expect(loaded?.payplusPaymentsEnabled).toBe(expected);
    expect(loaded?.cashPaymentsEnabled).toBe(true);
    expect(firestore.writes).toEqual([]);
    expect(firestore.docs.get("restaurants/payplus")).toBe(stored);
  });

  it("saves an explicitly selected demo provider", async () => {
    firestore.docs.set("restaurants/explicit", { name: "Harbor", paymentProviderId: "none" });

    await updateRestaurantProfile(db, "explicit", { paymentProviderId: "demo" });

    expect(firestore.writes).toEqual([
      expect.objectContaining({
        op: "update",
        path: "restaurants/explicit",
        data: expect.objectContaining({ paymentProviderId: "demo" }),
      }),
    ]);
    expect(firestore.docs.get("restaurants/explicit")?.paymentProviderId).toBe("demo");
  });

  it("saves an explicit PayPlus owner flag", async () => {
    firestore.docs.set("restaurants/payplus-save", { name: "Harbor" });

    await updateRestaurantProfile(db, "payplus-save", { payplusPaymentsEnabled: false });

    expect(firestore.writes).toEqual([
      expect.objectContaining({
        op: "update",
        path: "restaurants/payplus-save",
        data: expect.objectContaining({ payplusPaymentsEnabled: false }),
      }),
    ]);
    expect(firestore.docs.get("restaurants/payplus-save")?.payplusPaymentsEnabled).toBe(false);
  });
});
