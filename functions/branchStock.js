import { FieldValue } from "firebase-admin/firestore";
import { TableSessionError } from "./tableSession.js";

const STATES = new Set(["AVAILABLE", "LIMITED", "OUT_OF_STOCK", "HIDDEN"]);

function fail(code, message) {
  throw new TableSessionError(code, message);
}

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

function assertRowStock(item, row, quantity) {
  if (row == null) return;
  if (row.available === false) {
    fail("failed-precondition", `${itemName(item)} is unavailable.`);
  }
  const state = stockStatusOf(row);
  if (state == null) return;
  if (!STATES.has(state) || state === "HIDDEN" || state === "OUT_OF_STOCK") {
    fail("failed-precondition", `${itemName(item)} is unavailable.`);
  }
  if (state === "LIMITED") {
    const left = row.stockLeft;
    if (!Number.isInteger(left) || left < 1 || quantity > left) {
      fail("failed-precondition", `${itemName(item)} is unavailable.`);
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
    const settingLeft = limitedStockLeft(setting);
    if (settingLeft == null) continue;
    if (quantity > settingLeft) fail("failed-precondition", `${itemName(item)} is unavailable.`);
    writes.push({ menuItemId, nextLeft: settingLeft - quantity });
  }
  return writes;
}

export function applyLimitedStock(tx, db, branchId, writes) {
  for (const write of writes) {
    const ref = db.collection("menuItemBranchSettings").doc(`${branchId}_${write.menuItemId}`);
    tx.set(ref, {
      stockLeft: write.nextLeft,
      ...(write.nextLeft === 0 ? {
        stockStatus: "OUT_OF_STOCK",
        available: false,
        stockOutAt: FieldValue.serverTimestamp(),
      } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
}
