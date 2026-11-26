import { describe, expect, it, vi } from "vitest";
import type { UserProfile } from "./types";
import {
  copyGuestEntryUrl,
  guestTableEntryUrl,
  mapTableEntryFields,
  mayManageTableEntry,
  normalizeTableEntryTokenResult,
  tableEntryCallableInput,
  tableEntryControls,
  tableEntryPresence,
} from "./tableEntry";

const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789ABCD";
const table = { restaurantId: "restaurant-a", branchId: "branch-a" };

function profile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: "user-1",
    role: "RESTAURANT_OWNER",
    displayName: "Owner",
    email: "owner@example.com",
    active: true,
    restaurantIds: ["restaurant-a"],
    restaurantId: null,
    branchId: null,
    ...overrides,
  };
}

describe("table entry token contract", () => {
  it("reads only a well-formed token and a known state", () => {
    expect(mapTableEntryFields({ publicToken: TOKEN, publicTokenState: "ACTIVE" })).toEqual({
      publicToken: TOKEN,
      publicTokenState: "ACTIVE",
    });
    expect(mapTableEntryFields({ publicToken: "short", publicTokenState: "ACTIVE" })).toEqual({
      publicToken: null,
      publicTokenState: null,
    });
    expect(mapTableEntryFields({ publicToken: TOKEN, publicTokenState: "PAUSED" })).toEqual({
      publicToken: null,
      publicTokenState: null,
    });
    expect(tableEntryPresence({ publicToken: TOKEN, publicTokenState: "DISABLED" })).toBe("DISABLED");
    expect(tableEntryPresence({ publicToken: null, publicTokenState: null })).toBe("NONE");
  });

  it("builds a guest URL from the current origin and the /g path", () => {
    expect(guestTableEntryUrl("https://voiceiotwaiter.web.app", TOKEN)).toBe(
      `https://voiceiotwaiter.web.app/g/${TOKEN}`,
    );
    expect(guestTableEntryUrl("http://127.0.0.1:5174/manager/", TOKEN)).toBe(
      `http://127.0.0.1:5174/g/${TOKEN}`,
    );
    expect(guestTableEntryUrl("http://192.168.1.20:5174/", TOKEN)).toBe(
      `http://192.168.1.20:5174/g/${TOKEN}`,
    );
    expect(guestTableEntryUrl("not a url", TOKEN)).toBeNull();
    expect(guestTableEntryUrl("https://voiceiotwaiter.web.app", "table-4")).toBeNull();
  });

  it("limits management to admin, the owning restaurant, and the shift manager's branch", () => {
    expect(mayManageTableEntry(profile({ role: "PLATFORM_ADMIN", restaurantIds: [] }), table)).toBe(true);
    expect(mayManageTableEntry(profile(), table)).toBe(true);
    expect(mayManageTableEntry(profile({ restaurantIds: ["restaurant-b"] }), table)).toBe(false);
    expect(mayManageTableEntry(profile({
      role: "SHIFT_MANAGER",
      restaurantIds: [],
      restaurantId: "restaurant-a",
      branchId: "branch-a",
    }), table)).toBe(true);
    expect(mayManageTableEntry(profile({
      role: "SHIFT_MANAGER",
      restaurantIds: [],
      restaurantId: "restaurant-a",
      branchId: "branch-b",
    }), table)).toBe(false);
    expect(mayManageTableEntry(profile({ role: "WAITER", restaurantId: "restaurant-a", branchId: "branch-a" }), table)).toBe(false);
    expect(mayManageTableEntry(profile({ role: "KITCHEN_EMPLOYEE", restaurantId: "restaurant-a", branchId: "branch-a" }), table)).toBe(false);
    expect(mayManageTableEntry(profile({ active: false }), table)).toBe(false);
  });

  it("offers issue, replace, disable, enable, and revoke only for the matching state", () => {
    expect(tableEntryControls("NONE")).toMatchObject({ canIssue: true, canReplace: false, showQr: false, showUrl: false });
    expect(tableEntryControls("ACTIVE")).toMatchObject({
      canIssue: false, canReplace: true, canDisable: true, canEnable: false, canRevoke: true, showQr: true,
    });
    expect(tableEntryControls("DISABLED")).toMatchObject({
      canDisable: false, canEnable: true, canRevoke: true, showQr: false, showUrl: true,
    });
    expect(tableEntryControls("REVOKED")).toMatchObject({
      canEnable: false, canRevoke: false, canReplace: true, showQr: false,
    });
  });

  it("sends only tableId and action, and keeps the token out of non-issue results", () => {
    expect(tableEntryCallableInput({ tableId: " table-1 " })).toEqual({ tableId: "table-1", action: "issue" });
    expect(tableEntryCallableInput({ tableId: "table-1", action: "revoke" })).toEqual({
      tableId: "table-1",
      action: "revoke",
    });
    expect(normalizeTableEntryTokenResult({
      tableId: "table-1",
      publicToken: TOKEN,
      entryPath: `/g/${TOKEN}`,
      publicTokenState: "ACTIVE",
    }, "ignored")).toEqual({
      tableId: "table-1",
      publicToken: TOKEN,
      entryPath: `/g/${TOKEN}`,
      publicTokenState: "ACTIVE",
    });
    expect(normalizeTableEntryTokenResult({ tableId: "table-1", publicTokenState: "DISABLED" }, "table-1")).toEqual({
      tableId: "table-1",
      publicTokenState: "DISABLED",
    });
    expect(() => normalizeTableEntryTokenResult({ publicTokenState: "OPEN" as "ACTIVE" }, "table-1")).toThrow(/unexpected status/);
  });

  it("copies the guest URL that was generated", async () => {
    const url = guestTableEntryUrl("https://voiceiotwaiter.web.app", TOKEN);
    const writeText = vi.fn(async () => undefined);
    await copyGuestEntryUrl(url!, writeText);
    expect(writeText).toHaveBeenCalledWith(`https://voiceiotwaiter.web.app/g/${TOKEN}`);
  });
});
