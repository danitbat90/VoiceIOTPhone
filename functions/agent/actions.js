import { randomUUID } from "node:crypto";
import { matchModifierOption } from "./modifierFollowUp.js";

function asArray(value) { return Array.isArray(value) ? value : []; }
function finiteNumber(value, label, { min = Number.NEGATIVE_INFINITY } = {}) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min) throw new Error(`${label} is not a valid canonical number.`);
  return parsed;
}
function money(value) { return Math.round(finiteNumber(value, "Money value") * 100) / 100; }

function lineTotal(line) {
  const modifierTotal = asArray(line.modifiers).reduce((sum, option) => sum + finiteNumber(option.priceDelta ?? 0, "Modifier price delta"), 0);
  const unitPrice = finiteNumber(line.unitPrice, "Unit price", { min: 0 });
  const quantity = finiteNumber(line.quantity, "Line quantity", { min: 0 });
  const effectiveUnitPrice = unitPrice + modifierTotal;
  if (effectiveUnitPrice < 0) throw new Error("Canonical modifiers cannot reduce a line below zero.");
  return money(effectiveUnitPrice * quantity);
}

function subtotal(items) {
  return money(asArray(items).reduce((sum, line) => sum + finiteNumber(line.lineTotal, "Line total", { min: 0 }), 0));
}

function operatingAvailable(restaurant, branch, table) {
  return restaurant?.active !== false
    && restaurant?.orderingEnabled !== false
    && branch?.active !== false
    && branch?.orderingEnabled !== false
    && table?.active !== false
    && !["PAUSED", "CLOSED"].includes(String(branch?.kitchenStatus ?? "OPEN"));
}

async function getCanonicalOperationalState(tx, db, context) {
  const restaurantRef = db.collection("restaurants").doc(context.restaurant.id);
  const branchRef = db.collection("branches").doc(context.branch.id);
  const tableRef = db.collection("tables").doc(context.table.id);
  const [restaurantSnap, branchSnap, tableSnap] = await Promise.all([
    tx.get(restaurantRef), tx.get(branchRef), tx.get(tableRef),
  ]);
  if (!restaurantSnap.exists || !branchSnap.exists || !tableSnap.exists) throw new Error("Canonical restaurant/branch/table state is missing.");
  const restaurant = restaurantSnap.data();
  const branch = branchSnap.data();
  const table = tableSnap.data();
  if (branch.restaurantId !== context.restaurant.id || table.restaurantId !== context.restaurant.id || table.branchId !== context.branch.id) {
    throw new Error("Canonical restaurant/branch/table tenant chain is invalid.");
  }
  return { restaurant, branch, table, orderingAvailable: operatingAvailable(restaurant, branch, table) };
}

async function getCanonicalMenuItem(tx, db, context, menuItemId) {
  const itemRef = db.collection("menuItems").doc(menuItemId);
  const itemSnap = await tx.get(itemRef);
  if (!itemSnap.exists) throw new Error(`Menu item ${menuItemId} does not exist.`);
  const item = { id: itemSnap.id, ...itemSnap.data() };
  if (item.restaurantId !== context.restaurant.id) throw new Error(`Menu item ${menuItemId} belongs to a different restaurant.`);
  finiteNumber(item.price, `Menu item ${menuItemId} price`, { min: 0 });

  const menuRef = db.collection("menus").doc(String(item.menuId ?? ""));
  const categoryRef = db.collection("menuCategories").doc(String(item.categoryId ?? ""));
  const branchSettingRef = db.collection("menuItemBranchSettings").doc(`${context.branch.id}_${menuItemId}`);
  const modifierQuery = db.collection("modifierGroups").where("menuItemId", "==", menuItemId);
  const [menuSnap, categorySnap, branchSettingSnap, modifierSnap] = await Promise.all([
    tx.get(menuRef), tx.get(categoryRef), tx.get(branchSettingRef), tx.get(modifierQuery),
  ]);
  if (!menuSnap.exists || !categorySnap.exists) throw new Error(`Menu item ${menuItemId} has incomplete menu/category references.`);
  const menu = menuSnap.data();
  const category = categorySnap.data();
  const setting = branchSettingSnap.exists ? branchSettingSnap.data() : null;
  const menuBranches = asArray(menu.branchIds).map(String);
  const available = menu.restaurantId === context.restaurant.id
    && category.restaurantId === context.restaurant.id
    && category.menuId === item.menuId
    && menu.active !== false
    && category.active !== false
    && (menuBranches.length === 0 || menuBranches.includes(context.branch.id))
    && item.available !== false
    && setting?.available !== false;
  if (!available) throw new Error(`Menu item ${menuItemId} is not currently available in this branch.`);

  const modifierGroups = modifierSnap.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((group) => group.restaurantId === context.restaurant.id && group.menuItemId === menuItemId);
  return { item, menu, category, setting, modifierGroups };
}

function normalizeInstruction(value) {
  return String(value ?? "").trim().toLocaleLowerCase();
}

function extractOmissionTargets(text) {
  const value = String(text ?? "").trim();
  if (!value) return [];
  const targets = [];
  const patterns = [
    /(?:no|without|hold the)\s+([\p{L}][\p{L}'-]{0,30}(?:\s+[\p{L}][\p{L}'-]{0,30})?)/giu,
    /(?:בלי|ללא)\s+([\p{L}][\p{L}'-]{0,30}(?:\s+[\p{L}][\p{L}'-]{0,30})?)/gu,
    /(?:без)\s+([\p{L}][\p{L}'-]{0,30}(?:\s+[\p{L}][\p{L}'-]{0,30})?)/gu,
  ];
  for (const pattern of patterns) {
    for (const match of value.matchAll(pattern)) {
      const target = String(match[1] ?? "")
        .trim()
        .replace(/\s+(?:please|and|also|with|בבקשה|וגם|עם)\b.*$/iu, "")
        .replace(/[.,!?]+$/u, "")
        .trim();
      if (target) targets.push(target);
    }
  }
  return [...new Set(targets)];
}

function leftoverAfterOmissions(text, targets) {
  let leftover = String(text ?? "");
  for (const target of targets) {
    leftover = leftover.replace(
      new RegExp(`(?:no|without|hold the|בלי|ללא|без)\\s+${target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "giu"),
      " ",
    );
  }
  return leftover
    .replace(/[.,!?]/gu, " ")
    .replace(/\b(please|and|also|just|only|the|a|an|בבקשה|וגם|רק|את)\b/giu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function stripOmissionPrefix(value) {
  return normalizeInstruction(value).replace(/^(?:no|without|hold(?: the)?|none|plain|בלי|ללא|без)\s+/u, "").trim();
}

function matchOmissionOption(target, groups) {
  const value = stripOmissionPrefix(target);
  if (!value) return null;
  for (const group of asArray(groups)) {
    for (const option of asArray(group.options)) {
      if (!isOmissionOptionName(option.name)) continue;
      const remainder = stripOmissionPrefix(option.name);
      if (!remainder) continue;
      if (remainder === value || remainder.includes(value) || value.includes(remainder)) {
        return { group, option };
      }
    }
  }
  return null;
}

function isOmissionOptionName(name) {
  const value = normalizeInstruction(name);
  return /(?:^|\s)(?:no|without|hold|none|plain|בלי|ללא|без)(?:\s|$)/u.test(value);
}

function mapSpecialInstructionsToModifiers(canonical, selectedOptionIds, specialInstructions) {
  const selected = [...asArray(selectedOptionIds).map(String)];
  const text = String(specialInstructions ?? "").trim();
  if (!text) return { modifierOptionIds: selected, specialInstructions: "" };

  const targets = extractOmissionTargets(text);
  if (!targets.length || leftoverAfterOmissions(text, targets)) {
    throw new Error("AI item-level free-form special instructions are disabled. Use canonical modifierOptionIds or request human review for unsupported preparation changes.");
  }

  const groups = asArray(canonical.modifierGroups);

  for (const target of targets) {
    const omissionMatch = matchOmissionOption(target, groups) || matchOmissionOption(text, groups);
    if (omissionMatch?.option?.id) {
      selected.push(String(omissionMatch.option.id));
      continue;
    }

    const addOnMatch = matchModifierOption(target, groups);
    const optionalSkip = addOnMatch
      && addOnMatch.group?.required !== true
      && Number(addOnMatch.group?.minSelections ?? 0) === 0;
    if (optionalSkip && addOnMatch.option?.id) {
      const optionId = String(addOnMatch.option.id);
      for (let index = selected.length - 1; index >= 0; index -= 1) {
        if (selected[index] === optionId) selected.splice(index, 1);
      }
      continue;
    }

    throw new Error("AI item-level free-form special instructions are disabled. Use canonical modifierOptionIds or request human review for unsupported preparation changes.");
  }

  return { modifierOptionIds: [...new Set(selected)], specialInstructions: "" };
}

function validateAndSnapshotModifiers(canonical, selectedOptionIds) {
  const selected = new Set(asArray(selectedOptionIds).map(String));
  const snapshots = [];
  for (const group of canonical.modifierGroups) {
    const options = asArray(group.options);
    const chosen = options.filter((option) => selected.has(String(option.id)));
    const min = Number(group.minSelections ?? 0);
    const max = Number(group.maxSelections ?? options.length);
    if (chosen.length < min || (group.required === true && chosen.length === 0)) {
      throw new Error(`${canonical.item.name} / ${group.name}: required modifier selection is missing.`);
    }
    if (chosen.length > max) throw new Error(`${canonical.item.name} / ${group.name}: too many modifier options were selected.`);
    for (const option of chosen) {
      if (option.available === false) throw new Error(`${canonical.item.name} / ${group.name}: selected modifier ${option.id} is unavailable.`);
      const priceDelta = finiteNumber(option.priceDelta ?? 0, `Modifier option ${option.id} price delta`);
      snapshots.push({
        groupId: String(group.id),
        groupName: String(group.name ?? ""),
        optionId: String(option.id),
        optionName: String(option.name ?? ""),
        priceDelta,
      });
    }
  }
  for (const optionId of selected) {
    const found = canonical.modifierGroups.some((group) => asArray(group.options).some((option) => String(option.id) === optionId));
    if (!found) throw new Error(`${canonical.item.name}: modifier option ${optionId} does not belong to this menu item.`);
  }
  return snapshots;
}

export async function resolveAgentActionsInTransaction(tx, db, context, actions, liveOrderSnap) {
  const operations = await getCanonicalOperationalState(tx, db, context);
  const currentOrder = liveOrderSnap?.exists ? liveOrderSnap.data() : context.orderDraft;
  let items = asArray(currentOrder?.items).map((line) => ({
    ...line,
    modifiers: asArray(line.modifiers),
    quantity: finiteNumber(line.quantity ?? 0, "Existing order quantity", { min: 0 }),
    unitPrice: finiteNumber(line.unitPrice ?? 0, "Existing order unit price", { min: 0 }),
    lineTotal: finiteNumber(line.lineTotal ?? 0, "Existing order line total"),
  }));
  let guestNotes = String(currentOrder?.guestNotes ?? "");
  let requiresHuman = false;
  let orderTouched = false;
  let orderTransition = null;
  const currentStatus = String(currentOrder?.status ?? "DRAFT");
  let effectiveStatus = currentStatus;

  if (currentOrder && !["DRAFT", "PENDING_CONFIRMATION"].includes(currentStatus)
    && actions.some((action) => ["ADD_ITEM", "REMOVE_ITEM", "UPDATE_QUANTITY", "SET_GUEST_NOTES", "REQUEST_ORDER_CONFIRMATION", "CONFIRM_ORDER"].includes(action.type))) {
    throw new Error(`Order in status ${currentStatus} is no longer editable by the conversational agent.`);
  }

  for (const action of actions) {
    if (action.type === "ADD_ITEM") {
      if (!operations.orderingAvailable) throw new Error("Ordering is currently unavailable for this restaurant/branch/table.");
      if (!Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > 20) throw new Error("ADD_ITEM quantity must be an integer from 1 to 20.");
      if (typeof action.specialInstructions !== "string" || action.specialInstructions.length > 500) throw new Error("ADD_ITEM special instructions are invalid.");
      const canonical = await getCanonicalMenuItem(tx, db, context, action.menuItemId);
      const mapped = mapSpecialInstructionsToModifiers(canonical, action.modifierOptionIds, action.specialInstructions);
      const modifiers = validateAndSnapshotModifiers(canonical, mapped.modifierOptionIds);
      const line = {
        lineId: randomUUID(),
        menuItemId: canonical.item.id,
        name: String(canonical.item.name ?? ""),
        quantity: action.quantity,
        unitPrice: finiteNumber(canonical.item.price, `Menu item ${canonical.item.id} price`, { min: 0 }),
        modifiers,
        specialInstructions: mapped.specialInstructions,
      };
      items.push({ ...line, lineTotal: lineTotal(line) });
      orderTouched = true;
      continue;
    }

    if (action.type === "REMOVE_ITEM") {
      if (!items.some((line) => line.lineId === action.lineId)) throw new Error(`Order line ${action.lineId} does not exist.`);
      items = items.filter((line) => line.lineId !== action.lineId);
      orderTouched = true;
      continue;
    }

    if (action.type === "UPDATE_QUANTITY") {
      if (!operations.orderingAvailable) throw new Error("Ordering is currently unavailable for this restaurant/branch/table.");
      if (!Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > 20) throw new Error("UPDATE_QUANTITY quantity must be an integer from 1 to 20.");
      if (!items.some((line) => line.lineId === action.lineId)) throw new Error(`Order line ${action.lineId} does not exist.`);
      items = items.map((line) => line.lineId === action.lineId
        ? { ...line, quantity: action.quantity, lineTotal: lineTotal({ ...line, quantity: action.quantity }) }
        : line);
      orderTouched = true;
      continue;
    }

    if (action.type === "SET_GUEST_NOTES") {
      if (typeof action.notes !== "string" || action.notes.length > 1000) throw new Error("Guest notes must contain at most 1000 characters.");
      guestNotes = action.notes.trim();
      orderTouched = true;
      continue;
    }

    if (action.type === "REQUEST_ORDER_CONFIRMATION") {
      if (!currentOrder || !items.length) throw new Error("Cannot request confirmation without a non-empty order draft.");
      if (effectiveStatus === "DRAFT") {
        orderTransition = { fromStatus: currentStatus, toStatus: "PENDING_CONFIRMATION", guestConfirmed: false };
        effectiveStatus = "PENDING_CONFIRMATION";
      } else if (effectiveStatus !== "PENDING_CONFIRMATION") {
        throw new Error(`Order in status ${effectiveStatus} cannot be staged for guest confirmation.`);
      }
      continue;
    }

    if (action.type === "CONFIRM_ORDER") {
      if (!currentOrder || !items.length) throw new Error("Cannot confirm a missing or empty order draft.");
      if (effectiveStatus !== "PENDING_CONFIRMATION") {
        throw new Error("Guest confirmation is accepted only after the draft was explicitly staged for confirmation.");
      }
      orderTransition = { fromStatus: currentStatus, toStatus: "CONFIRMED", guestConfirmed: true };
      effectiveStatus = "CONFIRMED";
      continue;
    }

    if (action.type === "REQUEST_HUMAN") requiresHuman = true;
  }

  if (orderTouched && items.length === 0 && currentOrder && ["DRAFT", "PENDING_CONFIRMATION"].includes(currentStatus)) {
    orderTransition = { fromStatus: currentStatus, toStatus: "CANCELLED", guestConfirmed: false };
  } else if (orderTouched && currentOrder && currentStatus === "PENDING_CONFIRMATION" && !orderTransition) {
    // Any content change after the guest was shown a confirmation snapshot invalidates that snapshot.
    orderTransition = { fromStatus: "PENDING_CONFIRMATION", toStatus: "DRAFT", guestConfirmed: false };
  }

  return {
    items,
    guestNotes,
    requiresHuman,
    orderTouched,
    subtotal: subtotal(items),
    canonicalCurrency: String(operations.restaurant.currency ?? context.restaurant.currency ?? "ILS"),
    orderTransition,
  };
}
