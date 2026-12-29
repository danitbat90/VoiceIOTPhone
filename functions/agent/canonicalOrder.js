import { randomUUID } from "node:crypto";
import { staffProfileFor } from "../staffMemberships.js";

function array(value) { return Array.isArray(value) ? value : []; }
function money(value) { return Math.round(Number(value) * 100) / 100; }

export function callerCanOperate(account, restaurantId, branchId) {
  const profile = staffProfileFor(account, restaurantId);
  if (!profile || profile.active !== true) return false;
  if (profile.role === "PLATFORM_ADMIN") return true;
  if (profile.role === "RESTAURANT_OWNER") return array(profile.restaurantIds).includes(restaurantId);
  return profile.role === "SHIFT_MANAGER"
    && profile.restaurantId === restaurantId
    && profile.branchId === branchId;
}

export function canonicalizeOrderLine(input, item, modifierGroups) {
  const quantity = Number(input?.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw new Error("Order quantity must be an integer from 1 to 20.");
  const unitPrice = Number(item?.price);
  if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error("Canonical menu price is invalid.");
  const selectedIds = new Set(array(input?.modifierOptionIds).map(String));
  const modifiers = [];
  for (const group of array(modifierGroups)) {
    const options = array(group.options);
    const selected = options.filter((option) => selectedIds.has(String(option.id)));
    const minimum = Math.max(0, Number(group.minSelections ?? (group.required === true ? 1 : 0)));
    const maximum = Math.max(minimum, Number(group.maxSelections ?? options.length));
    if (selected.length < minimum || selected.length > maximum) throw new Error(`Invalid modifier selection for ${item.name}.`);
    for (const option of selected) {
      const priceDelta = Number(option.priceDelta ?? 0);
      if (option.available === false || !Number.isFinite(priceDelta)) throw new Error(`Unavailable or invalid modifier for ${item.name}.`);
      modifiers.push({
        groupId: String(group.id),
        groupName: String(group.name ?? ""),
        optionId: String(option.id),
        optionName: String(option.name ?? ""),
        priceDelta,
      });
      selectedIds.delete(String(option.id));
    }
  }
  if (selectedIds.size) throw new Error("A selected modifier does not belong to the menu item.");
  const specialInstructions = String(input?.specialInstructions ?? "").trim();
  if (specialInstructions.length > 500) throw new Error("Special instructions are too long.");
  const lineTotal = money((unitPrice + modifiers.reduce((sum, modifier) => sum + modifier.priceDelta, 0)) * quantity);
  if (lineTotal < 0) throw new Error("Canonical line total cannot be negative.");
  return {
    lineId: String(input?.lineId ?? "").trim() || randomUUID(),
    menuItemId: String(item.id),
    name: String(item.name ?? ""),
    quantity,
    unitPrice,
    modifiers,
    specialInstructions,
    lineTotal,
  };
}

export function canonicalOrderSubtotal(items) {
  return money(array(items).reduce((sum, line) => sum + Number(line.lineTotal), 0));
}
