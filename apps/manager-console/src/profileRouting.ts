import type { UserProfile } from "@voice-iot-waiter/firebase-data";

export type ProfileRoute =
  | { kind: "SHIFT_QUEUE"; restaurantId: string; branchId: string }
  | { kind: "CONTROL_DASHBOARD" }
  | { kind: "INVALID"; reason: string };

function branchRoute(
  profile: Pick<UserProfile, "restaurantId" | "branchId">,
): ProfileRoute {
  const restaurantId = profile.restaurantId?.trim();
  const branchId = profile.branchId?.trim();
  if (!restaurantId || !branchId) {
    return { kind: "INVALID", reason: "This access is missing its restaurant or branch assignment." };
  }
  return { kind: "SHIFT_QUEUE", restaurantId, branchId };
}

export function routeForProfile(
  profile: Pick<UserProfile, "role" | "restaurantId" | "branchId">,
): ProfileRoute {
  if (profile.role === "SHIFT_MANAGER") return branchRoute(profile);

  if (profile.role === "PLATFORM_ADMIN" || profile.role === "RESTAURANT_OWNER") {
    return { kind: "CONTROL_DASHBOARD" };
  }

  return { kind: "INVALID", reason: "This platform profile has an unsupported role." };
}

/** Identifies one console context: the owner dashboard or one restaurant's shift console. */
export function profileContextKey(profile: Pick<UserProfile, "role" | "restaurantId">): string {
  return profile.role === "SHIFT_MANAGER" ? `manager:${profile.restaurantId ?? ""}` : "owner";
}

/** Changes whenever the effective permissions of a context change. */
export function profileAccessKey(profile: UserProfile): string {
  return JSON.stringify([profile.uid, profile.role, profile.active, [...profile.restaurantIds].sort(), profile.restaurantId, profile.branchId]);
}

export function profileCoversRestaurant(profile: UserProfile, restaurantId: string): boolean {
  if (profile.role === "SHIFT_MANAGER") return profile.restaurantId === restaurantId;
  if (profile.role === "RESTAURANT_OWNER") return profile.restaurantIds.includes(restaurantId);
  return profile.role === "PLATFORM_ADMIN";
}

/**
 * Chooses the context to show after the account changes. The selected
 * restaurant keeps priority under its current role. Otherwise another
 * still-authorized context is used, or null when none remains.
 */
export function refreshedProfileContext(
  contexts: UserProfile[],
  current: UserProfile,
  selectedRestaurantId: string | null,
): UserProfile | null {
  const usable = contexts.filter((context) => context.active && routeForProfile(context).kind !== "INVALID");
  if (!usable.length) return null;
  const restaurantId = current.role === "SHIFT_MANAGER" ? current.restaurantId : selectedRestaurantId;
  if (restaurantId) {
    const same = usable.find((context) => profileCoversRestaurant(context, restaurantId));
    if (same) return same;
  }
  return usable.find((context) => profileContextKey(context) === profileContextKey(current)) ?? usable[0];
}
