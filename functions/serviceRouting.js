import { FieldValue } from "firebase-admin/firestore";
import { TableSessionError } from "./tableSession.js";
import { staffProfileFor } from "./staffMemberships.js";

const kinds = ["WATER", "NAPKINS", "CUTLERY", "HIGH_CHAIR", "TAKEAWAY", "STAFF", "BILL", "MISSING_ITEM", "RETURN_DISH", "COLD", "WRONG", "OTHER"];
const standard = ["RUNNERS", "BAR", "KITCHEN", "HOSTESS"];
const cleanId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,180}$/.test(value);
const fail = (code, message) => { throw new TableSessionError(code, message); };

export async function configureBranchServiceRoutes(db, uid, input) {
  const { restaurantId, branchId } = input;
  if (!uid) fail("unauthenticated", "Sign in required.");
  if (!cleanId(restaurantId) || !cleanId(branchId)) fail("invalid-argument", "Choose a branch.");
  const ref = db.collection("branchServiceRoutes").doc(branchId);
  return db.runTransaction(async tx => {
    const [user, branch, current] = await Promise.all([
      tx.get(db.collection("users").doc(uid)), tx.get(db.collection("branches").doc(branchId)), tx.get(ref),
    ]);
    const profile = staffProfileFor(user.data(), restaurantId);
    if (profile?.active !== true || !(profile.role === "PLATFORM_ADMIN"
      || profile.role === "RESTAURANT_OWNER" && profile.restaurantIds?.includes(restaurantId))) fail("permission-denied", "Owner access required.");
    if (branch.data()?.restaurantId !== restaurantId || branch.data()?.active === false) fail("failed-precondition", "Branch unavailable.");
    const stations = await tx.get(db.collection("preparationStations").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId));
    const eligible = stations.docs.filter(doc => doc.data().status !== "PAUSED").map(doc => ({ id: doc.id, name: String(doc.data().name || doc.id) }));
    const valid = new Set(eligible.map(station => station.id));
    if (input.routes !== undefined) {
      if (!input.routes || typeof input.routes !== "object" || Array.isArray(input.routes)) fail("invalid-argument", "Invalid route configuration.");
      for (const [kind, stationId] of Object.entries(input.routes)) {
        if (!kinds.includes(kind) || !valid.has(stationId)) fail("invalid-argument", "Only active stations in this branch can receive requests.");
      }
      tx.set(ref, { restaurantId, branchId, routes: input.routes, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
      return { stations: eligible, routes: input.routes };
    }
    const routes = current.data()?.restaurantId === restaurantId ? current.data().routes ?? {} : {};
    return { stations: eligible, routes: Object.fromEntries(Object.entries(routes).filter(([kind, stationId]) => kinds.includes(kind) && valid.has(stationId))) };
  });
}

export async function resolveServiceRoute(tx, db, scope, kind) {
  const branchId = scope.branch.id;
  const restaurantId = scope.restaurant.id;
  const configured = (await tx.get(db.collection("branchServiceRoutes").doc(branchId))).data();
  const customId = configured?.restaurantId === restaurantId && configured.branchId === branchId ? configured.routes?.[kind] : null;
  if (cleanId(customId)) {
    const station = (await tx.get(db.collection("preparationStations").doc(customId))).data();
    if (station?.restaurantId === restaurantId && station.branchId === branchId && station.status !== "PAUSED") {
      return { targetStation: "PREPARATION", targetStationId: customId };
    }
  }
  const standardTarget = scope.restaurant.serviceRoutes?.[kind];
  return { targetStation: standard.includes(standardTarget) ? standardTarget : "RUNNERS" };
}
