import { describe, expect, it } from "vitest";
import { guestLimitChangeAllowed, mayEditFloorPlan, mayManageWaitlist, maySeatParty, normalizeSeatingBoard } from "./seating";
import type { UserProfile } from "./types";

function profile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: "user-1",
    role: "SHIFT_MANAGER",
    displayName: "Host",
    email: "host@example.com",
    active: true,
    restaurantIds: [],
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    ...overrides,
  };
}

const table = { restaurantId: "restaurant-a", branchId: "branch-a" };

describe("seating authorization", () => {
  it("lets managers and the dedicated hostess station seat their branch, not worker logins", () => {
    expect(maySeatParty(profile(), table)).toBe(true);
    expect(maySeatParty({ ...profile(), uid: "", role: "HOSTESS" }, table)).toBe(true);
    for (const role of ["WAITER", "HOSTESS", "KITCHEN_EMPLOYEE"]) {
      const legacy = profile({ role: role as UserProfile["role"] });
      expect(maySeatParty(legacy, table)).toBe(false);
      expect(mayEditFloorPlan(legacy, table)).toBe(false);
      expect(mayManageWaitlist(legacy, table)).toBe(false);
    }
    expect(maySeatParty(profile({ branchId: "branch-b" }), table)).toBe(false);
    expect(maySeatParty(profile({ role: "RESTAURANT_OWNER", restaurantId: null, branchId: null, restaurantIds: ["restaurant-a"] }), table)).toBe(true);
    expect(maySeatParty(profile({ role: "RESTAURANT_OWNER", restaurantId: null, branchId: null, restaurantIds: ["restaurant-b"] }), table)).toBe(false);
  });

  it("lets only a platform admin or the restaurant owner edit the floor plan", () => {
    expect(mayEditFloorPlan(profile({ role: "PLATFORM_ADMIN", restaurantId: null, branchId: null }), table)).toBe(true);
    expect(mayEditFloorPlan(profile({ role: "RESTAURANT_OWNER", restaurantId: null, branchId: null, restaurantIds: ["restaurant-a"] }), table)).toBe(true);
    expect(mayEditFloorPlan(profile({ role: "RESTAURANT_OWNER", restaurantId: null, branchId: null, restaurantIds: ["restaurant-b"] }), table)).toBe(false);
    expect(mayEditFloorPlan(profile({ role: "SHIFT_MANAGER" }), table)).toBe(false);
    expect(mayEditFloorPlan({ ...profile(), uid: "", role: "HOSTESS" }, table)).toBe(false);
    expect(mayEditFloorPlan(profile({ role: "RESTAURANT_OWNER", active: false, restaurantId: null, branchId: null, restaurantIds: ["restaurant-a"] }), table)).toBe(false);
  });

  it("keeps the waitlist to the hostess and platform admin", () => {
    expect(mayManageWaitlist({ ...profile(), uid: "", role: "HOSTESS" }, table)).toBe(true);
    expect(mayManageWaitlist({ ...profile(), uid: "", role: "HOSTESS", branchId: "branch-b" }, table)).toBe(false);
    expect(mayManageWaitlist(profile({ role: "SHIFT_MANAGER" }), table)).toBe(false);
    expect(mayManageWaitlist(profile({ role: "PLATFORM_ADMIN", restaurantId: null, branchId: null }), table)).toBe(true);
  });

  it("allows a lower guest limit only down to the current participants", () => {
    expect(guestLimitChangeAllowed(4, 2)).toBe(true);
    expect(guestLimitChangeAllowed(2, 2)).toBe(true);
    expect(guestLimitChangeAllowed(1, 2)).toBe(false);
    expect(guestLimitChangeAllowed(0, 0)).toBe(false);
    expect(guestLimitChangeAllowed(41, 1)).toBe(false);
  });

  it("exposes a clearing identity only for the table awaiting that visit's clearing", () => {
    const board = normalizeSeatingBoard({ tables: [
      { id: "a", seatingStatus: "NEEDS_CLEARING", clearingSessionId: "visit-a", clearingOutstandingMinor: 0 },
      { id: "b", seatingStatus: "NEEDS_CLEARING" },
      { id: "c", seatingStatus: "SEATED", clearingSessionId: "old" },
    ] }, table);
    expect(board.tables.map((row) => row.clearingSessionId)).toEqual(["visit-a", null, null]);
  });

  it("keeps full guest names and ignores a missing floor position", () => {
    const board = normalizeSeatingBoard({
      tables: [{
        id: "table-1",
        label: "4",
        area: "PATIO",
        posX: 140,
        seatingStatus: "SEATED",
        session: {
          sessionId: "session-1",
          guestLimit: 3,
          participantCount: 1,
          participants: [{ authUid: "guest-1", displayName: "Noa Levi" }],
          outstandingMinor: 0,
        },
      }],
    }, { restaurantId: "restaurant-a", branchId: "branch-a" });
    expect(board.tables[0]?.posX).toBeNull();
    expect(board.tables[0]?.session?.participants[0]?.displayName).toBe("Noa Levi");
    expect(board.tables[0]?.session?.guestLimit).toBe(3);
  });
});
