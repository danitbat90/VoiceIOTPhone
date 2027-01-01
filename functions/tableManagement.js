import { FieldValue } from "firebase-admin/firestore";
import { TableSessionError } from "./tableSession.js";
import { staffProfileFor } from "./staffMemberships.js";
import { canonicalTableLabel, parseManagedTableSettings, canManageTableStructure } from "./tableManagementRules.js";

const fail = (code, message) => { throw new TableSessionError(code, message); };

function docId(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 200 || value.includes("/") || [".", ".."].includes(value)) {
    fail("invalid-argument", "Invalid table or branch identifier.");
  }
  return value;
}

function tableArea(area) {
  if (area == null || area === "") return null;
  if (area === "INSIDE" || area === "PATIO" || (typeof area === "string" && /^CUSTOM:[^\r\n]{1,40}$/.test(area) && area.slice(7).trim() === area.slice(7))) return area;
  fail("invalid-argument", "Invalid table area.");
}

/**
 * Serializes all branch-wide structural changes via a private lock document,
 * checking legacy table labels too. No migration or client-maintained index is
 * required. The server also checks the current table for an occupied visit.
 */
export async function manageTable(db, uid, action, input) {
  if (!uid) fail("unauthenticated", "Owner authentication is required.");
  if (!["create", "update", "delete"].includes(action)) fail("invalid-argument", "Invalid table operation.");
  const tableRef = action === "create" ? db.collection("tables").doc() : db.collection("tables").doc(docId(input?.tableId));
  const settings = action === "delete" ? null : parseManagedTableSettings(input);
  return db.runTransaction(async (tx) => {
    const account = (await tx.get(db.collection("users").doc(docId(uid)))).data();
    const current = action === "create" ? null : (await tx.get(tableRef)).data();
    if (action !== "create" && !current) fail("not-found", "Table not found.");
    const branchId = docId(current?.branchId ?? input?.branchId);
    const restaurantId = docId(current?.restaurantId ?? input?.restaurantId);
    const profile = staffProfileFor(account, restaurantId);
    if (!profile?.active || (profile.role !== "PLATFORM_ADMIN"
      && (profile.role !== "RESTAURANT_OWNER" || !Array.isArray(profile.restaurantIds) || !profile.restaurantIds.includes(restaurantId)))) {
      fail("permission-denied", "Owner access is required for this restaurant.");
    }
    const branch = (await tx.get(db.collection("branches").doc(branchId))).data();
    if (branch?.restaurantId !== restaurantId) fail("failed-precondition", "Table branch does not belong to this restaurant.");
    if (current && !canManageTableStructure(current)) fail("failed-precondition", "Table must be free before it can be changed or deleted.");
    const lockRef = db.collection("tableStructureLocks").doc(branchId);
    await tx.get(lockRef);
    if (settings) {
      const peers = await tx.get(db.collection("tables").where("branchId", "==", branchId));
      if (peers.docs.some((peer) => peer.id !== tableRef.id && canonicalTableLabel(peer.data().label) === canonicalTableLabel(settings.label))) {
        fail("already-exists", "This table number is already used in the branch.");
      }
    }
    tx.set(lockRef, { restaurantId, branchId, updatedAt: FieldValue.serverTimestamp() });
    if (action === "create") {
      tx.create(tableRef, {
        restaurantId, branchId, ...settings, area: tableArea(input?.area), active: true,
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      });
    } else if (action === "update") {
      tx.update(tableRef, { ...settings, updatedAt: FieldValue.serverTimestamp() });
    } else {
      tx.delete(tableRef);
    }
    tx.set(db.collection("auditLogs").doc(), {
      restaurantId, branchId, tableId: tableRef.id, tableLabel: settings?.label ?? current.label,
      action: `TABLE_${action === "create" ? "CREATED" : action === "update" ? "SETTINGS_UPDATED" : "DELETED"}`,
      actorId: uid, actorName: profile.displayName ?? null, actorRole: profile.role, at: FieldValue.serverTimestamp(),
      before: current?.label ?? null, after: settings?.label ?? null,
    });
    return { tableId: tableRef.id };
  });
}
