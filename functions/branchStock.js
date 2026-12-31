import { FieldValue } from "firebase-admin/firestore";
import { TableSessionError } from "./tableSession.js";

const STATES = new Set(["AVAILABLE", "LIMITED", "OUT_OF_STOCK", "HIDDEN"]);

function itemName(item) {
  return item?.name || "Menu item";
}

/** Canonical stockStatus wins. Legacy availability is used only when stockStatus is absent. */
export function stockStatusOf(row) {
  if (row == null) return null;
  if (row.stockStatus != null && String(row.stockStatus) !== "") return String(row.stockStatus);
  if (row.availability != null && String(row.availability) !== "") return String(row.availability);
  return null;
}

function unavailableStock(item) {
  const error = new TableSessionError("failed-precondition", `${itemName(item)} is unavailable.`);
  error.orderFailure = { reason: "ITEM_UNAVAILABLE", menuItemId: item.id };
  throw error;
}

function assertRowStock(item, row, quantity) {
  if (row == null) return;
  if (row.available === false) {
    unavailableStock(item);
  }
  const state = stockStatusOf(row);
  if (state == null) return;
  if (!STATES.has(state) || state === "HIDDEN" || state === "OUT_OF_STOCK") {
    unavailableStock(item);
  }
  if (state === "LIMITED") {
    const left = row.stockLeft;
    if (!Number.isInteger(left) || left < 1 || quantity > left) {
      unavailableStock(item);
    }
  }
}

export function assertBranchStock(item, setting, quantity = 1) {
  const qty = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
  assertRowStock(item, item, qty);
  assertRowStock(item, setting, qty);
}

function limitedStockLeft(row) {
  if (!row || stockStatusOf(row) !== "LIMITED") return null;
  const left = row.stockLeft;
  return Number.isInteger(left) ? left : null;
}

export function planLimitedStock(lines, items, settings) {
  const quantityByItem = new Map();
  for (const line of lines) {
    quantityByItem.set(line.menuItemId, (quantityByItem.get(line.menuItemId) ?? 0) + Number(line.quantity ?? 0));
  }
  const writes = [];
  for (const [menuItemId, quantity] of quantityByItem) {
    const setting = settings.get(menuItemId);
    const item = items.get(menuItemId);
    assertBranchStock(item, setting, quantity);
    const itemLeft = limitedStockLeft(item);
    const settingLeft = limitedStockLeft(setting);
    if (itemLeft == null && settingLeft == null) continue;
    writes.push({
      menuItemId,
      itemLeft: itemLeft == null ? null : itemLeft - quantity,
      branchLeft: settingLeft == null ? null : settingLeft - quantity,
    });
  }
  return writes;
}

function stockUpdate(stockLeft) {
  return {
    stockLeft,
    ...(stockLeft === 0 ? {
      stockStatus: "OUT_OF_STOCK",
      available: false,
      stockOutAt: FieldValue.serverTimestamp(),
    } : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

export function applyLimitedStock(tx, db, branchId, writes) {
  for (const { menuItemId, itemLeft, branchLeft } of writes) {
    if (itemLeft != null) {
      tx.update(db.collection("menuItems").doc(menuItemId), stockUpdate(itemLeft));
    }
    if (branchLeft != null) {
      tx.update(db.collection("menuItemBranchSettings").doc(`${branchId}_${menuItemId}`), stockUpdate(branchLeft));
    }
  }
}

// Manual menu edits are direct Firestore writes. Use the source update time
// for the shift boundary and a stable document ID for retried events.
export async function recordManualStockOut(db, before, after) {
  const current = after.data();
  if (!current || stockStatusOf(current) !== "OUT_OF_STOCK"
    || stockStatusOf(before.data()) === "OUT_OF_STOCK") return;
  const { restaurantId, branchId, menuItemId } = current;
  if (!restaurantId) return;
  // Automatic depletion already writes an audit row in the order transaction.
  if (current.stockOutAt?.isEqual(current.updatedAt)
    && !current.stockOutAt.isEqual(before.data()?.stockOutAt)) return;
  const item = menuItemId ? (await db.collection("menuItems").doc(menuItemId).get()).data() : current;
  if (!item || item.restaurantId !== restaurantId) return;
  const menu = item.menuId ? (await db.collection("menus").doc(item.menuId).get()).data() : null;
  if (menu && menu.restaurantId !== restaurantId) return;
  const branches = await db.collection("branches").where("restaurantId", "==", restaurantId).get();
  const batch = db.batch();
  const time = after.updateTime;
  for (const branch of branches.docs) {
    if ((branchId && branch.id !== branchId) || (item.branchId && item.branchId !== branch.id)) continue;
    if (menu?.branchIds?.length && !menu.branchIds.includes(branch.id)) continue;
    const id = `stock_${after.ref.parent.id}_${after.id}_${branch.id}_${time.seconds}_${time.nanoseconds}`;
    batch.set(db.collection("auditLogs").doc(id), {
      restaurantId, branchId: branch.id, action: "STOCK_CHANGED", createdAt: time,
      detail: { menuItemId: menuItemId ?? after.id, nameSnapshot: item.name ?? null, status: "OUT_OF_STOCK" },
    });
  }
  await batch.commit();
}
