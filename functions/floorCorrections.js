import { resolveServiceRoute } from "./serviceRouting.js";
import { reconcileLinkedDrinks } from "./courseLinks.js";
import { FieldValue } from "firebase-admin/firestore";
import { orderGrossMinor, projectSession } from "./phoneOrdering.js";
import { isHeld, lineHeld, sharesFor, syncShareCounters } from "./payments/allocations.js";
import { touchGuestTableView } from "./guestTablePublish.js";
import { TableSessionError } from "./tableSession.js";
import { guestEvent } from "./guestEvent.js";
import { mirrorGuestServiceRequests } from "./guestExperience.js";
import { staffProfileFor } from "./staffMemberships.js";

const REASON_MAX = 200;
const CORRECTION_KEY = /^[A-Za-z0-9_-]{16,80}$/;
const COMPLAINT_KINDS = ["MISSING_ITEM", "RETURN_DISH", "COLD", "WRONG", "OTHER"];
const CHARGE = { ONCE: "ONCE", TWICE: "TWICE", NONE: "NONE" };

function fail(code, message) {
  throw new TableSessionError(code, message);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function sameVisit(row, session) {
  return row.restaurantId === session.restaurantId && row.branchId === session.branchId;
}

function nonCancelled(orders) {
  return orders.filter((order) => order.status !== "CANCELLED");
}

function isOwner(profile, restaurantId) {
  return profile.role === "RESTAURANT_OWNER" && asArray(profile.restaurantIds).includes(restaurantId);
}

function isPlatformAdmin(profile) {
  return profile.role === "PLATFORM_ADMIN";
}

function sameBranch(profile, restaurantId, branchId) {
  return profile.restaurantId === restaurantId && profile.branchId === branchId;
}

function canCorrect(callerProfile, restaurantId, branchId) {
  const profile = staffProfileFor(callerProfile, restaurantId);
  return isPlatformAdmin(profile)
    || isOwner(profile, restaurantId)
    || (profile.role === "SHIFT_MANAGER" && sameBranch(profile, restaurantId, branchId));
}

function canCloseSeat(callerProfile, restaurantId, branchId) {
  const profile = staffProfileFor(callerProfile, restaurantId);
  return isPlatformAdmin(profile)
    || (profile.role === "SHIFT_MANAGER" && sameBranch(profile, restaurantId, branchId));
}

/** Exceptional recovery is reserved for the active shift manager of the owning restaurant and branch. */
export function canRecoverExceptionalClosure(callerProfile, restaurantId, branchId) {
  const profile = staffProfileFor(callerProfile, restaurantId);
  return callerProfile?.active === true && profile?.active === true && profile.role === "SHIFT_MANAGER"
    && Boolean(restaurantId) && Boolean(branchId) && sameBranch(profile, restaurantId, branchId);
}

function requireReason(value) {
  const reason = String(value ?? "").trim();
  if (!reason || reason.length > REASON_MAX) fail("invalid-argument", "A reason is required.");
  return reason;
}

function requireId(value, label) {
  const id = String(value ?? "").trim();
  if (!id || id.includes("/") || id === "." || id === "..") fail("invalid-argument", `${label} is required.`);
  return id;
}

async function staffProfile(db, uid) {
  if (!uid) fail("unauthenticated", "Staff authentication is required.");
  const snap = await db.collection("users").doc(uid).get();
  if (snap.data()?.active === true && ["PLATFORM_ADMIN", "RESTAURANT_OWNER", "SHIFT_MANAGER"].includes(snap.data().role)) {
    return snap.data();
  }
  fail("permission-denied", "Caller cannot operate this branch.");
}

function audit(tx, db, entry) {
  tx.set(db.collection("auditLogs").doc(), { ...entry, createdAt: FieldValue.serverTimestamp() });
}

function remainingUnits(component) {
  return Math.max(0, Number(component.quantity ?? 0) - Number(component.quantityCancelled ?? 0));
}

function unpaidUnits(component) {
  return Math.max(0, remainingUnits(component)
    - Number(component.quantityReserved ?? 0)
    - Number(component.quantityPaid ?? 0));
}

export function auditLineSnapshot(line) {
  return { quantity: remainingUnits(line), notes: String(line.notes ?? ""), amountMinor: lineAmount(line) };
}

function lineAmount(line) {
  return [line, ...asArray(line.modifiers)].reduce((sum, item) =>
    sum + Number(item.unitPriceMinor ?? 0) * remainingUnits(item), 0);
}

export function applyWriteOff(projection) {
  return projection;
}

function activeTaskCount(tasks) {
  return tasks.filter((task) => ["HELD", "PENDING", "IN_PROGRESS", "READY"].includes(task.status)).length;
}

function componentOf(order, lineId) {
  return asArray(order.lines).find((entry) => entry.lineId === lineId) ?? null;
}

function lockedMoney(line) {
  return Boolean(line.shares?.some((share) => share.status !== "OPEN"))
    || [line, ...asArray(line.modifiers)].some((entry) =>
      Number(entry.quantityReserved ?? 0) > 0 || Number(entry.quantityPaid ?? 0) > 0);
}

function refreshOrderStatus(tx, order, tasks) {
  const own = tasks.filter((task) => task.orderId === order.id && !task.remake);
  if (!own.length || own.some((task) => ["HELD", "PENDING", "IN_PROGRESS", "READY"].includes(task.status))) return;
  const status = own.every((task) => task.status === "CANCELLED") ? "CANCELLED" : "SERVED";
  if (order.status !== status) {
    tx.update(order.ref, { status, updatedAt: FieldValue.serverTimestamp() });
    order.status = status;
  }
}

async function loadVisit(tx, db, sessionId) {
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const sessionSnap = await tx.get(sessionRef);
  if (!sessionSnap.exists) fail("failed-precondition", "This table session is not open.");
  const session = sessionSnap.data();
  const [ordersSnap, tasksSnap, accountsSnap, branchSnap, tableSnap, intentsSnap, membersSnap, requestsSnap] = await Promise.all([
    tx.get(db.collection("orders").where("tableSessionId", "==", sessionId)),
    tx.get(db.collection("preparationTasks").where("tableSessionId", "==", sessionId)),
    tx.get(db.collection("itemPaymentAccounts").where("tableSessionId", "==", sessionId)),
    tx.get(db.collection("branches").doc(session.branchId)),
    tx.get(db.collection("tables").doc(session.tableId)),
    tx.get(db.collection("paymentIntents").where("tableSessionId", "==", sessionId)),
    tx.get(sessionRef.collection("participants")),
    tx.get(sessionRef.collection("serviceRequests")),
  ]);
  const scoped = (snap) => snap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() }))
    .filter((row) => sameVisit(row, session));
  if (!branchSnap.exists || branchSnap.data().restaurantId !== session.restaurantId) {
    fail("failed-precondition", "The table hierarchy is inconsistent.");
  }
  return {
    sessionRef, session, orders: scoped(ordersSnap), tasks: scoped(tasksSnap), accounts: scoped(accountsSnap),
    branch: branchSnap.data(), tableSnap, intents: scoped(intentsSnap),
    participants: membersSnap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() })),
    requests: requestsSnap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() })),
    participantIds: membersSnap.docs.map((doc) => doc.id),
  };
}

export function undecidedRemake(task) {
  return task?.remake === true && task.primaryComponent === true && !task.remakeCharge && task.status !== "CANCELLED";
}

// Run on both sides of the race: last payment and last service/adjustment.
// Never close while a preparation still needs the open session for fulfilment.
export function finishSettledVisit(tx, db, visit, projection, actorId, role, settledAccountId = null, actorName = null) {
  if (projection.paidMinor <= 0 || projection.outstandingMinor !== 0 || projection.reservedMinor !== 0
    || projection.activeTaskCount || visit.tasks.some(isHeld) || visit.tasks.some(undecidedRemake)
    || visit.accounts.some((row) => row.status === "RESERVED" && row.id !== settledAccountId)
    || visit.intents.some((row) => row.status === "OPEN" && (!settledAccountId || row.accountId !== settledAccountId))) return;
  const { sessionRef, session, tableSnap } = visit;
  const table = tableSnap.data();
  if (!table || !sameVisit(table, session) || table.activeTableSessionId !== sessionRef.id) {
    fail("failed-precondition", "This visit is no longer active at this table.");
  }
  const now = FieldValue.serverTimestamp();
  tx.update(sessionRef, { status: "CLOSED", closureType: "NORMAL", closedByUid: actorId,
    autoSettled: true, closedAt: now, outstandingAtCloseMinor: 0, updatedAt: now });
  tx.update(tableSnap.ref, { seatingStatus: "NEEDS_CLEARING", clearingSessionId: sessionRef.id,
    clearingOutstandingMinor: 0, activeTableSessionId: null, updatedAt: now });
  audit(tx, db, { restaurantId: session.restaurantId, branchId: session.branchId, actorId, role, actorName,
    action: "TABLE_SESSION_CLOSED_NORMAL", detail: { sessionId: sessionRef.id, automatic: true, outstandingMinor: 0 } });
}

function writeProjection(tx, db, visit, actorId, role, actorName) {
  const paidMinor = Number(visit.session.paidMinor ?? 0);
  const reservedMinor = Number(visit.session.reservedMinor ?? 0);
  const projection = applyWriteOff(
    projectSession(nonCancelled(visit.orders), visit.branch.serviceCharge, paidMinor, reservedMinor,
      Number(visit.session.tipTotalMinor ?? 0), Number(visit.session.paymentsWithTipsCount ?? 0),
      activeTaskCount(visit.tasks)),
  );
  if (paidMinor + reservedMinor > projection.grossTotalMinor) {
    fail("failed-precondition", "This change would drop the bill below money already taken.");
  }
  tx.set(visit.sessionRef, { ...projection, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  finishSettledVisit(tx, db, visit, projection, actorId, role, null, actorName);
  return projection;
}

function cancelUnpaid(line, quantity) {
  const take = Math.min(quantity, unpaidUnits(line));
  if (take <= 0) fail("failed-precondition", "No unpaid quantity remains on this item.");
  line.quantityCancelled = Number(line.quantityCancelled ?? 0) + take;
  for (const modifier of asArray(line.modifiers)) {
    modifier.quantityCancelled = Number(modifier.quantityCancelled ?? 0) + Math.min(take, unpaidUnits(modifier));
  }
  if (line.shares?.length && line.shares.every((share) => share.status === "OPEN")) delete line.shares;
  return take;
}

function cancelOpenTasks(tx, visit, orderId, lineId, { keepServed = false } = {}) {
  for (const task of visit.tasks) {
    if (task.orderId !== orderId) continue;
    const componentId = String(task.orderComponentId ?? "");
    if (componentId !== lineId && !componentId.startsWith(`${lineId}:`)) continue;
    if (task.status === "CANCELLED" || (keepServed && task.status === "SERVED")) continue;
    if (keepServed) continue;
    task.status = "CANCELLED";
    tx.update(task.ref, { status: "CANCELLED", cancelledAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  }
}

function lineTasks(visit, orderId, lineId) {
  return visit.tasks.filter((task) => {
    const componentId = String(task.orderComponentId ?? "");
    return task.orderId === orderId && !task.remake && task.status !== "CANCELLED"
      && (componentId === lineId || componentId.startsWith(`${lineId}:`));
  });
}

/** Keeps the dish task and every option task at the quantity still on the bill. */
function syncLineTasks(tx, visit, orderId, line, { notes = false } = {}) {
  for (const task of lineTasks(visit, orderId, line.lineId)) {
    const componentId = String(task.orderComponentId);
    const option = componentId === line.lineId ? null
      : asArray(line.modifiers).find((item) => `${line.lineId}:${item.optionId}` === componentId);
    const quantity = remainingUnits(option ?? line);
    const patch = {};
    if (quantity > 0 && Number(task.quantity ?? 0) !== quantity) patch.quantity = quantity;
    if (notes && (task.notes ?? "") !== (line.notes ?? "")) patch.notes = line.notes ?? "";
    if (!Object.keys(patch).length) continue;
    Object.assign(task, patch);
    tx.update(task.ref, { ...patch, preparationVersion: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() });
  }
}

function originalTask(visit, orderId, lineId) {
  return visit.tasks.find((task) => task.orderId === orderId && task.primaryComponent && task.orderComponentId === lineId && !task.remake)
    ?? visit.tasks.find((task) => task.orderId === orderId && task.orderComponentId === lineId && !task.remake);
}

function guestIdOf(order) {
  return String(order.beneficiaryParticipantId ?? order.participantAuthUid ?? "").trim();
}

export async function adjustSubmittedOrderLine(db, uid, data) {
  const sessionId = requireId(data?.sessionId, "sessionId");
  const orderId = requireId(data?.orderId, "orderId");
  const lineId = requireId(data?.lineId, "lineId");
  const action = String(data?.action ?? "").trim().toUpperCase();
  if (!["EDIT", "VOID", "COMP"].includes(action)) fail("invalid-argument", "Action must be EDIT, VOID or COMP.");
  const reason = requireReason(data?.reason);
  const key = String(data?.idempotencyKey ?? "").trim();
  const fingerprint = JSON.stringify([orderId, lineId, action, reason,
    data.quantity == null ? null : Number(data.quantity), data.notes == null ? null : String(data.notes).trim().slice(0, 240)]);
  const callerProfile = await staffProfile(db, uid);
  const result = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const { restaurantId, branchId } = visit.session;
    const profile = staffProfileFor(callerProfile, restaurantId);
    if (!canCorrect(profile, restaurantId, branchId)) fail("permission-denied", "Only a shift manager or owner can change a sent item.");
    if (!CORRECTION_KEY.test(key)) fail("invalid-argument", "idempotencyKey is required.");
    const idemRef = visit.sessionRef.collection("idempotency").doc(key);
    const idemSnap = await tx.get(idemRef);
    if (idemSnap.exists) {
      const prior = idemSnap.data();
      if (prior.authUid !== uid) fail("permission-denied", "This request belongs to someone else.");
      if (!prior.correction || prior.fingerprint !== fingerprint) {
        fail("failed-precondition", "This request key has already been used for a different action.");
      }
      return { ...prior.correction, alreadyApplied: true };
    }
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const order = visit.orders.find((entry) => entry.id === orderId);
    const line = order && componentOf(order, lineId);
    if (!order || !line) fail("not-found", "The order item was not found.");
    if (lineHeld(visit.tasks, orderId, lineId)) fail("failed-precondition", "Held items cannot be edited, voided or comped.");
    if (lockedMoney(line)) fail("failed-precondition", "Reserved or paid quantity cannot be changed.");
    const before = lineAmount(line);
    const quantityBefore = remainingUnits(line);
    const notesBefore = String(line.notes ?? "");
    if (action === "EDIT") {
      if (data.notes != null) line.notes = String(data.notes).trim().slice(0, 240);
      if (data.quantity != null) {
        // The edited quantity is the quantity that stays on the bill.
        const next = Number(data.quantity);
        if (!Number.isInteger(next) || next < 1 || next > quantityBefore) {
          fail("invalid-argument", "Edited quantity is not valid.");
        }
        if (next < quantityBefore) cancelUnpaid(line, quantityBefore - next);
      }
      syncLineTasks(tx, visit, orderId, line, { notes: data.notes != null });
    } else if (action === "VOID") {
      const qty = data.quantity == null ? unpaidUnits(line) : Number(data.quantity);
      if (!Number.isInteger(qty) || qty <= 0) fail("invalid-argument", "Void quantity is not valid.");
      if (qty > unpaidUnits(line)) fail("failed-precondition", "That quantity is no longer available to void.");
      cancelUnpaid(line, qty);
      if (remainingUnits(line) === 0) {
        const food = originalTask(visit, orderId, lineId);
        cancelOpenTasks(tx, visit, orderId, lineId);
        if (food) {
          const { changed, affected } = reconcileLinkedDrinks(tx, visit, food, true);
          for (const linked of affected) {
            if (linked === order) continue;
            tx.update(linked.ref, { lines: linked.lines, subtotalMinor: orderGrossMinor(linked), updatedAt: FieldValue.serverTimestamp() });
            refreshOrderStatus(tx, linked, visit.tasks);
          }
          if (changed.length) audit(tx, db, {
            restaurantId, branchId, actorId: uid, actorName: profile.displayName ?? null, role: profile.role, action: "LINKED_COURSE_CANCELLED",
            detail: { sessionId, orderId, course: food.course, cancelledTaskIds: changed },
          });
        }
      } else syncLineTasks(tx, visit, orderId, line);
    } else {
      line.comped = true;
      cancelUnpaid(line, unpaidUnits(line));
    }
    const impactMinor = lineAmount(line) - before;
    tx.update(order.ref, { lines: order.lines, subtotalMinor: orderGrossMinor(order), updatedAt: FieldValue.serverTimestamp() });
    refreshOrderStatus(tx, order, visit.tasks);
    writeProjection(tx, db, visit, uid, profile.role, profile.displayName ?? null);
    const auditAction = action === "COMP" ? "ORDER_LINE_COMPED" : action === "VOID" ? "ORDER_LINE_VOIDED" : "ORDER_ADJUSTED";
    audit(tx, db, {
      restaurantId, branchId, actorId: uid, role: profile.role, actorName: profile.displayName ?? null,
      action: auditAction,
      detail: {
        sessionId, orderId, lineId, reason, nameSnapshot: line.nameSnapshot ?? null,
        cancelledAmountMinor: Math.abs(Math.min(0, impactMinor)), impactMinor, quantity: Number(line.quantity ?? 0),
        quantityBefore, quantityAfter: remainingUnits(line),
        before: { quantity: quantityBefore, notes: notesBefore, amountMinor: before },
        after: auditLineSnapshot(line),
      },
    });
    const correction = { ok: true, action, impactMinor };
    tx.set(idemRef, { authUid: uid, correction, fingerprint, createdAt: FieldValue.serverTimestamp() });
    return correction;
  });
  await touchGuestTableView(db, sessionId);
  return result;
}

function remakeTasks(visit, order, line, remakeId, reason) {
  const source = originalTask(visit, order.id, line.lineId);
  const held = source && (source.status === "HELD" || source.approvalPending);
  const copies = visit.tasks.filter((task) => task.orderId === order.id && !task.remake
    && (task.orderComponentId === line.lineId || String(task.orderComponentId).startsWith(`${line.lineId}:`))
    && (task.orderComponentId === line.lineId || task.status !== "CANCELLED"));
  // Approved safety context travels with every remake task, including options routed to another station.
  const safety = (task) => {
    const pick = (field) => task[field] || source?.[field];
    const allergyText = held ? null : pick("allergyText");
    const approvedByName = held ? null : pick("approvedByName");
    return {
      ...(allergyText ? { allergyText } : {}),
      ...(approvedByName ? { approvedByName } : {}),
      ...(task.hasAllergyDisclosure === true ? { hasAllergyDisclosure: true } : {}),
      ...(task.allergenReview === true || source?.allergenReview === true ? { allergenReview: true } : {}),
    };
  };
  const base = copies.length ? copies : [{
    primaryComponent: true, orderComponentId: line.lineId, nameSnapshot: line.nameSnapshot, quantity: remainingUnits(line) || 1,
    preparationStationId: line.preparationStationId, preparationStationNameSnapshot: "", notes: line.notes ?? "",
    course: line.course, isDrink: false, allergyFlag: line.allergyFlag === true, guestAllergens: line.guestAllergens ?? [],
    guestDisplayName: order.participantDisplayName ?? null, alcoholApproval: false, quantityApproval: false,
  }];
  return base.map((task) => ({
    restaurantId: visit.session.restaurantId,
    branchId: visit.session.branchId,
    tableSessionId: visit.sessionRef.id,
    tableId: visit.session.tableId,
    tableLabel: visit.session.tableLabel ?? "",
    orderId: order.id,
    remake: true,
    pinned: true,
    remakeId,
    remakeReason: reason,
    remakeCharge: null,
    primaryComponent: task.primaryComponent === true || task.orderComponentId === line.lineId,
    orderComponentId: `${task.orderComponentId}:remake:${remakeId}`,
    nameSnapshot: task.nameSnapshot,
    ...(task.parentNameSnapshot ? { parentNameSnapshot: task.parentNameSnapshot } : {}),
    quantity: Number(task.quantity ?? 1),
    notes: [`REMAKE`, reason, task.notes].filter(Boolean).join(" · "),
    course: task.course ?? line.course ?? null,
    isDrink: task.isDrink === true,
    allergyFlag: task.allergyFlag === true || source?.allergyFlag === true,
    guestAllergens: asArray(task.guestAllergens).length ? asArray(task.guestAllergens) : asArray(source?.guestAllergens),
    ...safety(task),
    guestDisplayName: task.guestDisplayName || source?.guestDisplayName || order.participantDisplayName || null,
    preparationStationId: task.preparationStationId ?? line.preparationStationId,
    preparationStationNameSnapshot: task.preparationStationNameSnapshot ?? "",
    approvalPending: held === true,
    alcoholApproval: false,
    quantityApproval: false,
    releaseAt: "NOW",
    serviceTiming: "NOW",
    status: held ? "HELD" : "PENDING",
    preparationVersion: 0,
  }));
}

async function createRemake(tx, db, visit, { order, line, reason, actorId, role, actorName, complaintId }) {
  const existing = visit.tasks.find((task) => task.remake && task.orderId === order.id
    && String(task.orderComponentId).startsWith(`${line.lineId}:remake:`) && task.primaryComponent
    && task.status !== "CANCELLED");
  if (existing) return { remakeId: existing.remakeId, taskId: existing.id, alreadyRequested: true };
  const remakeId = db.collection("preparationTasks").doc().id;
  const writes = remakeTasks(visit, order, line, remakeId, reason);
  let primaryId = remakeId;
  for (const task of writes) {
    const ref = db.collection("preparationTasks").doc();
    if (task.primaryComponent) primaryId = ref.id;
    tx.set(ref, {
      ...task,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      ...(task.status === "PENDING" ? { eligibleAt: FieldValue.serverTimestamp() } : {}),
    });
    visit.tasks.push({ id: ref.id, ref, ...task });
  }
  audit(tx, db, {
    restaurantId: visit.session.restaurantId, branchId: visit.session.branchId, actorId, role, actorName,
    action: "REMAKE_REQUESTED",
    detail: {
      remakeId, sessionId: visit.sessionRef.id, orderId: order.id, lineId: line.lineId, taskId: primaryId,
      reason, nameSnapshot: line.nameSnapshot ?? null, guestName: order.participantDisplayName ?? null,
      complaintId: complaintId ?? null, chargeMinor: null,
    },
  });
  return { remakeId, taskId: primaryId, alreadyRequested: false };
}

export async function requestGuestComplaint(db, auth, data) {
  const sessionId = requireId(data?.sessionId, "sessionId");
  const kind = String(data?.kind ?? "OTHER").trim();
  if (!COMPLAINT_KINDS.includes(kind)) fail("invalid-argument", "Unknown complaint.");
  const note = String(data?.note ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
  if (!note) fail("invalid-argument", "A note is required.");
  const remakeRequested = data?.remakeRequested === true;
  const remakeDeclined = data?.remakeDeclined === true;
  if (remakeDeclined && (remakeRequested || !data.requestId)) fail("invalid-argument", "Declining requires an existing complaint.");
  const guest = auth?.token?.firebase?.sign_in_provider === "anonymous";
  const callerProfile = guest ? null : await staffProfile(db, auth?.uid);
  if (guest && (!auth?.uid || auth.uid.includes("/"))) fail("unauthenticated", "Guest authentication is required.");
  const result = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const { restaurantId, branchId } = visit.session;
    const profile = staffProfileFor(callerProfile, restaurantId);
    let actorId = auth.uid;
    let role = "GUEST";
    let actorName = null;
    let guestId = auth.uid;
    if (guest) {
      if (!visit.participants.some((person) => person.id === auth.uid)) fail("permission-denied", "This guest is not at this table.");
      actorName = visit.participants.find((person) => person.id === auth.uid)?.displayName ?? null;
    } else {
      if (!canCorrect(profile, restaurantId, branchId) && !(profile.role === "SHIFT_MANAGER" && sameBranch(profile, restaurantId, branchId))) {
        fail("permission-denied", "Caller cannot record this complaint.");
      }
      role = profile.role;
      actorName = profile.displayName ?? null;
      guestId = String(data?.participantId ?? "").trim() || visit.participants[0]?.id;
    }
    const orderId = String(data?.orderId ?? "").trim();
    const lineId = String(data?.lineId ?? "").trim();
    const order = orderId ? visit.orders.find((entry) => entry.id === orderId) : null;
    const line = order && lineId ? componentOf(order, lineId) : null;
    if (remakeRequested && (!order || !line)) fail("invalid-argument", "A remake needs the original dish.");
    if (remakeRequested && (order.status === "DRAFT" || order.status === "CANCELLED" || remainingUnits(line) === 0 || lineHeld(visit.tasks, order.id, line.lineId))) {
      fail("failed-precondition", "This dish is not eligible for a remake.");
    }
    if (guest && remakeRequested && !order.shared && (order.beneficiaryParticipantId || order.participantAuthUid) !== guestId) {
      fail("permission-denied", "This dish belongs to another guest.");
    }
    if (order && !sameVisit(order, visit.session)) fail("permission-denied", "That order is not on this table.");
    const event = guestEvent(db, { sessionId, authUid: actorId, restaurant: { id: restaurantId }, branch: { id: branchId } },
      "complaint", data.idempotencyKey, [kind, note, remakeRequested, data.requestId ?? null, orderId, lineId, guestId, ...(remakeDeclined ? ["declined"] : [])]);
    const receipt = await event?.read(tx);
    if (receipt) return { ...receipt.result, guestId };
    let existing = data.requestId ? visit.requests.find((entry) => entry.id === requireId(data.requestId, "requestId")) : null;
    if (data.requestId && (!existing || existing.authUid !== guestId || existing.complaint !== true
      || existing.kind !== kind || existing.note !== note || !["PENDING", "COMPLETED"].includes(existing.status))) {
      fail("failed-precondition", "This complaint is no longer available.");
    }
    if (!data.requestId && !event) {
      // Legacy retry safety: the same pending complaint is not another runner job.
      existing = visit.requests.find((entry) => entry.authUid === guestId && entry.complaint === true
        && entry.status === "PENDING" && entry.kind === kind && entry.note === note);
    }
    if (existing?.remakeRequested && remakeRequested && (existing.orderId !== orderId || existing.lineId !== lineId)) {
      fail("failed-precondition", "This complaint already has a remake.");
    }
    const requestRef = existing?.ref ?? visit.sessionRef.collection("serviceRequests").doc();
    const route = existing ? null : await resolveServiceRoute(tx, db, {
      branch: { id: branchId },
      restaurant: { ...((await tx.get(db.collection("restaurants").doc(restaurantId))).data()), id: restaurantId },
    }, kind);
    if (!existing) tx.set(requestRef, {
      ...route,
      restaurantId, branchId, tableId: visit.session.tableId, tableSessionId: sessionId,
      authUid: guestId, kind, note, status: "PENDING", complaint: true, managerStatus: "PENDING", remakeRequested,
      orderId: order?.id ?? null, lineId: line?.lineId ?? null, requestedAtMs: Date.now(),
      createdAt: FieldValue.serverTimestamp(),
    });
    else if (remakeRequested && !existing.remakeRequested) {
      tx.update(requestRef, { remakeRequested: true, orderId, lineId, remakeDeclined: false });
    } else if (remakeDeclined && !existing.remakeRequested) {
      tx.update(requestRef, { remakeDeclined: true });
    }
    let remake = null;
    if (remakeRequested) {
      remake = await createRemake(tx, db, visit, {
        order, line, reason: note, actorId, role, actorName, complaintId: requestRef.id,
      });
    }
    if (!existing) audit(tx, db, {
      restaurantId, branchId, actorId, role, actorName, action: "GUEST_COMPLAINT_RECORDED",
      detail: { sessionId, requestId: requestRef.id, kind, remakeRequested, orderId: order?.id ?? null, lineId: line?.lineId ?? null },
    });
    writeProjection(tx, db, visit, actorId, role, actorName);
    const result = { ok: true, requestId: requestRef.id, remakeId: remake?.remakeId ?? null, taskId: remake?.taskId ?? null };
    event?.save(tx, { result });
    return { ...result, guestId };
  });
  if (result.guestId) await mirrorGuestServiceRequests(db, sessionId, result.guestId);
  await touchGuestTableView(db, sessionId);
  const { guestId: _guestId, ...publicResult } = result;
  return publicResult;
}

export async function acknowledgeGuestComplaint(db, uid, data) {
  const sessionId = requireId(data?.sessionId, "sessionId");
  const requestId = requireId(data?.requestId, "requestId");
  const profile = await staffProfile(db, uid);
  return db.runTransaction(async tx => {
    const session = db.collection("tableSessions").doc(sessionId);
    const request = session.collection("serviceRequests").doc(requestId);
    const [visit, issue] = await Promise.all([tx.get(session), tx.get(request)]);
    const scope = visit.data(), row = issue.data();
    if (!scope || !canCorrect(profile, scope.restaurantId, scope.branchId)) fail("permission-denied", "Manager access required.");
    if (!row?.complaint || row.restaurantId !== scope.restaurantId || row.branchId !== scope.branchId || row.tableSessionId !== sessionId)
      fail("failed-precondition", "Complaint unavailable.");
    if (row.managerStatus === "ACKNOWLEDGED") return { ok: true };
    tx.update(request, { managerStatus: "ACKNOWLEDGED", managerAcknowledgedAt: FieldValue.serverTimestamp(), managerAcknowledgedBy: uid });
    audit(tx, db, { restaurantId: scope.restaurantId, branchId: scope.branchId, actorId: uid, actorName: profile.displayName ?? null, role: staffProfileFor(profile, scope.restaurantId).role,
      action: "COMPLAINT_ACKNOWLEDGED", detail: { sessionId, requestId } });
    return { ok: true };
  });
}

export async function requestRemake(db, uid, data) {
  return requestGuestComplaint(db, { uid }, { ...data, remakeRequested: true, kind: data?.kind ?? "RETURN_DISH" });
}

/** A fresh payable copy of one dish or option. Identity, price and other metadata are kept. */
function unpaidCopy(component, quantity) {
  const copy = { ...component, quantity, quantityCancelled: 0, quantityReserved: 0, quantityPaid: 0 };
  for (const field of ["comped", "shares", "unpaidSeatMinor", "rejectedReason"]) delete copy[field];
  if ("writeOffMinor" in copy) copy.writeOffMinor = 0;
  return copy;
}

/**
 * Builds the new chargeable line for a twice-charged remake without touching the original.
 * Voided units are not re-billed: the line keeps the units still on the bill, and an option
 * removed on its own is left out. A fully removed or comped dish keeps the existing one-unit fallback.
 */
function remakeLine(visit, order, line, extraId) {
  const remaining = remainingUnits(line);
  const quantity = remaining || 1;
  const dishTask = originalTask(visit, order.id, line.lineId);
  const removed = (modifier) => {
    if (remaining > 0) return Number(modifier.quantityCancelled ?? 0) > 0 && remainingUnits(modifier) === 0;
    const optionTask = visit.tasks.find((task) => task.orderId === order.id && !task.remake
      && task.orderComponentId === `${line.lineId}:${modifier.optionId}`);
    if (optionTask?.status !== "CANCELLED") return false;
    if (dishTask?.status !== "CANCELLED") return true;
    // Removing the whole dish cancels its options in the same write, so an earlier cancellation was the option's own.
    const optionAt = optionTask.cancelledAt;
    const dishAt = dishTask.cancelledAt;
    if (!optionAt || !dishAt) return false;
    return optionAt.seconds < dishAt.seconds || (optionAt.seconds === dishAt.seconds && optionAt.nanoseconds < dishAt.nanoseconds);
  };
  const extra = { ...unpaidCopy(line, quantity), lineId: extraId, remakeOf: line.lineId, writeOffMinor: 0 };
  if (Array.isArray(line.modifiers)) {
    // Payment claims a dish and its options together, so every option carries the dish quantity.
    extra.modifiers = line.modifiers.filter((modifier) => !removed(modifier)).map((modifier) => unpaidCopy(modifier, quantity));
  }
  return extra;
}

export function remakePricing(visit, task) {
  const order = visit.orders.find(entry => entry.id === task.orderId);
  const line = order && componentOf(order, String(task.orderComponentId ?? "").split(":remake:")[0]);
  if (!line) return {};
  const closed = new Set(visit.participants.filter(person => person.unpaidClosed === true).map(person => person.id));
  const payers = order.shared ? sharesFor(order, line, visit.participantIds).map(share => share.participantId) : [guestIdOf(order)];
  return {
    priceMinor: lineAmount(remakeLine(visit, order, line, "preview")),
    currency: order.currency || "ILS",
    canWaive: !lockedMoney(line),
    canChargeTwice: !payers.some(id => closed.has(id)),
  };
}

export async function priceRemake(db, uid, data) {
  const sessionId = requireId(data?.sessionId, "sessionId");
  const remakeId = requireId(data?.remakeId, "remakeId");
  const charge = String(data?.charge ?? "").trim().toUpperCase();
  if (!CHARGE[charge]) fail("invalid-argument", "Charge must be ONCE, TWICE or NONE.");
  const reason = requireReason(data?.reason);
  const callerProfile = await staffProfile(db, uid);
  const result = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const { restaurantId, branchId } = visit.session;
    const profile = staffProfileFor(callerProfile, restaurantId);
    if (!canCorrect(profile, restaurantId, branchId)) fail("permission-denied", "Only a shift manager or owner can price a remake.");
    const tasks = visit.tasks.filter((task) => task.remakeId === remakeId);
    const primary = tasks.find((task) => task.primaryComponent);
    if (!primary) fail("not-found", "The remake was not found.");
    if (primary.remakeCharge) {
      if (primary.remakeCharge === charge) return { ok: true, remakeId, charge, alreadyPriced: true };
      fail("failed-precondition", "This remake was already priced.");
    }
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const order = visit.orders.find((entry) => entry.id === primary.orderId);
    const lineId = String(primary.orderComponentId ?? "").split(":remake:")[0];
    const line = order && componentOf(order, lineId);
    if (!order || !line) fail("failed-precondition", "The original dish is missing.");
    if (lineHeld(visit.tasks, order.id, lineId)) fail("failed-precondition", "Held items cannot be priced.");
    const dishMinor = lineAmount(line);
    let chargeMinor = 0;
    if (charge === "TWICE") {
      if (!remakePricing(visit, primary).canChargeTwice) fail("failed-precondition", "A closed seat cannot be charged again.");
      const extraId = `remake-${remakeId}`.slice(0, 80);
      // Only a new line is initialized. An existing remake line keeps its own payments and reservations.
      const existing = componentOf(order, extraId);
      if (existing) {
        chargeMinor = dishMinor;
      } else {
        const extra = remakeLine(visit, order, line, extraId);
        order.lines.push(extra);
        chargeMinor = lineAmount(extra);
      }
    } else if (charge === "NONE") {
      if (lockedMoney(line)) fail("failed-precondition", "Reserved or paid quantity cannot be written off.");
      const before = lineAmount(line);
      if (unpaidUnits(line) > 0) cancelUnpaid(line, unpaidUnits(line));
      chargeMinor = lineAmount(line) - before;
    }
    for (const task of tasks) {
      task.remakeCharge = charge;
      tx.update(task.ref, { remakeCharge: charge, remakePricedReason: reason, updatedAt: FieldValue.serverTimestamp() });
    }
    tx.update(order.ref, { lines: order.lines, subtotalMinor: orderGrossMinor(order), updatedAt: FieldValue.serverTimestamp() });
    writeProjection(tx, db, visit, uid, profile.role, profile.displayName ?? null);
    audit(tx, db, {
      restaurantId, branchId, actorId: uid, role: profile.role, actorName: profile.displayName ?? null,
      action: "REMAKE_PRICED",
      detail: {
        remakeId, sessionId, orderId: order.id, lineId, reason, charge, chargeMinor,
        nameSnapshot: line.nameSnapshot ?? null, guestName: primary.guestDisplayName ?? order.participantDisplayName ?? null,
        taskId: primary.id,
      },
    });
    return { ok: true, remakeId, charge, chargeMinor, alreadyPriced: false };
  });
  await touchGuestTableView(db, sessionId);
  return result;
}

/** Unpaid units per component. Options without an id are paid through their dish. */
function unpaidComponents(line) {
  const dish = unpaidUnits(line);
  return [
    { item: line, units: dish },
    ...asArray(line.modifiers).map((item) => ({
      item, units: String(item.optionId ?? "") ? unpaidUnits(item) : Math.min(dish, remainingUnits(item)),
    })),
  ].filter((entry) => entry.units > 0);
}

export function unpaidSeatBalances(visit) {
  const balances = new Map();
  function add(id, amount) {
    balances.set(id, (balances.get(id) ?? 0) + amount);
  }
  for (const order of nonCancelled(visit.orders)) {
    for (const line of asArray(order.lines)) {
      if (order.shared) {
        if (remainingUnits(line) === 0 && !line.shares?.length) continue;
        for (const share of sharesFor(order, line, visit.participantIds)) {
          if (share.status === "OPEN") add(share.participantId, Number(share.amountMinor ?? 0));
        }
      } else {
        for (const { item, units } of unpaidComponents(line)) {
          add(guestIdOf(order), Number(item.unitPriceMinor ?? 0) * units);
        }
      }
    }
  }
  return balances;
}

function writeOffPersonalLine(line) {
  let amount = 0;
  for (const { item, units } of unpaidComponents(line)) {
    item.quantityCancelled = Number(item.quantityCancelled ?? 0) + units;
    amount += Number(item.unitPriceMinor ?? 0) * units;
  }
  if (amount > 0) line.unpaidSeatMinor = Number(line.unpaidSeatMinor ?? 0) + amount;
  return amount;
}

function writeOffShare(line, share) {
  const amount = Number(share.amountMinor ?? 0);
  share.status = "WRITTEN_OFF";
  line.writeOffMinor = Number(line.writeOffMinor ?? 0) + amount;
  return amount;
}

function saveOrderLines(tx, order) {
  tx.update(order.ref, { lines: order.lines, subtotalMinor: orderGrossMinor(order), updatedAt: FieldValue.serverTimestamp() });
}

/**
 * Writes off only this guest's unpaid units and shares. Paid and other guests' allocations stay as they are.
 * This is a financial change only: preparation tasks are read for holds and are never written here.
 * Stopping preparation is the separate, explicit VOID or task cancellation workflow.
 */
function writeOffGuest(tx, visit, participantId, { keepOrderStatus = false } = {}) {
  const reserved = () => fail("failed-precondition", "Resolve outstanding holds and reservations before closing.");
  if (visit.accounts.some((account) => account.status === "RESERVED" && account.participantAuthUid === participantId)
    || visit.intents.some((intent) => intent.status === "OPEN" && intent.participantAuthUid === participantId)) reserved();
  const writtenOff = [];
  for (const order of nonCancelled(visit.orders)) {
    if (!order.shared && guestIdOf(order) !== participantId) continue;
    let touched = false;
    for (const line of asArray(order.lines)) {
      let amountMinor = 0;
      if (order.shared) {
        if (remainingUnits(line) === 0 && !line.shares?.length) continue;
        const shares = sharesFor(order, line, visit.participantIds);
        const share = shares.find((row) => row.participantId === participantId);
        if (share?.status === "RESERVED") reserved();
        if (!share || share.status !== "OPEN" || !(Number(share.amountMinor ?? 0) > 0)) continue;
        if (lineHeld(visit.tasks, order.id, line.lineId)) fail("failed-precondition", "Held items cannot be closed with an unpaid seat.");
        line.shares = shares;
        amountMinor = writeOffShare(line, share);
        syncShareCounters(line);
      } else {
        if ([line, ...asArray(line.modifiers)].some((item) => Number(item.quantityReserved ?? 0) > 0)) reserved();
        if (!unpaidComponents(line).length) continue;
        if (lineHeld(visit.tasks, order.id, line.lineId)) fail("failed-precondition", "Held items cannot be closed with an unpaid seat.");
        amountMinor = writeOffPersonalLine(line);
      }
      touched = true;
      if (amountMinor > 0) writtenOff.push({ orderId: order.id, lineId: line.lineId ?? null, nameSnapshot: line.nameSnapshot ?? null, amountMinor });
    }
    if (!touched) continue;
    saveOrderLines(tx, order);
    if (!order.shared && !keepOrderStatus) refreshOrderStatus(tx, order, visit.tasks);
  }
  return { unpaidMinor: writtenOff.reduce((sum, row) => sum + row.amountMinor, 0), writtenOff };
}

function recordSeatClosure(tx, db, visit, person, { uid, profile, reason, unpaidMinor, writtenOff, recovery = false }) {
  tx.update(person.ref, {
    unpaidClosed: true, unpaidMinor, unpaidReason: reason, unpaidClosedBy: uid, unpaidClosedAt: FieldValue.serverTimestamp(),
  });
  person.unpaidClosed = true;
  audit(tx, db, {
    restaurantId: visit.session.restaurantId, branchId: visit.session.branchId, actorId: uid, role: profile.role,
    actorName: profile.displayName ?? null,
    action: "UNPAID_SEAT_CLOSED",
    detail: {
      sessionId: visit.sessionRef.id, participantId: person.id, guestName: person.displayName ?? null, reason, unpaidMinor, writtenOff,
      ...(recovery ? { recovery: true } : {}),
    },
  });
}

/** Financial closure of one guest's unpaid balance. Preparation tasks keep their current state. */
export async function closeUnpaidSeat(db, uid, data) {
  const sessionId = requireId(data?.sessionId, "sessionId");
  const participantId = requireId(data?.participantId, "participantId");
  const reason = requireReason(data?.reason);
  await staffProfile(db, uid);
  const result = await db.runTransaction(async (tx) => {
    const [visit, callerSnap] = await Promise.all([loadVisit(tx, db, sessionId), tx.get(db.collection("users").doc(uid))]);
    const { restaurantId, branchId } = visit.session;
    const caller = callerSnap.data();
    const profile = staffProfileFor(caller, restaurantId);
    if (caller?.active !== true || !profile || !canCloseSeat(profile, restaurantId, branchId)) {
      fail("permission-denied", "Only a shift manager can close an unpaid seat.");
    }
    const person = visit.participants.find((entry) => entry.id === participantId);
    if (person?.unpaidClosed === true) return { ok: true, participantId, unpaidMinor: Number(person.unpaidMinor ?? 0), alreadyClosed: true };
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (!person) fail("not-found", "That guest is not at this table.");
    if (visit.tasks.some((task) => isHeld(task) && visit.orders.some((order) => order.id === task.orderId && guestIdOf(order) === participantId))) {
      fail("failed-precondition", "Held items cannot be closed with an unpaid seat.");
    }
    const { unpaidMinor, writtenOff } = writeOffGuest(tx, visit, participantId);
    if (unpaidMinor <= 0) fail("failed-precondition", "This seat has no unpaid balance.");
    if (data?.expectedUnpaidMinor != null && Number(data.expectedUnpaidMinor) !== unpaidMinor) {
      fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
    }
    recordSeatClosure(tx, db, visit, person, { uid, profile, reason, unpaidMinor, writtenOff });
    writeProjection(tx, db, visit, uid, profile.role, profile.displayName ?? null);
    return { ok: true, participantId, unpaidMinor, alreadyClosed: false };
  });
  await touchGuestTableView(db, sessionId);
  return result;
}

/** Resolves a visit left stuck by an earlier EXCEPTIONAL closure so the table can be cleared. */
export async function recoverExceptionalClosure(db, uid, data) {
  const sessionId = requireId(data?.sessionId, "sessionId");
  const reason = requireReason(data?.reason);
  if (reason.length < 3) fail("invalid-argument", "A reason is required.");
  await staffProfile(db, uid);
  const result = await db.runTransaction(async (tx) => {
    const [visit, callerSnap] = await Promise.all([loadVisit(tx, db, sessionId), tx.get(db.collection("users").doc(uid))]);
    const { session } = visit;
    const { restaurantId, branchId } = session;
    const caller = callerSnap.data();
    const profile = staffProfileFor(caller, restaurantId);
    // Checked before the replay below, so an unauthorized caller never receives a success.
    if (!canRecoverExceptionalClosure(caller, restaurantId, branchId)) {
      fail("permission-denied", "Only a shift manager can resolve this table.");
    }
    if (session.exceptionalRecovery) {
      return { sessionId, status: "CLOSED", outstandingMinor: 0, alreadyRecovered: true };
    }
    const table = visit.tableSnap.data();
    if (session.status !== "CLOSED" || session.closureType !== "EXCEPTIONAL" || !table || !sameVisit(table, session)
      || table.seatingStatus !== "NEEDS_CLEARING" || table.clearingSessionId !== sessionId || table.activeTableSessionId) {
      fail("failed-precondition", "This table has no unresolved exceptional closure.");
    }
    if (Number(session.reservedMinor ?? 0) !== 0 || visit.accounts.some((account) => account.status === "RESERVED")
      || visit.intents.some((intent) => intent.status === "OPEN")) {
      fail("failed-precondition", "Resolve outstanding holds and reservations before closing.");
    }
    const now = FieldValue.serverTimestamp();
    const closedTasks = [];
    for (const task of visit.tasks) {
      if (["SERVED", "CANCELLED"].includes(task.status)) continue;
      closedTasks.push({ taskId: task.id, priorStatus: task.status ?? null });
      tx.update(task.ref, {
        status: "CANCELLED", recoveryPriorStatus: task.status ?? null, approvalPending: false,
        cancelledAt: now, updatedAt: now, preparationVersion: FieldValue.increment(1),
      });
      task.status = "CANCELLED";
      task.approvalPending = false;
    }
    const seats = [];
    for (const person of visit.participants) {
      const { unpaidMinor, writtenOff } = writeOffGuest(tx, visit, person.id, { keepOrderStatus: true });
      if (unpaidMinor <= 0) continue;
      seats.push({ participantId: person.id, unpaidMinor });
      if (person.unpaidClosed === true) {
        tx.update(person.ref, { recoveryUnpaidMinor: unpaidMinor });
        audit(tx, db, {
          restaurantId, branchId, actorId: uid, role: profile.role, actorName: profile.displayName ?? null,
          action: "UNPAID_SEAT_CLOSED",
          detail: { sessionId, participantId: person.id, guestName: person.displayName ?? null, reason, unpaidMinor, writtenOff, recovery: true },
        });
      } else {
        recordSeatClosure(tx, db, visit, person, { uid, profile, reason, unpaidMinor, writtenOff, recovery: true });
      }
    }
    const unassigned = [];
    for (const order of nonCancelled(visit.orders)) {
      let touched = false;
      for (const line of asArray(order.lines)) {
        let amountMinor = 0;
        if (order.shared) {
          if (remainingUnits(line) === 0 && !line.shares?.length) continue;
          const shares = sharesFor(order, line, visit.participantIds);
          const open = shares.filter((share) => share.status === "OPEN" && Number(share.amountMinor ?? 0) > 0);
          if (!open.length) continue;
          line.shares = shares;
          for (const share of open) amountMinor += writeOffShare(line, share);
          syncShareCounters(line);
        } else {
          if (!unpaidComponents(line).length) continue;
          amountMinor = writeOffPersonalLine(line);
        }
        touched = true;
        if (amountMinor > 0) unassigned.push({ orderId: order.id, lineId: line.lineId ?? null, amountMinor });
      }
      if (touched) saveOrderLines(tx, order);
    }
    for (const order of visit.orders) {
      const patch = {};
      if (!["SERVED", "CANCELLED"].includes(order.status)) {
        const billed = asArray(order.lines).length ? orderGrossMinor(order) : Number(order.subtotalMinor ?? 0);
        patch.recoveryPriorStatus = order.status ?? null;
        patch.status = billed > 0 ? "SERVED" : "CANCELLED";
        order.status = patch.status;
      }
      if (Number(order.outstandingMinor ?? 0) !== 0) {
        patch.recoveryOutstandingMinor = Number(order.outstandingMinor);
        patch.outstandingMinor = 0;
      }
      if (Object.keys(patch).length) tx.update(order.ref, { ...patch, updatedAt: now });
    }
    const paidMinor = Number(session.paidMinor ?? 0);
    const itemsMinor = nonCancelled(visit.orders).reduce((sum, order) =>
      sum + (asArray(order.lines).length ? orderGrossMinor(order) : Number(order.subtotalMinor ?? 0)), 0);
    const recovery = {
      reason, actorId: uid, actorName: profile.displayName ?? null, at: now,
      priorGrossTotalMinor: Number(session.grossTotalMinor ?? 0),
      priorServiceChargeMinor: Number(session.serviceChargeMinor ?? 0),
      priorOutstandingMinor: Number(session.outstandingMinor ?? 0),
      seats, unassigned,
      // Difference between money taken and the items still billed, such as a paid service charge.
      adjustmentMinor: paidMinor - itemsMinor,
      closedTasks,
    };
    tx.update(visit.sessionRef, {
      grossItemsMinor: itemsMinor, serviceChargeMinor: 0, grossTotalMinor: paidMinor,
      outstandingMinor: 0, sharedPayableMinor: 0, reservedMinor: 0, activeTaskCount: 0,
      openOrderCount: nonCancelled(visit.orders).length,
      exceptionalRecovery: recovery, updatedAt: now,
    });
    tx.update(visit.tableSnap.ref, { clearingOutstandingMinor: 0, updatedAt: now });
    audit(tx, db, {
      restaurantId, branchId, actorId: uid, role: profile.role, actorName: profile.displayName ?? null,
      action: "EXCEPTIONAL_CLOSURE_RECOVERED",
      detail: {
        sessionId, reason, priorOutstandingMinor: recovery.priorOutstandingMinor, adjustmentMinor: recovery.adjustmentMinor,
        seats, unassigned, closedTaskIds: closedTasks.map((task) => task.taskId),
      },
    });
    return { sessionId, status: "CLOSED", outstandingMinor: 0, alreadyRecovered: false };
  });
  await touchGuestTableView(db, sessionId);
  return result;
}

export function pendingRemakes(tasks) {
  return asArray(tasks).filter((task) => task.remake === true && task.primaryComponent === true
    && !task.remakeCharge && task.status !== "CANCELLED");
}

export function pendingComplaints(requests) {
  return asArray(requests).filter((row) => row.complaint === true && row.status === "PENDING");
}
