import { operatingAvailable } from "./orderingAvailability.js";
import { FieldValue } from "firebase-admin/firestore";
import { approvalReminderOrdinal } from "./branchIncidents.js";
import { loadMenuCategories, menuItemIsAlcohol } from "./alcohol.js";
import { applyLimitedStock, assertBranchStock, planLimitedStock } from "./branchStock.js";
import { activeFoodCourses, courseOf, drinkTimingOptions, DRINK_COURSE_UNAVAILABLE, DRINK_TIMINGS, guestCourseTasks, isDrink } from "./drinkTiming.js";
import { callerCanOperate } from "./agent/canonicalOrder.js";
import { guestAllergenSelection } from "./guestAllergens.js";
import { payplusEnvironment, payplusRestaurantEnabled } from "./payments/payplus.js";
import { resolvePaymentProvider } from "./payments/providers.js";
import { isHeld, lineHeld, sharesFor } from "./payments/allocations.js";
import { linkDrink } from "./courseLinks.js";
import { effectiveStationType, storedStationType } from "./stationType.js";
import { touchGuestTableView } from "./guestTablePublish.js";
import { applySubmitAllocations, assertCartAllocations, groupSubmitLines, sharedFields } from "./sharedDrafts.js";
import { TableSessionError } from "./tableSession.js";
import { staffProfileFor } from "./staffMemberships.js";

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,80}$/;
const STATION_NAME = /^.{1,40}$/u;

function fail(code, message) {
  throw new TableSessionError(code, message);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function minorUnits(major) {
  const amount = Number(major);
  if (!Number.isFinite(amount) || amount < 0) fail("failed-precondition", "Canonical menu price is invalid.");
  return Math.round(amount * 100);
}

function serviceChargeMinor(grossItemsMinor, config) {
  const enabled = config?.enabled === true;
  const rateBps = Number(config?.rateBps ?? 0);
  if (!Number.isInteger(rateBps) || rateBps < 0) fail("failed-precondition", "Branch service charge is invalid.");
  if (!enabled || rateBps === 0 || grossItemsMinor === 0) return 0;
  return Math.round((grossItemsMinor * rateBps) / 10000);
}

function assertAnonymous(auth) {
  if (!auth?.uid || auth.uid.includes("/")) fail("unauthenticated", "Guest authentication is required.");
  const provider = auth.token?.firebase?.sign_in_provider;
  if (provider && provider !== "anonymous") fail("permission-denied", "Guest ordering requires anonymous authentication.");
}

async function requireStaff(db, uid, restaurantId, branchId) {
  if (!uid) fail("unauthenticated", "Staff authentication is required.");
  const snap = await db.collection("users").doc(uid).get();
  const profile = snap.exists ? staffProfileFor(snap.data(), restaurantId) : null;
  if (!profile || !["RESTAURANT_OWNER", "SHIFT_MANAGER", "PLATFORM_ADMIN"].includes(profile.role)
    || !callerCanOperate(profile, restaurantId, branchId)) {
    fail("permission-denied", "Caller cannot manage this branch.");
  }
  return profile;
}

function audit(tx, db, { restaurantId, branchId, actorId, actorName, role, action, detail }) {
  const ref = db.collection("auditLogs").doc();
  tx.set(ref, {
    restaurantId,
    branchId,
    actorId,
    actorName: actorName ?? null,
    role: role ?? null,
    action,
    detail,
    createdAt: FieldValue.serverTimestamp(),
  });
}

function cartLines(rawLines) {
  const lines = asArray(rawLines);
  if (lines.length > 20) fail("invalid-argument", "The cart contains too many lines.");
  const seen = new Set();
  return lines.map((line) => {
    const lineId = String(line?.lineId ?? "").trim().slice(0, 80);
    const menuItemId = String(line?.menuItemId ?? "").trim().slice(0, 200);
    const quantity = Number(line?.quantity);
    const notes = String(line?.notes ?? "").trim().slice(0, 500);
    const modifierOptionIds = asArray(line?.modifierOptionIds).map((id) => String(id ?? "").trim()).filter(Boolean).slice(0, 30);
    if (!lineId || !menuItemId || lineId.includes(":") || seen.has(lineId)) fail("invalid-argument", "A unique lineId and menuItemId are required.");
    seen.add(lineId);
    if (line.drinkTiming != null && !DRINK_TIMINGS.includes(line.drinkTiming)) fail("invalid-argument", "Drink timing is invalid.");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) fail("invalid-argument", "Cart quantity must be an integer from 1 to 20.");
    if (line?.allergyFlag !== undefined && typeof line.allergyFlag !== "boolean") {
      fail("invalid-argument", "allergyFlag must be a boolean.");
    }
    let allergens;
    try {
      allergens = guestAllergenSelection(line?.guestAllergens, line?.allergyFlag === true, line?.allergyText);
    } catch (error) {
      if (error?.code === "invalid-argument") fail("invalid-argument", error.message);
      throw error;
    }
    return {
      lineId,
      menuItemId,
      quantity,
      modifierOptionIds,
      ...(line.drinkTiming ? { drinkTiming: line.drinkTiming } : {}),
      ...(line.serviceOrderId ? { serviceOrderId: String(line.serviceOrderId) } : {}),
      notes,
      allergyFlag: allergens.allergyFlag,
      guestAllergens: allergens.guestAllergens,
      ...(allergens.allergyText ? { allergyText: allergens.allergyText } : {}),
      ...sharedFields(line),
    };
  });
}

export async function saveGuestDraftCart(db, auth, data) {
  assertAnonymous(auth);
  const sessionId = String(data?.sessionId ?? "").trim();
  if (!sessionId || sessionId.includes("/")) fail("invalid-argument", "sessionId is required.");
  const lines = cartLines(data?.lines);
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const participantRef = sessionRef.collection("participants").doc(auth.uid);
  const cartRef = db.collection("draftCarts").doc(`${sessionId}_${auth.uid}`);
  await db.runTransaction(async (tx) => {
    const [sessionSnap, participantSnap, membersSnap] = await Promise.all([
      tx.get(sessionRef),
      tx.get(participantRef),
      tx.get(sessionRef.collection("participants")),
    ]);
    if (sessionSnap.data()?.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
    assertCartAllocations(lines, new Set(membersSnap.docs.map((doc) => doc.id)));
    const session = sessionSnap.data();
    tx.set(cartRef, {
      restaurantId: session.restaurantId, branchId: session.branchId, tableSessionId: sessionId,
      tableId: session.tableId, authUid: auth.uid, lines, updatedAt: FieldValue.serverTimestamp(),
    });
  });
  await touchGuestTableView(db, sessionId);
  return { lines };
}

function componentAmount(unitPriceMinor, quantity, quantityCancelled = 0) {
  return unitPriceMinor * Math.max(0, quantity - quantityCancelled);
}

export function orderGrossMinor(order) {
  return asArray(order.lines).reduce((sum, line) => {
    const item = componentAmount(Number(line.unitPriceMinor ?? 0), Number(line.quantity ?? 0), Number(line.quantityCancelled ?? 0));
    const modifiers = asArray(line.modifiers).reduce((modifierSum, modifier) => (
      modifierSum + componentAmount(Number(modifier.unitPriceMinor ?? 0), Number(modifier.quantity ?? 0), Number(modifier.quantityCancelled ?? 0))
    ), 0);
    const writtenOff = Math.max(0, Number(line.writeOffMinor ?? 0));
    return sum + Math.max(0, item + modifiers - writtenOff);
  }, 0);
}

export function projectSession(orders, serviceCharge, paidMinor = 0, reservedMinor = 0, tipTotalMinor = 0, paymentsWithTipsCount = 0, activeTaskCount = 0) {
  const grossItemsMinor = orders.reduce((sum, order) => sum + orderGrossMinor(order), 0);
  const charge = serviceChargeMinor(grossItemsMinor, serviceCharge);
  const grossTotalMinor = grossItemsMinor + charge;
  return {
    grossItemsMinor,
    serviceChargeMinor: charge,
    grossTotalMinor,
    paidMinor,
    reservedMinor,
    sharedPayableMinor: grossTotalMinor - paidMinor - reservedMinor,
    outstandingMinor: grossTotalMinor - paidMinor,
    tipTotalMinor,
    paymentsWithTipsCount,
    openOrderCount: orders.length,
    activeTaskCount,
  };
}

function remainingQuantity(component) {
  return Math.max(0, Number(component?.quantity ?? 0)
    - Number(component?.quantityCancelled ?? 0)
    - Number(component?.quantityReserved ?? 0)
    - Number(component?.quantityPaid ?? 0));
}

export function billedQuantity(line) {
  return Math.max(0, Number(line?.quantity ?? 0) - Number(line?.quantityCancelled ?? 0));
}

export function guestBillIdentity(order, names = new Map()) {
  const nameOf = (id) => {
    const named = names.get(id);
    return typeof named === "string" ? named.trim() : "";
  };
  const beneficiary = String(order?.beneficiaryParticipantId ?? "").trim();
  const owner = String(order?.participantAuthUid ?? "").trim();
  const guestId = beneficiary || owner;
  const stored = String(order?.participantDisplayName ?? "").trim();
  return {
    guestId,
    guestName: nameOf(guestId) || stored,
    orderedByName: beneficiary && beneficiary !== owner ? (nameOf(owner) || stored) : "",
    shared: order?.shared === true,
  };
}

function publicBill(session, orders) {
  return {
    currency: session.currency || "ILS",
    grossItemsMinor: Number(session.grossItemsMinor ?? 0),
    serviceChargeMinor: Number(session.serviceChargeMinor ?? 0),
    grossTotalMinor: Number(session.grossTotalMinor ?? 0),
    paidMinor: Number(session.paidMinor ?? 0),
    outstandingMinor: Number(session.outstandingMinor ?? 0),
    sharedPayableMinor: Number(session.sharedPayableMinor ?? 0),
    orders: orders.flatMap((order) => {
      const lines = asArray(order.lines).flatMap((line) => {
        const quantity = billedQuantity(line);
        if (quantity <= 0) return [];
        const modifiers = asArray(line.modifiers);
        const availableQuantity = modifiers.reduce(
          (min, modifier) => Math.min(min, remainingQuantity(modifier)),
          remainingQuantity(line),
        );
        return [{
          lineId: String(line.lineId ?? ""),
          name: String(line.nameSnapshot ?? ""),
          quantity,
          availableQuantity,
          paidQuantity: Math.min(quantity, Math.max(0, Number(line.quantityPaid ?? 0))),
          unitPriceMinor: Number(line.unitPriceMinor ?? 0),
          extrasMinor: modifiers.reduce((sum, modifier) => sum + Number(modifier.unitPriceMinor ?? 0), 0),
          modifiers: modifiers.map((modifier) => String(modifier.nameSnapshot ?? "")),
        }];
      });
      if (!lines.length) return [];
      return [{
        orderId: order.id,
        status: order.status,
        subtotalMinor: Number(order.subtotalMinor ?? 0),
        lines,
      }];
    }),
  };
}

export async function getGuestTableBill(db, auth, data) {
  assertAnonymous(auth);
  const sessionId = String(data?.sessionId ?? "").trim();
  if (!sessionId) fail("invalid-argument", "sessionId is required.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const [sessionSnap, participantSnap, ordersSnap, tasksSnap, accountsSnap, intentsSnap, paymentsSnap] = await Promise.all([
    sessionRef.get(),
    sessionRef.collection("participants").doc(auth.uid).get(),
    db.collection("orders").where("tableSessionId", "==", sessionId).get(),
    db.collection("preparationTasks").where("tableSessionId", "==", sessionId).get(),
    db.collection("itemPaymentAccounts").where("tableSessionId", "==", sessionId).get(),
    db.collection("paymentIntents").where("tableSessionId", "==", sessionId).get(),
    db.collection("payments").where("tableSessionId", "==", sessionId).get(),
  ]);
  if (!sessionSnap.exists) fail("failed-precondition", "This table session is not open.");
  if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
  const session = sessionSnap.data();
  const restaurantSnap = await db.collection("restaurants").doc(session.restaurantId).get();
  const provider = resolvePaymentProvider(restaurantSnap.exists ? restaurantSnap.data().paymentProviderId : "");
  const sameVisit = (row) => row.restaurantId === session.restaurantId && row.branchId === session.branchId;
  const orders = ordersSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })).filter(sameVisit);
  const bill = publicBill(session, orders);
  const visitTasks = tasksSnap.docs.map((doc) => doc.data()).filter(sameVisit);
  const ordersByIdEarly = new Map(orders.map((order) => [order.id, order]));
  const allocatedToViewer = (order) => {
    if (!order) return false;
    if (order.shared === true) {
      if (order.allocationMode === "SUBSET") return asArray(order.allocationParticipantIds).includes(auth.uid);
      return true;
    }
    return order.participantAuthUid === auth.uid || order.beneficiaryParticipantId === auth.uid;
  };
  const declaringGuest = (order) => order?.participantAuthUid === auth.uid;
  const declarations = visitTasks.filter(task => task.primaryComponent && declaringGuest(ordersByIdEarly.get(task.orderId)));
  bill.visitAllergens = [...new Set(declarations.flatMap(task => asArray(task.guestAllergens)))];
  bill.visitHasUnverifiedAllergy = declarations.some(task => task.hasAllergyDisclosure === true || task.allergyText
    || (task.allergyFlag === true && !asArray(task.guestAllergens).length));
  const menuIdFor = (task, order) => String(task.menuItemId ||
    asArray(order.lines).find(line => line.lineId === task.orderComponentId)?.menuItemId || "");
  const heldStatus = (task) => task.status === "HELD" || task.approvalRejected || task.courseCancelled
    || (task.approvalGranted && task.status === "PENDING");
  bill.heldItems = visitTasks.filter((task) => heldStatus(task) && task.primaryComponent && allocatedToViewer(ordersByIdEarly.get(task.orderId)))
    .map((task) => {
      const order = ordersByIdEarly.get(task.orderId);
      const mine = declaringGuest(order);
      const reminderOrdinal = task.approvalPending === true && task.status === "HELD"
        ? approvalReminderOrdinal(task.createdAt, restaurantSnap.data()?.approvalReminderMinutes) : 0;
      const unverified = task.hasAllergyDisclosure === true || task.allergenReview === true
        || (task.allergyFlag === true && !(Array.isArray(task.guestAllergens) && task.guestAllergens.length));
      return {
        name: task.nameSnapshot,
        menuItemId: menuIdFor(task, order),
        approvalPending: task.approvalPending === true,
        approvalRejected: task.approvalRejected === true,
        approvalReminderDue: reminderOrdinal > 0,
        reminderOrdinal,
        rejectedReason: mine ? (task.rejectedReason ?? null) : null,
        courseCancelled: task.courseCancelled === true,
        approvedAndSent: task.approvalGranted === true && task.status === "PENDING",
        allergyFlag: task.allergyFlag === true,
        guestAllergens: mine && Array.isArray(task.guestAllergens) ? task.guestAllergens : [],
        hasUnverifiedAllergy: unverified,
        alcoholApproval: task.alcoholApproval === true,
        quantityApproval: task.quantityApproval === true,
      };
    });
  bill.rejectedItems = visitTasks.filter((task) => task.approvalRejected === true && task.primaryComponent
    && allocatedToViewer(ordersByIdEarly.get(task.orderId)))
    .map((task) => {
      const order = ordersByIdEarly.get(task.orderId);
      return {
        name: String(task.nameSnapshot ?? ""),
        menuItemId: menuIdFor(task, order),
        notCharged: true,
        rejectedReason: declaringGuest(order) ? (task.rejectedReason ?? null) : null,
      };
    });
  const ownCourses = guestCourseTasks(orders, visitTasks, auth.uid);
  bill.activeFoodCourses = activeFoodCourses(ownCourses);
  bill.canStartMains = false;
  bill.sessionStatus = session.status;
  bill.hasHeldItems = visitTasks.some(isHeld);
  bill.activeCourseTargets = ownCourses.filter((task) => !["CANCELLED", "SERVED"].includes(task.status))
    .map((task) => ({ orderId: task.orderId, course: courseOf(task.course) }));
  const restaurant = restaurantSnap.exists ? restaurantSnap.data() : {};
  bill.voiceEnabled = restaurant.voiceEnabled !== false;
  bill.checkout = restaurantSnap.exists && payplusRestaurantEnabled(session.restaurantId, restaurant)
    ? { providerId: "payplus", mode: "hosted", environment: payplusEnvironment() === "production" ? "production" : "sandbox" }
    : { providerId: provider.id, mode: provider.checkout };
  bill.cashEnabled = restaurantSnap.exists && restaurant.cashPaymentsEnabled !== false;
  bill.sharedDraftsEnabled = true;
  bill.serviceButtons = {
    WATER: restaurant.serviceButtons?.WATER !== false,
    NAPKINS: restaurant.serviceButtons?.NAPKINS !== false,
    CUTLERY: restaurant.serviceButtons?.CUTLERY !== false,
    HIGH_CHAIR: restaurant.serviceButtons?.HIGH_CHAIR !== false,
    TAKEAWAY: restaurant.serviceButtons?.TAKEAWAY !== false,
    STAFF: restaurant.serviceButtons?.STAFF !== false,
  };
  bill.tasks = tasksSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })).filter(sameVisit).map((task) => ({
    taskId: task.id,
    orderId: String(task.orderId ?? ""),
    name: String(task.nameSnapshot ?? ""),
    quantity: Number(task.quantity ?? 0),
    status: String(task.status ?? ""),
    stationName: String(task.preparationStationNameSnapshot ?? ""),
  }));
  const openIntents = intentsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })).filter((intent) => sameVisit(intent) && intent.status === "OPEN");
  const rawAccounts = accountsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })).filter(sameVisit);
  const cashKeys = new Set();
  for (const intent of openIntents) {
    if (!intent.accountId) continue;
    const account = rawAccounts.find((entry) => entry.id === intent.accountId && entry.status === "RESERVED");
    for (const selected of asArray(account?.lines)) cashKeys.add(`${selected.orderId}:${selected.lineId}`);
  }
  const amountHold = openIntents.some((intent) => Number(intent.holdMinor ?? 0) > 0 && !intent.accountId);
  const participantsSnap = await sessionRef.collection("participants").get();
  const guestNames = new Map(participantsSnap.docs.map((doc) => [doc.id, String(doc.data().displayName ?? "").trim()]));
  const ordersById = new Map(orders.map((order) => [order.id, order]));
  bill.payments = paymentsSnap.docs.filter((doc) => sameVisit(doc.data()) && doc.data().status === "RECORDED").map((doc) => {
    const payment = doc.data();
    const account = rawAccounts.find((row) => row.id === payment.itemPaymentAccountId);
    return {
      paymentId: doc.id, method: payment.method, amountMinor: payment.billAmountMinor,
      recordingSource: payment.recordingSource ?? null,
      payerId: payment.participantAuthUid ?? null, payerName: guestNames.get(payment.participantAuthUid) ?? null,
      coverage: asArray(account?.lines?.length ? account.lines : payment.coverage).map((row) => {
        const order = ordersById.get(row.orderId);
        const guestId = row.shareParticipantId
          || (order?.shared === true ? null : (order?.beneficiaryParticipantId || order?.participantAuthUid || null));
        return {
          orderId: row.orderId, lineId: row.lineId, quantity: row.quantity, name: row.nameSnapshot,
          guestId, guestName: guestId ? (guestNames.get(guestId) ?? null) : null,
          amountMinor: Number(row.amountMinor ?? (Number(row.unitPriceMinor ?? 0) * Number(row.quantity ?? 0))),
        };
      }),
    };
  });
  bill.participants = participantsSnap.docs.map((doc) => ({
    id: doc.id,
    displayName: String(doc.data().displayName ?? "").trim(),
  }));
  for (const ticket of bill.orders) {
    Object.assign(ticket, guestBillIdentity(ordersById.get(ticket.orderId), guestNames));
  }
  for (const ticket of bill.orders) {
    const sourceOrder = ordersById.get(ticket.orderId);
    for (const line of ticket.lines) {
      const source = asArray(sourceOrder?.lines).find((entry) => String(entry.lineId ?? "") === line.lineId);
      const reserved = Number(source?.quantityReserved ?? 0);
      const paid = Number(source?.quantityPaid ?? 0);
      const open = source ? remainingQuantity(source) : line.availableQuantity;
      const key = `${ticket.orderId}:${line.lineId}`;
      line.drinkTiming = source?.drinkTiming ?? null;
      line.serviceOrderId = source?.serviceOrderId ?? null;
      if (ticket.shared) {
        line.shares = sharesFor(sourceOrder, source, [...guestNames.keys()]);
        if (source?.shares?.length) {
          const due = line.shares.filter((share) => share.status === "OPEN").reduce((sum, share) => sum + share.amountMinor, 0);
          line.remainingShareMinor = due;
        }
      }
      if (lineHeld(visitTasks, ticket.orderId, line.lineId)) {
        line.availableQuantity = 0;
        line.lock = "held";
        continue;
      }
      line.lock = open === 0 && cashKeys.has(key) && reserved > 0 ? "waiting_for_runner"
        : open === 0 && reserved > 0 ? "reserved"
          : open === 0 && paid > 0 ? "paid"
            : amountHold && open > 0 ? "waiting_for_runner"
              : "open";
    }
  }
  bill.cashRequests = openIntents.map((intent) => ({
    intentId: intent.id,
    billAmountMinor: Number(intent.billAmountMinor ?? 0),
    accountId: intent.accountId ? String(intent.accountId) : null,
    participantAuthUid: intent.participantAuthUid ?? null,
  }));
  bill.accounts = accountsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })).filter(sameVisit).map((account) => ({
    accountId: account.id,
    ...(account.providerId === "payplus" ? { hosted: true, cancelPending: account.payplusCancelRequested === true } : {}),
    status: String(account.status ?? ""),
    participantAuthUid: String(account.participantAuthUid ?? ""),
    billAmountMinor: Number(account.billAmountMinor ?? 0),
    fullSelectionPriceMinor: Number(account.fullSelectionPriceMinor ?? 0),
    lines: asArray(account.lines).map((line) => ({
      name: String(line.nameSnapshot ?? ""),
      quantity: Number(line.quantity ?? 0),
      orderId: String(line.orderId ?? ""),
      lineId: String(line.lineId ?? ""),
      ...(line.shareParticipantId ? { shareParticipantId: String(line.shareParticipantId) } : {}),
      ...(Number.isSafeInteger(Number(line.amountMinor)) ? { amountMinor: Number(line.amountMinor) } : {}),
    })),
  }));
  return bill;
}

function selectedModifiers(groups, selectedIds, itemName) {
  const remaining = new Set(selectedIds);
  const chosen = [];
  for (const group of groups) {
    const options = asArray(group.options);
    const selected = options.filter((option) => remaining.has(String(option.id)));
    const minimum = Math.max(group.required === true ? 1 : 0, Number(group.minSelections ?? 0));
    const maximum = Math.max(minimum, Number(group.maxSelections ?? options.length));
    if (selected.length < minimum || selected.length > maximum) {
      fail("failed-precondition", `Invalid modifier selection for ${itemName}.`);
    }
    for (const option of selected) {
      if (option.available === false) fail("failed-precondition", `Unavailable or invalid modifier for ${itemName}.`);
      remaining.delete(String(option.id));
      chosen.push({ group, option });
    }
  }
  if (remaining.size) fail("failed-precondition", "A selected modifier does not belong to the menu item.");
  return chosen;
}

export async function submitGuestOrder(db, auth, data) {
  assertAnonymous(auth);
  return submitOrder(db, auth.uid, data);
}

export function assertStaffOrderRole(account, session) {
  const profile = staffProfileFor(account, session.restaurantId);
  if (!["RESTAURANT_OWNER", "SHIFT_MANAGER"].includes(profile?.role)
    || !callerCanOperate(profile, session.restaurantId, session.branchId)) {
    fail("permission-denied", "Caller cannot enter orders for this branch.");
  }
}

export async function submitStaffOrder(db, auth, data) {
  if (!auth?.uid || auth.uid.includes("/")) fail("unauthenticated", "Staff authentication is required.");
  if (auth.token?.firebase?.sign_in_provider === "anonymous") fail("permission-denied", "Staff authentication is required.");
  const participantId = String(data?.participantId ?? "").trim();
  const displayName = String(data?.displayName ?? "").trim();
  if (participantId && !/^staff-[a-z0-9_-]{8,100}$/i.test(participantId)) fail("invalid-argument", "Select a staff-entered diner.");
  if (!participantId && (!displayName || displayName.length > 60)) fail("invalid-argument", "Enter a diner name of up to 60 characters.");
  const idempotencyKey = String(data?.idempotencyKey ?? "").trim();
  const dinerId = participantId || `staff-${idempotencyKey}`;
  const submitted = await submitOrder(db, dinerId, data, { uid: auth.uid, createParticipant: !participantId, displayName });
  return { ...submitted, participantId: dinerId };
}

async function submitOrder(db, participantId, data, staff = null) {
  const drinkTiming = data?.drinkTiming;
  if (drinkTiming != null && !DRINK_TIMINGS.includes(drinkTiming)) fail("invalid-argument", "Drink timing is invalid.");
  const sessionId = String(data?.sessionId ?? "").trim();
  const idempotencyKey = String(data?.idempotencyKey ?? "").trim();
  if (!sessionId || sessionId.includes("/")) fail("invalid-argument", "sessionId is required.");
  if (!IDEMPOTENCY_KEY.test(idempotencyKey)) fail("invalid-argument", "idempotencyKey is required.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const cartRef = db.collection("draftCarts").doc(`${sessionId}_${participantId}`);
  const idemRef = sessionRef.collection("idempotency").doc(idempotencyKey);

  const submitted = await db.runTransaction(async (tx) => {
    const [sessionSnap, participantSnap, cartSnap, idemSnap] = await Promise.all([
      tx.get(sessionRef),
      tx.get(sessionRef.collection("participants").doc(participantId)),
      tx.get(cartRef),
      tx.get(idemRef),
    ]);
    if (!sessionSnap.exists) fail("failed-precondition", "This table session is not open.");
    const session = sessionSnap.data();
    let staffProfile;
    if (staff) {
      const [profile, table] = await Promise.all([
        tx.get(db.collection("users").doc(staff.uid)),
        tx.get(db.collection("tables").doc(session.tableId)),
      ]);
      staffProfile = staffProfileFor(profile.data(), session.restaurantId);
      assertStaffOrderRole(staffProfile, session);
      if (!table.exists || (!idemSnap.exists && table.data().activeTableSessionId !== sessionId)
        || table.data().restaurantId !== session.restaurantId || table.data().branchId !== session.branchId) {
        fail("failed-precondition", "This table session is no longer active.");
      }
      if (!idemSnap.exists && table.data().active === false) fail("failed-precondition", "This table is inactive.");
    }
    const participant = participantSnap.data();
    if (staff ? (participant ? participant.source !== "STAFF_ENTRY" : !staff.createParticipant)
      : (!participant || participant.source === "STAFF_ENTRY")) {
      fail("permission-denied", "This diner is not available for this order.");
    }
    if (idemSnap.exists) {
      const prior = idemSnap.data();
      if (prior.authUid !== participantId || (staff ? prior.staffUid !== staff.uid : prior.staffUid)) fail("permission-denied", "This order update does not belong to this guest.");
      if (!prior.orderId) fail("failed-precondition", "This request key has already been used for a different action.");
      const existing = await tx.get(db.collection("orders").doc(String(prior.orderId)));
      if (!existing.exists) fail("failed-precondition", "The submitted order could not be reloaded.");
      return { orderId: existing.id, alreadySubmitted: true, grossTotalMinor: Number(session.grossTotalMinor ?? 0) };
    }
    if (session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (participant?.unpaidClosed === true) fail("failed-precondition", "This seat was closed. Ask a manager for help.");
    const fromCart = !staff && data?.shared !== true;
    if (fromCart && data?.cartVersion && !cartSnap.updateTime?.isEqual(data.cartVersion)) {
      fail("failed-precondition", "The draft changed. Review it before sending.");
    }
    const membersSnap = await tx.get(sessionRef.collection("participants"));
    const memberIds = new Set(membersSnap.docs.map((doc) => doc.id));
    const parsedLines = cartLines(staff || data?.shared === true ? data?.lines : (cartSnap.exists ? cartSnap.data().lines : []));
    const lines = applySubmitAllocations(parsedLines, data, memberIds);
    const closedIds = membersSnap.docs.filter((doc) => doc.data().unpaidClosed === true).map((doc) => doc.id).sort();
    if (lines.some((line) => line.shared === true && line.allocationMode === "SUBSET"
      && asArray(line.allocationParticipantIds).some((id) => closedIds.includes(id)))) {
      fail("failed-precondition", "A shared dish cannot include a closed seat.");
    }
    const submitGroups = groupSubmitLines(lines);
    if (staff?.createParticipant && participant) fail("already-exists", "This diner already exists.");
    if (staff?.createParticipant && Number.isInteger(session.guestLimit) && session.guestLimit > 0) {
      if (membersSnap.size >= session.guestLimit) fail("resource-exhausted", "This table has reached its guest limit.");
    }
    if (!lines.length) fail("failed-precondition", data?.shared === true || lines.some((line) => line.shared === true) ? "The shared dish is missing." : "The cart is empty.");
    if (fromCart && cartSnap.exists && cartSnap.data().authUid !== participantId) fail("permission-denied", "This cart belongs to another guest.");

    const branchSnap = await tx.get(db.collection("branches").doc(session.branchId));
    if (!branchSnap.exists || branchSnap.data().restaurantId !== session.restaurantId) {
      fail("failed-precondition", "The table hierarchy is inconsistent.");
    }
    const branch = branchSnap.data();
    const restaurant = await tx.get(db.collection("restaurants").doc(session.restaurantId));
    if (!restaurant.exists || !operatingAvailable(restaurant.data(), branch)) {
      const error = new TableSessionError("failed-precondition", "Ordering is not currently available.");
      error.orderFailure = { reason: "ORDERING_UNAVAILABLE" };
      throw error;
    }

    const itemIds = [...new Set(lines.map((line) => line.menuItemId))];
    const [itemSnaps, groupQueries, branchSettingSnaps] = await Promise.all([
      Promise.all(itemIds.map((id) => tx.get(db.collection("menuItems").doc(id)))),
      Promise.all(itemIds.map((id) => tx.get(db.collection("modifierGroups").where("menuItemId", "==", id)))),
      Promise.all(itemIds.map((id) => tx.get(db.collection("menuItemBranchSettings").doc(`${session.branchId}_${id}`)))),
    ]);
    const branchSettings = new Map(itemIds.map((id, index) => [id, branchSettingSnaps[index].exists ? branchSettingSnaps[index].data() : null]));
    const items = new Map();
    const menuIds = new Set();
    for (const snap of itemSnaps) {
      if (!snap.exists || snap.data().restaurantId !== session.restaurantId) {
        fail("failed-precondition", "Menu item is missing or belongs to another restaurant.");
      }
      const item = { id: snap.id, ...snap.data() };
      assertBranchStock(item, branchSettings.get(snap.id));
      if (item.branchId && item.branchId !== session.branchId) {
        fail("failed-precondition", `${item.name || "Menu item"} is unavailable.`);
      }
      items.set(snap.id, item);
      if (item.menuId) menuIds.add(String(item.menuId));
    }
    const menuSnaps = await Promise.all([...menuIds].map((id) => tx.get(db.collection("menus").doc(id))));
    const menus = new Map(menuSnaps.filter((snap) => snap.exists).map((snap) => [snap.id, snap.data()]));
    for (const item of items.values()) {
      const menu = menus.get(String(item.menuId));
      if (item.menuId && (!menu || menu.active === false || menu.restaurantId !== session.restaurantId)) {
        fail("failed-precondition", "This menu is unavailable.");
      }
      const branches = asArray(menu?.branchIds).map(String);
      if (!item.branchId && branches.length && !branches.includes(session.branchId)) {
        fail("failed-precondition", `${item.name || "Menu item"} is unavailable.`);
      }
    }
    const groupsByItem = new Map();
    groupQueries.forEach((snap, index) => {
      groupsByItem.set(itemIds[index], snap.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }))
        .filter((group) => group.restaurantId === session.restaurantId && group.active !== false));
    });

    const categories = await loadMenuCategories(
      (id) => tx.get(db.collection("menuCategories").doc(id)),
      [...items.values()],
    );
    const stationIds = new Set();
    const built = [];
    const staffQuotes = staff ? new Map(asArray(data?.lines).map(line => [String(line?.lineId ?? "").trim().slice(0, 80), line?.expectedUnitPriceMinor])) : null;
    for (const line of lines) {
      const item = items.get(line.menuItemId);
      const chosen = selectedModifiers(groupsByItem.get(line.menuItemId) ?? [], line.modifierOptionIds, item.name || "Menu item");
      const itemStationId = String(item.preparationStationId ?? "").trim();
      if (!itemStationId) fail("failed-precondition", `${item.name || "Menu item"} has no preparation station.`);
      stationIds.add(itemStationId);
      const modifiers = chosen.map(({ group, option }) => {
        const stationId = String(option.preparationStationId ?? itemStationId).trim();
        if (!stationId) fail("failed-precondition", `${option.name || "Modifier"} has no preparation station.`);
        stationIds.add(stationId);
        return {
          optionId: String(option.id),
          groupId: String(group.id),
          nameSnapshot: String(option.name ?? ""),
          unitPriceMinor: minorUnits(option.priceDelta ?? 0),
          quantity: line.quantity,
          quantityCancelled: 0,
          quantityReserved: 0,
          quantityPaid: 0,
          preparationStationId: stationId,
        };
      });
      const quoted = staffQuotes?.get(line.lineId);
      if (quoted !== undefined && (!Number.isSafeInteger(quoted)
        || quoted !== minorUnits(item.price) + modifiers.reduce((sum, modifier) => sum + modifier.unitPriceMinor, 0))) {
        fail("failed-precondition", "The menu price changed. Review the updated order and confirm again.");
      }
      built.push({
        lineId: line.lineId,
        menuItemId: item.id,
        nameSnapshot: String(item.name ?? ""),
        unitPriceMinor: minorUnits(item.price),
        quantity: line.quantity,
        quantityCancelled: 0,
        quantityReserved: 0,
        quantityPaid: 0,
        notes: line.notes,
        course: courseOf(item.courseType),
        ...(line.shared === true && /^https:\/\//i.test(String(item.imageUrl ?? "")) ? { imageUrl: String(item.imageUrl) } : {}),
        alcohol: menuItemIsAlcohol(item, categories),
        allergyFlag: line.allergyFlag === true,
        guestAllergens: line.guestAllergens ?? [],
        ...(line.allergyText ? { allergyText: line.allergyText } : {}),
        preparationStationId: itemStationId,
        modifiers,
      });
    }

    const stationSnaps = await Promise.all([...stationIds].map((id) => tx.get(db.collection("preparationStations").doc(id))));
    const stations = new Map();
    for (const snap of stationSnaps) {
      if (!snap.exists) fail("failed-precondition", "A preparation station is missing.");
      const station = snap.data();
      if (station.restaurantId !== session.restaurantId || station.branchId !== session.branchId) {
        fail("failed-precondition", "A preparation station belongs to another branch.");
      }
      if (station.status !== "ACTIVE") {
        const error = new TableSessionError("failed-precondition", `${station.name || "A station"} is not accepting new orders.`);
        error.orderFailure = { reason: "STATION_PAUSED" };
        throw error;
      }
      stations.set(snap.id, station);
    }
    for (const line of built) {
      line.preparationStationNameSnapshot = String(stations.get(line.preparationStationId).name ?? "");
      for (const modifier of line.modifiers) {
        modifier.preparationStationNameSnapshot = String(stations.get(modifier.preparationStationId).name ?? "");
      }
    }

    const [ordersSnap, tasksSnap] = await Promise.all([
      tx.get(db.collection("orders").where("tableSessionId", "==", sessionId)),
      tx.get(db.collection("preparationTasks").where("tableSessionId", "==", sessionId)),
    ]);
    const priorOrders = ordersSnap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }))
      .filter((order) => order.restaurantId === session.restaurantId && order.branchId === session.branchId && order.status !== "CANCELLED");
    const priorTasks = tasksSnap.docs.map((doc) => doc.data())
      .filter((task) => task.restaurantId === session.restaurantId && task.branchId === session.branchId);
    const ownCourses = guestCourseTasks(priorOrders, priorTasks, participantId);
    const activeCourses = activeFoodCourses(ownCourses);
    const builtById = new Map(built.map((line) => [line.lineId, line]));
    const sourceById = new Map(lines.map((line) => [line.lineId, line]));
    const timingOptions = drinkTimingOptions(lines.map((line) => ({ ...line, ...builtById.get(line.lineId) })), activeCourses);
    const quantityByItem = new Map();
    for (const line of built) quantityByItem.set(line.menuItemId, (quantityByItem.get(line.menuItemId) ?? 0) + line.quantity);
    if ([...quantityByItem.values()].some((count) => count > 3) && data?.quantityConfirmed !== true) {
      fail("failed-precondition", "Confirm quantities above three with the diner before sending.");
    }
    const stockWrites = planLimitedStock(built, items, branchSettings);
    const needsApproval = (line) => (line.alcohol && session.alcoholApproved !== true)
      || line.allergyFlag === true || quantityByItem.get(line.menuItemId) > 3;
    const guestDisplayName = String((participant?.displayName ?? staff?.displayName) ?? "").trim() || null;
    const createdOrders = [];
    const pendingWrites = [];
    const round = submitGroups.map(group => ({
      group,
      groupBuilt: group.lines.map(line => builtById.get(line.lineId)),
      orderRef: db.collection("orders").doc(),
    }));
    for (const { group, groupBuilt, orderRef } of round) {
      const links = new Map();
      for (const line of groupBuilt) {
        if (!isDrink(line)) continue;
        const source = sourceById.get(line.lineId);
        const timing = source.drinkTiming ?? drinkTiming ?? (timingOptions.length === 1 ? "NOW" : null);
        if (timing && !timingOptions.includes(timing)) fail("failed-precondition", DRINK_COURSE_UNAVAILABLE);
        if (!timingOptions.includes(timing)) fail("failed-precondition", "Choose an available drink timing before sending.");
        const course = timing === "WITH_MAINS" ? "main" : "starter";
        const foodOrder = round.find(entry => entry.groupBuilt.some(item => !isDrink(item) && courseOf(item.course) === course));
        const link = linkDrink(timing, participantId, orderRef.id, groupBuilt, priorOrders, priorTasks,
          source.serviceOrderId ?? data?.serviceOrderId, { lines: built, foodOrderId: foodOrder?.orderRef.id });
        links.set(line.lineId, link);
        line.drinkTiming = timing;
        if (link.serviceOrderId) {
          line.serviceOrderId = link.serviceOrderId;
          line.serviceCourse = link.serviceCourse;
        }
      }
      const timings = new Set([...links.values()].map((link) => link.serviceTiming));
      const order = {
        restaurantId: session.restaurantId,
        branchId: session.branchId,
        tableSessionId: sessionId,
        tableId: session.tableId,
        tableLabel: session.tableLabel ?? "",
        participantAuthUid: participantId,
        participantDisplayName: (participant?.displayName ?? staff?.displayName) ?? null,
        status: "SUBMITTED",
        idempotencyKey,
        submittedAt: FieldValue.serverTimestamp(),
        currency: /^[A-Z]{3}$/.test(String(session.currency ?? "")) ? session.currency : "ILS",
        subtotalMinor: orderGrossMinor({ lines: groupBuilt }),
        lines: groupBuilt.map(({ allergyText, ...line }) => line),
        ...(timings.size === 1 ? { drinkTiming: [...timings][0] } : {}),
        ...(group.shared ? {
          shared: true,
          allocationMode: group.allocation.allocationMode,
          allocationParticipantIds: group.allocation.allocationParticipantIds,
          ...(group.allocation.allocationMode === "ALL" && closedIds.length ? { excludedParticipantIds: closedIds } : {}),
        } : {}),
      };
      const taskWrites = [];
      for (const line of groupBuilt) {
        const alcoholApproval = line.alcohol && session.alcoholApproved !== true;
        const approvalPending = needsApproval(line);
        const release = {
          course: line.course,
          isDrink: isDrink(line),
          ...(links.get(line.lineId) ?? { releaseAt: "NOW", serviceTiming: "NOW" }),
          menuItemId: line.menuItemId,
          alcoholApproval,
          approvalPending,
          allergyFlag: line.allergyFlag === true,
          guestAllergens: line.guestAllergens ?? [],
          ...(line.allergyText ? { allergyText: line.allergyText } : {}),
          quantityApproval: quantityByItem.get(line.menuItemId) > 3,
          guestDisplayName,
        };
        taskWrites.push({
          ...release,
          primaryComponent: true,
          preparationStationId: line.preparationStationId,
          preparationStationNameSnapshot: line.preparationStationNameSnapshot,
          orderComponentId: line.lineId,
          nameSnapshot: line.nameSnapshot,
          quantity: line.quantity,
          notes: line.notes,
        });
        for (const modifier of line.modifiers) {
          taskWrites.push({
            ...release,
            preparationStationId: modifier.preparationStationId,
            preparationStationNameSnapshot: modifier.preparationStationNameSnapshot,
            orderComponentId: `${line.lineId}:${modifier.optionId}`,
            parentNameSnapshot: line.nameSnapshot,
            nameSnapshot: modifier.nameSnapshot,
            quantity: modifier.quantity,
            notes: line.notes,
          });
        }
      }
      createdOrders.push({ id: orderRef.id, ref: orderRef, order, taskWrites });
      pendingWrites.push(...taskWrites);
    }
    const projection = projectSession(
      [...priorOrders, ...createdOrders.map((entry) => entry.order)],
      branch.serviceCharge,
      Number(session.paidMinor ?? 0),
      Number(session.reservedMinor ?? 0),
      Number(session.tipTotalMinor ?? 0),
      Number(session.paymentsWithTipsCount ?? 0),
      Number(session.activeTaskCount ?? 0),
    );
    projection.activeTaskCount = Number(session.activeTaskCount ?? 0) + pendingWrites.length;

    const fireStarters = session.startersFired !== true
      && pendingWrites.some((task) => task.primaryComponent && task.course === "starter" && !task.approvalPending);

    if (staff) {
      if (staff.createParticipant) {
        tx.create(participantSnap.ref, {
          restaurantId: session.restaurantId,
          branchId: session.branchId,
          tableSessionId: sessionId,
          tableId: session.tableId,
          authUid: participantId,
          displayName: staff.displayName,
          source: "STAFF_ENTRY",
          joinedAfterStarters: session.startersFired === true,
          joinedAt: FieldValue.serverTimestamp(),
        });
      }
      audit(tx, db, { restaurantId: session.restaurantId, branchId: session.branchId, actorId: staff.uid,
        actorName: staffProfile.displayName ?? null, role: staffProfile.role, action: "STAFF_ORDER_SUBMITTED", detail: { sessionId, orderId: createdOrders[0].id, participantId } });
    }
    for (const created of createdOrders) {
      tx.set(created.ref, created.order);
      for (const { allergyText, ...task } of created.taskWrites) {
        const taskRef = db.collection("preparationTasks").doc();
        if (task.primaryComponent && allergyText) {
          tx.set(db.collection("allergyDisclosures").doc(taskRef.id), {
            restaurantId: session.restaurantId, branchId: session.branchId, tableSessionId: sessionId, allergyText,
          });
        }
        tx.set(taskRef, {
          ...(task.primaryComponent && allergyText ? { hasAllergyDisclosure: true } : {}),
          restaurantId: session.restaurantId,
          branchId: session.branchId,
          tableSessionId: sessionId,
          tableId: session.tableId,
          tableLabel: session.tableLabel ?? "",
          orderId: created.id,
          preparationVersion: 0,
          ...task,
          status: task.approvalPending || task.releaseAt !== "NOW" ? "HELD" : "PENDING",
          ...(!task.approvalPending && task.releaseAt === "NOW" ? { eligibleAt: FieldValue.serverTimestamp() } : {}),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
    applyLimitedStock(tx, db, session.branchId, stockWrites);
    for (const { menuItemId, itemLeft, branchLeft } of stockWrites) {
      if (itemLeft !== 0 && branchLeft !== 0) continue;
      audit(tx, db, {
        restaurantId: session.restaurantId, branchId: session.branchId,
        actorId: staff?.uid ?? participantId, actorName: staffProfile?.displayName ?? null, role: staffProfile?.role ?? "GUEST", action: "STOCK_CHANGED",
        detail: { menuItemId, nameSnapshot: items.get(menuItemId)?.name ?? null, status: "OUT_OF_STOCK" },
      });
    }
    tx.set(sessionRef, {
      ...projection,
      ...(fireStarters ? { startersFired: true } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    if (fromCart) {
      tx.set(cartRef, { lines: [], pendingConfirmation: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    tx.set(idemRef, {
      authUid: participantId,
      ...(staff ? { staffUid: staff.uid } : {}),
      orderId: createdOrders[0].id,
      orderIds: createdOrders.map((entry) => entry.id),
      tableSessionId: sessionId,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { orderId: createdOrders[0].id, alreadySubmitted: false, grossTotalMinor: projection.grossTotalMinor };
  });
  const { publishGuestTableView } = await import("./guestTableView.js");
  await publishGuestTableView(db, sessionId).catch(() => undefined);
  return submitted;
}

export async function upsertPreparationStation(db, uid, data) {
  const restaurantId = String(data?.restaurantId ?? "").trim();
  const branchId = String(data?.branchId ?? "").trim();
  const name = String(data?.name ?? "").trim();
  const stationId = String(data?.stationId ?? "").trim();
  if (!restaurantId || !branchId) fail("invalid-argument", "restaurantId and branchId are required.");
  if (!STATION_NAME.test(name)) fail("invalid-argument", "Station name is required.");
  const requestedType = storedStationType(data?.stationType);
  if (data?.stationType != null && !requestedType) fail("invalid-argument", "Station type must be KITCHEN or BAR.");
  const profile = await requireStaff(db, uid, restaurantId, branchId);
  if (!["RESTAURANT_OWNER", "PLATFORM_ADMIN"].includes(profile.role))
    fail("permission-denied", "Only a restaurant owner can manage preparation stations.");
  const branchSnap = await db.collection("branches").doc(branchId).get();
  if (!branchSnap.exists || branchSnap.data().restaurantId !== restaurantId) {
    fail("failed-precondition", "The branch does not belong to this restaurant.");
  }
  const ref = stationId ? db.collection("preparationStations").doc(stationId) : db.collection("preparationStations").doc();
  return db.runTransaction(async (tx) => {
    const existing = stationId ? await tx.get(ref) : null;
    const stations = await tx.get(db.collection("preparationStations")
      .where("restaurantId", "==", restaurantId).where("branchId", "==", branchId));
    const duplicate = stations.docs.find(doc => doc.id !== stationId &&
      String(doc.data().name ?? "").trim().toLowerCase() === name.toLowerCase());
    if (duplicate) {
      const current = effectiveStationType(duplicate.data());
      if (!stationId && duplicate.data().status === "ACTIVE" && (!requestedType || requestedType === current)) {
        if (!storedStationType(duplicate.data().stationType)) {
          tx.update(duplicate.ref, { stationType: current, updatedAt: FieldValue.serverTimestamp() });
          audit(tx, db, {
            restaurantId, branchId, actorId: uid, actorName: profile.displayName ?? null, role: profile.role, action: "STATION_UPDATED",
            detail: { stationId: duplicate.id, name: duplicate.data().name, stationType: current },
          });
        }
        return { stationId: duplicate.id, name: duplicate.data().name, status: "ACTIVE", stationType: current };
      }
      fail("already-exists", "A station with this name already exists.");
    }
    if (stationId && (!existing?.exists || existing.data().restaurantId !== restaurantId || existing.data().branchId !== branchId)) {
      fail("not-found", "Preparation station was not found in this branch.");
    }
    const now = FieldValue.serverTimestamp();
    // Callers that predate station types get Kitchen on create and keep the current board on edit.
    const stationType = requestedType ?? (existing?.exists ? effectiveStationType(existing.data()) : "KITCHEN");
    if (!existing?.exists) {
      tx.set(ref, {
        restaurantId,
        branchId,
        name,
        stationType,
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now,
      });
      audit(tx, db, {
        restaurantId, branchId, actorId: uid, actorName: profile.displayName ?? null, role: profile.role, action: "STATION_CREATED", detail: { stationId: ref.id, name, stationType },
      });
    } else {
      tx.update(ref, { name, stationType, updatedAt: now });
      audit(tx, db, {
        restaurantId, branchId, actorId: uid, actorName: profile.displayName ?? null, role: profile.role, action: "STATION_UPDATED", detail: { stationId: ref.id, name, stationType },
      });
    }
    return { stationId: ref.id, name, stationType, status: existing?.exists ? existing.data().status : "ACTIVE" };
  });
}

export async function setPreparationStationStatus(db, uid, data) {
  const stationId = String(data?.stationId ?? "").trim();
  const status = String(data?.status ?? "").trim();
  if (!stationId || !["ACTIVE", "PAUSED"].includes(status)) fail("invalid-argument", "Station status must be ACTIVE or PAUSED.");
  const snap = await db.collection("preparationStations").doc(stationId).get();
  if (!snap.exists) fail("not-found", "Preparation station was not found.");
  const station = snap.data();
  const profile = await requireStaff(db, uid, station.restaurantId, station.branchId);
  if (station.status === status) return { stationId, status };
  await db.runTransaction(async (tx) => {
    const live = await tx.get(snap.ref);
    if (!live.exists) fail("not-found", "Preparation station was not found.");
    tx.update(snap.ref, { status, updatedAt: FieldValue.serverTimestamp() });
    audit(tx, db, {
      restaurantId: station.restaurantId,
      branchId: station.branchId,
      actorId: uid,
      actorName: profile.displayName ?? null,
      role: profile.role,
      action: status === "PAUSED" ? "STATION_PAUSED" : "STATION_RESUMED",
      detail: { stationId },
    });
  });
  return { stationId, status };
}

export async function listPreparationStations(db, uid, data) {
  const restaurantId = String(data?.restaurantId ?? "").trim();
  const branchId = String(data?.branchId ?? "").trim();
  if (!restaurantId || !branchId) fail("invalid-argument", "restaurantId and branchId are required.");
  await requireStaff(db, uid, restaurantId, branchId);
  const snap = await db.collection("preparationStations").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId).get();
  return {
    stations: snap.docs.map((doc) => ({
      id: doc.id,
      name: String(doc.data().name ?? ""),
      stationType: storedStationType(doc.data().stationType),
      status: doc.data().status === "PAUSED" ? "PAUSED" : "ACTIVE",
    })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export async function setMenuItemPreparationStation(db, uid, data) {
  const menuItemId = String(data?.menuItemId ?? "").trim();
  const stationId = String(data?.stationId ?? "").trim();
  if (!menuItemId || !stationId) fail("invalid-argument", "menuItemId and stationId are required.");
  const [itemSnap, stationSnap] = await Promise.all([
    db.collection("menuItems").doc(menuItemId).get(),
    db.collection("preparationStations").doc(stationId).get(),
  ]);
  if (!itemSnap.exists || !stationSnap.exists) fail("not-found", "Menu item or station was not found.");
  const item = itemSnap.data();
  const station = stationSnap.data();
  if (station.status !== "ACTIVE") fail("failed-precondition", "Choose an active station.");
  if (item.restaurantId !== station.restaurantId) fail("failed-precondition", "The station belongs to another restaurant.");
  const profile = await requireStaff(db, uid, station.restaurantId, station.branchId);
  if (profile.role !== "PLATFORM_ADMIN" && profile.role !== "RESTAURANT_OWNER") {
    fail("permission-denied", "Only a restaurant owner can assign a preparation station.");
  }
  if (item.branchId && item.branchId !== station.branchId) {
    fail("failed-precondition", "The menu item belongs to another branch.");
  }
  await db.runTransaction(async (tx) => {
    tx.update(itemSnap.ref, {
      preparationStationId: stationId,
      updatedAt: FieldValue.serverTimestamp(),
    });
    audit(tx, db, {
      restaurantId: station.restaurantId,
      branchId: station.branchId,
      actorId: uid,
      actorName: profile.displayName ?? null,
      role: profile.role,
      action: "STATION_ASSIGNMENT_CHANGED",
      detail: { menuItemId, stationId },
    });
  });
  return { menuItemId, stationId };
}
