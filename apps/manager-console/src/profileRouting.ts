import type { UserProfile } from "@voice-iot-waiter/firebase-data";

export type ProfileRoute =
  | { kind: "SHIFT_QUEUE"; restaurantId: string; branchId: string }
  | { kind: "KITCHEN"; restaurantId: string; branchId: string }
  | { kind: "CONTROL_DASHBOARD" }
  | { kind: "INVALID"; reason: string };

function branchRoute(
  profile: Pick<UserProfile, "restaurantId" | "branchId">,
  kind: "SHIFT_QUEUE" | "KITCHEN",
): ProfileRoute {
  const restaurantId = profile.restaurantId?.trim();
  const branchId = profile.branchId?.trim();
  if (!restaurantId || !branchId) {
    return { kind: "INVALID", reason: "This access is missing its restaurant or branch assignment." };
  }
  return { kind, restaurantId, branchId };
}

export function routeForProfile(
  profile: Pick<UserProfile, "role" | "restaurantId" | "branchId">,
): ProfileRoute {
  if (profile.role === "SHIFT_MANAGER" || profile.role === "HOSTESS" || profile.role === "WAITER") {
    return branchRoute(profile, "SHIFT_QUEUE");
  }
  if (profile.role === "KITCHEN_EMPLOYEE") {
    return branchRoute(profile, "KITCHEN");
  }

  if (profile.role === "PLATFORM_ADMIN" || profile.role === "RESTAURANT_OWNER") {
    return { kind: "CONTROL_DASHBOARD" };
  }

  return { kind: "INVALID", reason: "This platform profile has an unsupported role." };
}
