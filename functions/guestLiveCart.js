import { createHash, randomBytes } from "node:crypto";
import { loadMenuCategories, menuItemIsAlcohol } from "./alcohol.js";
import { activeFoodCourses, applyExplicitDrinkTiming, drinkTimingOptions, DRINK_COURSE_UNAVAILABLE, guestCourseTasks, isDrink, resolveSubmittedDrinkTiming } from "./drinkTiming.js";
import { FieldValue } from "firebase-admin/firestore";
import { touchGuestTableView } from "./guestTablePublish.js";
import {
  parseLiveVoiceAddOrderArgs,
  parseLiveVoiceRemoveOrderArgs,
  parseLiveVoiceSubmitOrderArgs,
  parseLiveVoiceUpdateQuantityArgs,
} from "./agent/liveVoiceOrder.js";
import { TableSessionError } from "./tableSession.js";

function fail(code, message) {
  throw new TableSessionError(code, message);
}

function cartRefFor(db, scope) {
  return db.collection("draftCarts").doc(`${scope.sessionId}_${scope.authUid}`);
}

function cartSignature(line) {
  const modifiers = Array.isArray(line?.modifierOptionIds)
    ? line.modifierOptionIds.map((id) => String(id ?? "").trim()).filter(Boolean).sort()
    : [];
  const allergy = line?.allergyFlag === true ? "1" : "0";
  const allergens = Array.isArray(line?.guestAllergens)
    ? line.guestAllergens.map((id) => String(id ?? "").trim().toLowerCase()).filter(Boolean).sort()
    : [];
  const notes = String(line?.notes ?? "").trim();
  const shared = line?.shared === true ? "1" : "0";
  const allocationMode = line?.shared === true ? String(line.allocationMode ?? "") : "";
  const allocationIds = line?.shared === true && Array.isArray(line.allocationParticipantIds)
    ? line.allocationParticipantIds.map((id) => String(id ?? "").trim()).filter(Boolean).sort().join(",")
    : "";
  return `${String(line?.menuItemId ?? "").trim()}|${modifiers.join(",")}|${allergy}|${allergens.join(",")}|${notes}|${String(line?.allergyText ?? "").trim()}|${line?.drinkTiming ?? ""}|${line?.serviceOrderId ?? ""}|${shared}|${allocationMode}|${allocationIds}`;
}

function sharedCartFields(line) {
  if (line?.shared !== true) return {};
  return {
    shared: true,
    ...(line.allocationMode === "SUBSET" || line.allocationMode === "ALL" ? { allocationMode: line.allocationMode } : {}),
    allocationParticipantIds: Array.isArray(line.allocationParticipantIds)
      ? line.allocationParticipantIds.map((id) => String(id ?? "").trim()).filter(Boolean)
      : [],
  };
}

export function quoteCartLine(item, line, groups = []) {
  const quantity = Number(line?.quantity ?? 0);
  const unitPrice = Number(item?.price ?? 0);
  const safeUnit = Number.isFinite(unitPrice) && unitPrice >= 0 ? unitPrice : 0;
  const ids = new Set((Array.isArray(line?.modifierOptionIds) ? line.modifierOptionIds : []).map((id) => String(id)));
  let delta = 0;
  for (const group of groups) {
    for (const option of Array.isArray(group?.options) ? group.options : []) {
      if (!ids.has(String(option?.id ?? ""))) continue;
      const priceDelta = Number(option?.priceDelta ?? 0);
      if (Number.isFinite(priceDelta)) delta += priceDelta;
    }
  }
  return {
    unitPrice: safeUnit,
    lineTotal: Math.round((safeUnit + delta) * quantity * 100) / 100,
  };
}

export function mergeGuestCartLine(lines, incoming) {
  const next = Array.isArray(lines) ? lines.map((line) => ({ ...line })) : [];
  const signature = cartSignature(incoming);
  const existing = next.find((line) => cartSignature(line) === signature);
  if (!existing) {
    next.push(incoming);
    return next;
  }
  const quantity = Number(existing.quantity) + Number(incoming.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    fail("failed-precondition", "quantity must be an integer from 1 to 20.");
  }
  existing.quantity = quantity;
  return next;
}

function storedLines(snap) {
  return snap.exists && Array.isArray(snap.data()?.lines) ? snap.data().lines : [];
}

async function writeGuestCart(db, scope, mutate, extras = {}) {
  const sessionRef = db.collection("tableSessions").doc(scope.sessionId);
  const participantRef = sessionRef.collection("participants").doc(scope.authUid);
  const cartRef = cartRefFor(db, scope);
  const savedLines = await db.runTransaction(async (tx) => {
    const [sessionSnap, participantSnap, cartSnap] = await Promise.all([
      tx.get(sessionRef),
      tx.get(participantRef),
      tx.get(cartRef),
    ]);
    if (!sessionSnap.exists || sessionSnap.data().status !== "OPEN") {
      fail("failed-precondition", "This table session is not open.");
    }
    if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
    const session = sessionSnap.data();
    const prior = cartSnap.exists ? cartSnap.data() : null;
    const lines = await mutate(tx, storedLines(cartSnap));
    const pendingConfirmation = Object.prototype.hasOwnProperty.call(extras, "pendingConfirmation")
      ? extras.pendingConfirmation === true
      : prior?.pendingConfirmation === true && !(extras.clearPendingConfirmation === true);
    tx.set(cartRef, {
      restaurantId: session.restaurantId,
      branchId: session.branchId,
      tableSessionId: scope.sessionId,
      tableId: session.tableId,
      authUid: scope.authUid,
      lines,
      pendingConfirmation,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return lines;
  });
  await touchGuestTableView(db, scope.sessionId);
  return savedLines;
}

async function describeLines(db, lines, read = (ref) => ref.get(), includeTimingNames = false) {
  const itemIds = [...new Set(lines.map((line) => String(line.menuItemId ?? "")).filter(Boolean))];
  const snaps = await Promise.all(itemIds.map((id) => read(db.collection("menuItems").doc(id))));
  const items = new Map(snaps.filter((snap) => snap.exists).map((snap) => [snap.id, { id: snap.id, ...snap.data() }]));
  const categories = await loadMenuCategories((id) => read(db.collection("menuCategories").doc(id)), [...items.values()]);
  const stationIds = [...new Set([...items.values()].map((item) => String(item.preparationStationId ?? "")).filter(Boolean))];
  const stationSnaps = await Promise.all(stationIds.map((id) => read(db.collection("preparationStations").doc(id))));
  const stationNames = new Map(stationSnaps.filter((snap) => snap.exists).map((snap) => [snap.id, String(snap.data().name ?? "").trim()]));
  const groupSnaps = await Promise.all(itemIds.map((id) => read(db.collection("modifierGroups").where("menuItemId", "==", id))));
  const groupsByItem = new Map(itemIds.map((id, index) => [id, groupSnaps[index].docs.map((doc) => doc.data())]));
  const described = lines.map((line) => {
    const item = items.get(String(line.menuItemId ?? ""));
    const menuItemId = String(line.menuItemId ?? "");
    const quoted = quoteCartLine(item, line, groupsByItem.get(menuItemId) ?? []);
    const quantity = Number(line.quantity ?? 0);
    return {
      lineId: String(line.lineId ?? ""),
      menuItemId,
      name: String(item?.name ?? line.menuItemId ?? ""),
      ...(includeTimingNames ? { timingNames: Object.values(item?.localizedNames ?? {}).filter((name) => typeof name === "string") } : {}),
      stationName: stationNames.get(String(item?.preparationStationId ?? "")) || "",
      course: String(item?.courseType ?? ""),
      alcohol: menuItemIsAlcohol(item, categories),
      ...(line.drinkTiming ? { drinkTiming: line.drinkTiming } : {}),
      ...(line.serviceOrderId ? { serviceOrderId: line.serviceOrderId } : {}),
      quantity,
      modifierOptionIds: Array.isArray(line.modifierOptionIds) ? line.modifierOptionIds.map(String) : [],
      unitPrice: quoted.unitPrice,
      lineTotal: quoted.lineTotal,
      ...sharedCartFields(line),
    };
  });
  return {
    sentToKitchen: false,
    itemCount: described.reduce((sum, line) => sum + line.quantity, 0),
    subtotal: described.reduce((sum, line) => sum + line.lineTotal, 0),
    lines: described,
  };
}

function cartInstruction(kind) {
  if (kind === "empty") {
    return "The unsent cart is empty. This says nothing about dishes sent earlier; call get_submitted_order_status if the guest asks about those. Otherwise ask what the guest would like.";
  }
  if (kind === "added" || kind === "changed") {
    return "The change is only in the unsent cart. It has NOT been sent. Tell the guest what changed, mention that they can still change the order, and ask if they want anything else. When they say they are finished, call get_order_draft, read every line back with its stationName, and wait for an explicit yes before submit_order. Name the bar or the kitchen from stationName. Do not call a bar item a kitchen order.";
  }
  return "Read every unsent line, its quantity, and its stationName back to the guest. For four or more of one dish across lines, ask for a separate yes or no on that quantity before final review. Ask if they want to change anything. Call submit_order only after they explicitly confirm this review. Do not say a station has the order yet.";
}

function cartResult(cart, kind, extra = {}) {
  return {
    ok: true,
    trust: "CANONICAL",
    sentToKitchen: false,
    cart,
    instruction: cartInstruction(kind),
    ...extra,
  };
}

function missingCartLine(lineId) {
  return {
    ok: false,
    sentToKitchen: false,
    lineId,
    instruction: "That line is not in the unsent cart. If it was already sent to its station, a person on the floor has to change it. Do not claim it was removed.",
  };
}

export async function readGuestCartLines(db, scope) {
  const snap = await cartRefFor(db, scope).get();
  return storedLines(snap).map((line) => ({
    lineId: String(line.lineId ?? ""),
    menuItemId: String(line.menuItemId ?? ""),
    quantity: Number(line.quantity ?? 0),
    modifierOptionIds: Array.isArray(line.modifierOptionIds) ? line.modifierOptionIds.map(String) : [],
    notes: String(line.notes ?? ""),
    ...(line.drinkTiming ? { drinkTiming: line.drinkTiming } : {}),
    ...(line.serviceOrderId ? { serviceOrderId: line.serviceOrderId } : {}),
    allergyFlag: line.allergyFlag === true,
    ...(line.allergyText ? { allergyText: line.allergyText } : {}),
    guestAllergens: Array.isArray(line.guestAllergens) ? line.guestAllergens.map((id) => String(id)) : [],
    ...sharedCartFields(line),
  }));
}

export async function readGuestCartState(db, scope) {
  const snap = await cartRefFor(db, scope).get();
  return {
    lines: storedLines(snap),
    pendingConfirmation: snap.exists === true && snap.data()?.pendingConfirmation === true,
  };
}

/** Text-chat agent path: mutations are already grounded + authorized by the agent safety layer. */
export async function addGuestChatCartItem(db, scope, rawLine, validateLine) {
  const menuItemId = String(rawLine?.menuItemId ?? "").trim();
  const quantityRaw = Number(rawLine?.quantity);
  const quantity = Number.isInteger(quantityRaw) ? quantityRaw : 1;
  const modifierOptionIds = Array.isArray(rawLine?.modifierOptionIds)
    ? rawLine.modifierOptionIds.map((id) => String(id ?? "").trim()).filter(Boolean).slice(0, 30)
    : [];
  if (!menuItemId) fail("invalid-argument", "menuItemId is required.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    fail("invalid-argument", "quantity must be an integer from 1 to 20.");
  }
  const incoming = {
    lineId: randomBytes(8).toString("hex"),
    menuItemId,
    quantity,
    modifierOptionIds,
    notes: "",
  };
  const lines = await writeGuestCart(db, scope, async (tx, existing) => {
    await validateLine(tx, {
      menuItemId,
      quantity,
      modifierOptionIds,
      specialInstructions: "",
    });
    return mergeGuestCartLine(existing, incoming);
  }, { clearPendingConfirmation: true });
  return describeLines(db, lines);
}

export async function removeGuestChatCartItem(db, scope, lineId) {
  const id = String(lineId ?? "").trim();
  if (!id) fail("invalid-argument", "lineId is required.");
  let found = false;
  const lines = await writeGuestCart(db, scope, async (_tx, existing) => {
    found = existing.some((line) => String(line.lineId) === id);
    if (!found) return existing;
    return existing.filter((line) => String(line.lineId) !== id);
  }, { clearPendingConfirmation: true });
  if (!found) fail("not-found", "That order line is not on this table.");
  return describeLines(db, lines);
}

export async function updateGuestChatCartQuantity(db, scope, lineId, quantity) {
  const id = String(lineId ?? "").trim();
  const qty = Number(quantity);
  if (!id) fail("invalid-argument", "lineId is required.");
  if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
    fail("invalid-argument", "quantity must be an integer from 1 to 20.");
  }
  let found = false;
  const lines = await writeGuestCart(db, scope, async (_tx, existing) => existing.map((line) => {
    if (String(line.lineId) !== id) return line;
    found = true;
    return { ...line, quantity: qty };
  }), { clearPendingConfirmation: true });
  if (!found) fail("not-found", "That order line is not on this table.");
  return describeLines(db, lines);
}

export async function setGuestCartPendingConfirmation(db, scope, pending) {
  const lines = await writeGuestCart(db, scope, async (_tx, existing) => existing, {
    pendingConfirmation: pending === true,
  });
  if (pending === true && !lines.length) {
    fail("failed-precondition", "Cannot request confirmation without a non-empty cart.");
  }
  return describeLines(db, lines);
}

export async function readGuestLiveCart(db, scope) {
  const snap = await cartRefFor(db, scope).get();
  const cart = await describeLines(db, storedLines(snap), undefined, true);
  const drinkTimingOptions = await timingOptionsForCart(db, scope, cart);
  return cartResult(cart, cart.lines.length ? "review" : "empty", {
    drinkTimingOptions,
    ...(drinkTimingOptions.length > 1 ? {
      instruction: "Read back the cart including each drink timing. For each unresolved drink ask the guest to choose one drinkTimingOptions value in their language. Call set_drink_timing with the exact drink lineId and the quoted choice, then review the resulting cart again. A single shared timing must not be assumed for multiple drinks. Wait for explicit final confirmation before submit_order.",
    } : {}),
  });
}

export async function addGuestLiveCartItem(db, scope, rawArgs, validateLine) {
  const parsed = parseLiveVoiceAddOrderArgs(rawArgs);
  const incoming = {
    lineId: randomBytes(8).toString("hex"),
    menuItemId: parsed.menuItemId,
    quantity: parsed.quantity,
    modifierOptionIds: parsed.modifierOptionIds,
    notes: "",
  };
  const lines = await writeGuestCart(db, scope, async (tx, existing) => {
    await validateLine(tx, {
      menuItemId: parsed.menuItemId,
      quantity: parsed.quantity,
      modifierOptionIds: parsed.modifierOptionIds,
      specialInstructions: "",
    });
    return mergeGuestCartLine(existing, incoming);
  }, { clearPendingConfirmation: true });
  const cart = await describeLines(db, lines);
  const saved = cart.lines.find((line) => cartSignature(line) === cartSignature(incoming)) ?? null;
  return cartResult(cart, "added", {
    added: saved ? {
      lineId: saved.lineId,
      menuItemId: saved.menuItemId,
      name: saved.name,
      quantity: saved.quantity,
    } : null,
  });
}

export async function removeGuestLiveCartItem(db, scope, rawArgs) {
  const parsed = parseLiveVoiceRemoveOrderArgs(rawArgs);
  let found = false;
  const lines = await writeGuestCart(db, scope, async (_tx, existing) => {
    found = existing.some((line) => String(line.lineId) === parsed.lineId);
    if (!found) return existing;
    return existing.filter((line) => String(line.lineId) !== parsed.lineId);
  }, { clearPendingConfirmation: true });
  if (!found) return missingCartLine(parsed.lineId);
  return cartResult(await describeLines(db, lines), "changed", { removedLineId: parsed.lineId });
}

export async function updateGuestLiveCartQuantity(db, scope, rawArgs) {
  const parsed = parseLiveVoiceUpdateQuantityArgs(rawArgs);
  let found = false;
  const lines = await writeGuestCart(db, scope, async (_tx, existing) => existing.map((line) => {
    if (String(line.lineId) !== parsed.lineId) return line;
    found = true;
    return { ...line, quantity: parsed.quantity };
  }), { clearPendingConfirmation: true });
  if (!found) return missingCartLine(parsed.lineId);
  return cartResult(await describeLines(db, lines), "changed", {
    lineId: parsed.lineId,
    quantity: parsed.quantity,
  });
}

async function timingOptionsForCart(db, scope, cart, get = (ref) => ref.get()) {
  if (!drinkTimingOptions(cart.lines, []).length) return [];
  const [orders, tasks] = await Promise.all(["orders", "preparationTasks"].map((collection) =>
    get(db.collection(collection).where("tableSessionId", "==", scope.sessionId))));
  const read = (snapshot) => snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((row) => row.restaurantId === scope.restaurant.id && row.branchId === scope.branch.id);
  return drinkTimingOptions(cart.lines, activeFoodCourses(guestCourseTasks(read(orders), read(tasks), scope.authUid)));
}

export async function setGuestLiveDrinkTiming(db, scope, rawArgs) {
  const lineId = typeof rawArgs.lineId === "string" ? rawArgs.lineId.trim() : "";
  if (!lineId || lineId.length > 200) fail("invalid-argument", "A valid drink lineId is required.");
  const lines = await writeGuestCart(db, scope, async (tx, existing) => {
    const read = (ref) => tx.get(ref);
    const cart = await describeLines(db, existing, read, true);
    const options = await timingOptionsForCart(db, scope, cart, read);
    try {
      return applyExplicitDrinkTiming(existing, cart.lines, options, { ...rawArgs, lineId });
    } catch (error) {
      fail("failed-precondition", error.message);
    }
  }, { clearPendingConfirmation: true });
  const cart = await describeLines(db, lines, undefined, true);
  return cartResult(cart, "changed", {
    drinkTimingOptions: await timingOptionsForCart(db, scope, cart),
    instruction: "The drink timing was saved in the unsent cart. Read it back to the guest. Resolve each other drink separately before final confirmation. Nothing has been sent.",
  });
}

export async function submitGuestLiveCart(db, scope, auth, rawArgs, submitOrder) {
  parseLiveVoiceSubmitOrderArgs(rawArgs);
  const snap = await cartRefFor(db, scope).get();
  const lines = storedLines(snap);
  if (!lines.length) {
    return {
      ok: false,
      sentToKitchen: false,
      instruction: "The cart is empty, so nothing was sent. Ask what the guest would like to order.",
    };
  }
  const described = await describeLines(db, lines);
  const drinkTimingOptions = await timingOptionsForCart(db, scope, described);
  const drinks = described.lines.filter(isDrink);
  const { fallback: drinkTiming, unresolved } = resolveSubmittedDrinkTiming(drinks, drinkTimingOptions, rawArgs.drinkTiming);
  const reviewTiming = (options, pending, stale) => ({
    ok: false,
    sentToKitchen: false,
    drinkTimingOptions: options,
    unresolvedDrinkLineIds: pending.map((line) => line.lineId),
    ...(stale ? { drinkCourseUnavailable: true } : {}),
    instruction: (stale ? "The chosen course is no longer available. " : "")
      + "Nothing has been sent. Ask the guest to choose timing for each unresolved drink and save each exact line through set_drink_timing. Review the full cart and wait for explicit final confirmation.",
  });
  if (unresolved.length) {
    return reviewTiming(drinkTimingOptions, unresolved, unresolved.some((line) => line.drinkTiming ?? drinkTiming));
  }
  const version = snap.updateTime;
  const cartKey = createHash("sha256").update(`${snap.ref.path}:${version.seconds}:${version.nanoseconds}`).digest("hex");
  let submitted;
  try {
    submitted = await submitOrder(db, auth, {
      sessionId: scope.sessionId,
      idempotencyKey: `live${cartKey}`,
      cartVersion: version,
      quantityConfirmed: rawArgs.quantityConfirmed === true,
      ...(drinks.length && drinkTiming ? { drinkTiming } : {}),
    });
  } catch (error) {
    if (error?.message !== DRINK_COURSE_UNAVAILABLE) throw error;
    const options = await timingOptionsForCart(db, scope, described);
    const stale = drinks.filter((line) => line.serviceOrderId || !options.includes(line.drinkTiming ?? drinkTiming));
    return reviewTiming(options, stale.length ? stale : drinks, true);
  }
  const timings = new Set(drinks.map((line) => line.drinkTiming ?? drinkTiming));
  return {
    ok: true,
    trust: "CANONICAL",
    sentToKitchen: true,
    orderId: submitted.orderId,
    grossTotalMinor: submitted.grossTotalMinor,
    cart: described,
    ...(timings.size === 1 ? { drinkTiming: [...timings][0] } : {}),
    instruction: described.lines.some((line) => line.alcohol)
      ? "The order is in. First alcohol needs manager approval. Confirm selected timing; do not claim held drinks are already being prepared."
      : "The order is in. Confirm the selected drink timing if present. Items may wait for their course or an approval. Name only the stations and dishes listed here, and do not claim held items are already being prepared.",
  };
}
