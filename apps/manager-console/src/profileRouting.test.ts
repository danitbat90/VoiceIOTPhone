import type { UserProfile } from "@voice-iot-waiter/firebase-data";
import { describe, expect, it } from "vitest";
import { routeForProfile } from "./profileRouting";

function profile(
  role: UserProfile["role"],
  restaurantId: string | null = null,
  branchId: string | null = null,
) {
  return { role, restaurantId, branchId };
}

describe("profile routing", () => {
  it("routes a fully scoped shift manager directly to the queue", () => {
    expect(routeForProfile(profile("SHIFT_MANAGER", "restaurant-1", "branch-1"))).toEqual({
      kind: "SHIFT_QUEUE",
      restaurantId: "restaurant-1",
      branchId: "branch-1",
    });
  });

  it("fails closed for malformed shift-manager profiles", () => {
    expect(routeForProfile(profile("SHIFT_MANAGER", "restaurant-1", null))).toMatchObject({
      kind: "INVALID",
    });
    expect(routeForProfile(profile("SHIFT_MANAGER", " ", "branch-1"))).toMatchObject({
      kind: "INVALID",
    });
  });

  it("routes waiters to the floor and kitchen employees to the kitchen", () => {
    expect(routeForProfile(profile("WAITER", "restaurant-1", "branch-1"))).toEqual({
      kind: "SHIFT_QUEUE",
      restaurantId: "restaurant-1",
      branchId: "branch-1",
    });
    expect(routeForProfile(profile("HOSTESS", "restaurant-1", "branch-1"))).toEqual({
      kind: "SHIFT_QUEUE",
      restaurantId: "restaurant-1",
      branchId: "branch-1",
    });
    expect(routeForProfile(profile("KITCHEN_EMPLOYEE", "restaurant-1", "branch-1"))).toEqual({
      kind: "KITCHEN",
      restaurantId: "restaurant-1",
      branchId: "branch-1",
    });
    expect(routeForProfile(profile("KITCHEN_EMPLOYEE", "restaurant-1", null))).toMatchObject({
      kind: "INVALID",
    });
  });

  it("routes administrative roles to the control dashboard", () => {
    expect(routeForProfile(profile("PLATFORM_ADMIN"))).toEqual({ kind: "CONTROL_DASHBOARD" });
    expect(routeForProfile(profile("RESTAURANT_OWNER"))).toEqual({ kind: "CONTROL_DASHBOARD" });
  });
});
