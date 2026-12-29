export const STAFF_ROLES = ["RESTAURANT_OWNER", "SHIFT_MANAGER"];

const isMap = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const validId = (value) => typeof value === "string" && value.length > 0;

/** True when the account stores independent per-restaurant memberships. */
export function hasStaffMemberships(profile) {
  return Boolean(profile) && STAFF_ROLES.includes(profile.role) && isMap(profile.memberships);
}

function membershipOf(restaurantId, role, branchId, active) {
  return {
    restaurantId,
    role,
    branchId: role === "SHIFT_MANAGER" && validId(branchId) ? branchId : null,
    active: active === true,
  };
}

/** Every restaurant membership of a staff account, keyed by restaurant ID. */
export function staffMemberships(profile) {
  const rows = new Map();
  if (!profile || !STAFF_ROLES.includes(profile.role)) return rows;
  if (hasStaffMemberships(profile)) {
    for (const [restaurantId, entry] of Object.entries(profile.memberships)) {
      if (!validId(restaurantId) || !isMap(entry) || !STAFF_ROLES.includes(entry.role)) continue;
      rows.set(restaurantId, membershipOf(restaurantId, entry.role, entry.branchId, entry.active));
    }
    return rows;
  }
  if (profile.role === "RESTAURANT_OWNER") {
    for (const restaurantId of Array.isArray(profile.restaurantIds) ? profile.restaurantIds : []) {
      if (validId(restaurantId)) rows.set(restaurantId, membershipOf(restaurantId, "RESTAURANT_OWNER", null, profile.active));
    }
  } else if (validId(profile.restaurantId)) {
    rows.set(profile.restaurantId, membershipOf(profile.restaurantId, "SHIFT_MANAGER", profile.branchId, profile.active));
  }
  return rows;
}

export function staffMembership(profile, restaurantId) {
  return validId(restaurantId) ? staffMemberships(profile).get(restaurantId) ?? null : null;
}

/**
 * The account as seen inside one restaurant. Legacy accounts and platform
 * admins are returned unchanged. Accounts with memberships become a
 * single-restaurant profile that carries no other tenant data.
 */
export function staffProfileFor(profile, restaurantId) {
  if (!hasStaffMemberships(profile)) return profile;
  const { memberships: _memberships, membershipRestaurantIds: _ids, ...account } = profile;
  const membership = staffMembership(profile, restaurantId);
  if (profile.active !== true || !membership?.active
    || (membership.role === "SHIFT_MANAGER" && !membership.branchId)) {
    return { ...account, role: "", active: false, restaurantIds: [], restaurantId: null, branchId: null };
  }
  const owner = membership.role === "RESTAURANT_OWNER";
  return {
    ...account,
    role: membership.role,
    active: true,
    restaurantIds: owner ? [restaurantId] : [],
    restaurantId: owner ? null : restaurantId,
    branchId: owner ? null : membership.branchId,
  };
}

/**
 * Stored fields for a multi-restaurant account. The legacy top-level fields
 * project ownership only while every active membership is an ownership.
 * Otherwise they carry no scope, so a reader unaware of memberships fails
 * closed and the document stays out of legacy shift-manager queries.
 */
export function staffMembershipFields(rows) {
  const entries = [...rows.values()];
  const owners = entries.filter((row) => row.active && row.role === "RESTAURANT_OWNER").map((row) => row.restaurantId);
  const managed = entries.some((row) => row.active && row.role === "SHIFT_MANAGER" && row.branchId);
  return {
    memberships: Object.fromEntries(entries.map((row) => [row.restaurantId, { ...row }])),
    membershipRestaurantIds: entries.map((row) => row.restaurantId),
    role: managed ? "SHIFT_MANAGER" : "RESTAURANT_OWNER",
    active: owners.length > 0 || managed,
    restaurantIds: managed ? [] : owners,
    restaurantId: null,
    branchId: null,
  };
}
