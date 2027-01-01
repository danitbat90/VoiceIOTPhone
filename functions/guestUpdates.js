import { FieldValue } from "firebase-admin/firestore";

// Keep the signal free of order, payment and guest data. The callable still
// checks the viewer and returns their own authorized projection.
function notify(session, field) {
  return session.collection("guestUpdates").doc("current").set({
    [field]: FieldValue.serverTimestamp(),
  }, { merge: true });
}

export async function notifyGuestUpdates(db, collection, before, after) {
  const records = [before, after].filter(Boolean);
  const menu = collection === "menuItems" || collection === "menuItemBranchSettings";
  if (!menu && collection !== "restaurants") {
    const ids = new Set(records.map(row => row.tableSessionId).filter(Boolean));
    await Promise.all([...ids].map(id => notify(db.collection("tableSessions").doc(id), "bill")));
    return;
  }
  const scopes = new Map();
  for (const row of records) {
    const restaurantId = collection === "restaurants" ? row.id : row.restaurantId;
    const branchId = collection === "menuItemBranchSettings" ? row.branchId : null;
    if (restaurantId) scopes.set(JSON.stringify([restaurantId, branchId]), { restaurantId, branchId });
  }
  for (const { restaurantId, branchId } of scopes.values()) {
    let query = db.collection("tableSessions").where("restaurantId", "==", restaurantId).where("status", "==", "OPEN");
    if (branchId) query = query.where("branchId", "==", branchId);
    const sessions = await query.select().get();
    await Promise.all(sessions.docs.map(doc => notify(doc.ref, menu ? "menu" : "bill")));
  }
}
