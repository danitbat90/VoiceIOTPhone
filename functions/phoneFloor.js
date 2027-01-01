import { payplusEnabled, payplusClient, payplusEnvironment, payplusLinkOrigin, payplusRestaurantEnabled } from "./payments/payplus.js";
import { activeDevice, deviceMatches } from "./stationDevices.js";
import { reconcileLinkedDrinks, releaseReadyDrinks } from "./courseLinks.js";
import { applyCard, parseCard, resolveCard } from "./preparationCard.js";
import { storedStationType } from "./stationType.js";
import { FieldValue } from "firebase-admin/firestore";
import { orderGrossMinor, projectSession } from "./phoneOrdering.js";
import { assertPayable, claimShares, isHeld, lineHeld, moveAllocation, sharesFor } from "./payments/allocations.js";
import { approveDemoCharge, assertNoCardSecrets, resolvePaymentProvider } from "./payments/providers.js";
import { assertDemoCheckoutAllowed, parseDemoAttempt } from "./demoCheckout.js";
import {
  incidentRef,
  loadSessionPaymentFailures,
  paymentFailureView,
  paymentFailureTargets,
  resolvePaymentFailures,
  writeOpenPaymentFailure,
} from "./paymentFailureAlerts.js";
import { touchGuestTableView } from "./guestTablePublish.js";
import { mirrorGuestServiceRequests } from "./guestExperience.js";
import { TableSessionError } from "./tableSession.js";
import { auditLineSnapshot, finishSettledVisit, undecidedRemake, remakePricing, unpaidSeatBalances, applyWriteOff, canRecoverExceptionalClosure, recoverExceptionalClosure } from "./floorCorrections.js";
import { runnerCashIdentity } from "./runnerFloorIdentity.js";
import { staffProfileFor } from "./staffMemberships.js";

export {
  adjustSubmittedOrderLine,
  closeUnpaidSeat,
  priceRemake,
  requestGuestComplaint,
  acknowledgeGuestComplaint,
  requestRemake,
} from "./floorCorrections.js";

const KEY = /^[A-Za-z0-9_-]{16,80}$/;

function fail(code, message) {
  throw new TableSessionError(code, message);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function money(value, label) {
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount < 0) fail("invalid-argument", `${label} must be a non-negative integer.`);
  return amount;
}

async function profileOf(db, uid, deviceModes = []) {
  if (!uid) fail("unauthenticated", "Staff authentication is required.");
  const snap = await db.collection("users").doc(uid).get();
  if (snap.data()?.active === true && ["PLATFORM_ADMIN", "RESTAURANT_OWNER", "SHIFT_MANAGER"].includes(snap.data().role)) return snap.data();
  if (deviceModes.length) {
    const device = activeDevice(await db.collection("stationDevices").doc(uid).get());
    if (deviceModes.includes(device?.mode)) return { ...device, role: "STATION_DEVICE" };
  }
  fail("permission-denied", "Caller cannot operate this branch.");
}

function sameBranch(profile, restaurantId, branchId) {
  return profile.restaurantId === restaurantId && profile.branchId === branchId;
}

function isOwner(profile, restaurantId) {
  return profile.role === "RESTAURANT_OWNER" && asArray(profile.restaurantIds).includes(restaurantId);
}

function isPlatformAdmin(profile) {
  return profile.role === "PLATFORM_ADMIN";
}

function isFloor(callerProfile, restaurantId, branchId) {
  const profile = staffProfileFor(callerProfile, restaurantId);
  return isPlatformAdmin(profile)
    || isOwner(profile, restaurantId)
    || (profile.role === "SHIFT_MANAGER" && sameBranch(profile, restaurantId, branchId));
}

const isSeatingStaff = isFloor;
const isCook = isFloor;

function audit(tx, db, entry) {
  tx.set(db.collection("auditLogs").doc(), {
    ...entry,
    createdAt: FieldValue.serverTimestamp(),
  });
}

function sameVisit(row, session) {
  return row.restaurantId === session.restaurantId && row.branchId === session.branchId;
}

function nonCancelled(orders) {
  return orders.filter((order) => order.status !== "CANCELLED");
}

function availableQuantity(component) {
  return Number(component.quantity ?? 0)
    - Number(component.quantityCancelled ?? 0)
    - Number(component.quantityReserved ?? 0)
    - Number(component.quantityPaid ?? 0);
}

/** Mark every unit that is not cancelled, reserved, or already paid. */
export function settleUnreservedQuantities(orders) {
  const changed = [];
  for (const order of asArray(orders)) {
    if (order.status === "CANCELLED") continue;
    let touched = false;
    for (const line of asArray(order.lines)) {
      for (const component of [line, ...asArray(line.modifiers)]) {
        const open = Math.max(0, availableQuantity(component));
        if (open <= 0) continue;
        component.quantityPaid = Number(component.quantityPaid ?? 0) + open;
        touched = true;
      }
    }
    if (touched) changed.push(order);
  }
  return changed;
}

async function openLinkedIntentRef(tx, db, account) {
  const intentId = String(account?.intentId ?? "").trim();
  if (!intentId) return null;
  const snap = await tx.get(db.collection("paymentIntents").doc(intentId));
  if (!snap.exists) return null;
  const intent = snap.data();
  if (intent.status !== "OPEN" || String(intent.accountId ?? "") !== String(account.id ?? "")) return null;
  return snap.ref;
}

function componentOf(order, lineId, optionId) {
  const line = asArray(order.lines).find((entry) => entry.lineId === lineId);
  if (!line) return null;
  if (!optionId) return line;
  return asArray(line.modifiers).find((modifier) => modifier.optionId === optionId) ?? null;
}

function settleRemainder(tx, visit, amount) {
  assertPayable(visit);
  if (amount !== Number(visit.session.sharedPayableMinor)) {
    fail("failed-precondition", "Select the guests or items this payment covers.");
  }
  const { chosen } = claimSelection(visit, openRemainderSelections(visit), "quantityPaid");
  for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
  return chosen;
}

/** Open, unheld units and shares that a manual payment can settle. */
function payableItems(visit) {
  const items = [];
  for (const order of nonCancelled(visit.orders)) {
    for (const line of asArray(order.lines)) {
      const lineId = String(line.lineId ?? "");
      const open = availableQuantity(line);
      if (!lineId || !Number.isInteger(open) || open < 1 || lineHeld(visit.tasks, order.id, lineId)) continue;
      const name = String(line.nameSnapshot ?? "");
      if (order.shared) {
        let shares;
        try { shares = sharesFor(order, line, visit.participantIds); }
        catch (error) {
          if (error instanceof TableSessionError) continue;
          throw error;
        }
        for (const share of shares) {
          if (share.status !== "OPEN" || !(share.amountMinor > 0)) continue;
          items.push({ orderId: order.id, lineId, shareParticipantId: share.participantId, participantId: share.participantId,
            name, quantity: 1, unitMinor: share.amountMinor });
        }
        continue;
      }
      const targets = pricedTargets(order, lineId, "");
      const quantity = Math.min(...targets.map((target) => availableQuantity(target.component)));
      const unitMinor = targets.reduce((sum, target) => sum + target.unitPriceMinor, 0);
      if (!Number.isInteger(quantity) || quantity < 1 || unitMinor <= 0) continue;
      items.push({ orderId: order.id, lineId, participantId: order.beneficiaryParticipantId ?? order.participantAuthUid ?? null,
        name, quantity, unitMinor });
    }
  }
  return items;
}

function manualCashSelections(visit, selections, participantIds) {
  if (selections.length && participantIds.length) fail("invalid-argument", "Select either guests or items.");
  if (!participantIds.length) return selections;
  const guests = new Set(participantIds.map((id) => String(id ?? "").trim()));
  const chosen = payableItems(visit).filter((item) => guests.has(item.participantId));
  if ([...guests].some((id) => !chosen.some((item) => item.participantId === id))) {
    fail("failed-precondition", "A selected guest has nothing left to pay.");
  }
  return chosen.map(({ orderId, lineId, quantity, shareParticipantId }) => ({
    orderId, lineId, quantity, ...(shareParticipantId ? { shareParticipantId } : {}),
  }));
}

function hasOpenCharges(visit) {
  return nonCancelled(visit.orders).some((order) => asArray(order.lines).some((line) => {
    if (order.shared && line.shares?.length) return line.shares.some((share) => share.status === "OPEN" && share.amountMinor > 0);
    const targets = pricedTargets(order, String(line.lineId ?? ""), "") ?? [{ component: line, unitPriceMinor: Number(line.unitPriceMinor ?? 0) }];
    return targets.some((target) => availableQuantity(target.component) > 0 && target.unitPriceMinor > 0);
  }));
}

function settleSelection(tx, visit, selections, amount) {
  const payable = Number(visit.session.sharedPayableMinor ?? 0);
  const { chosen, fullSelectionPriceMinor } = claimSelection(visit, selections, "quantityPaid");
  if (selections.some((selection) => selection?.optionId)) fail("invalid-argument", "Select the whole dish, including its options.");
  // Settling every remaining unit also settles the rest of the bill, such as a service charge.
  const partial = hasOpenCharges(visit);
  if (partial && fullSelectionPriceMinor > payable) {
    fail("failed-precondition", "This selection is above the remaining bill. Record the full remainder instead.");
  }
  const expected = partial ? fullSelectionPriceMinor : payable;
  if (fullSelectionPriceMinor <= 0 || expected <= 0 || amount !== expected) {
    fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
  }
  for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
  return chosen;
}

function applyProjection(tx, sessionRef, orders, branch, session, paidMinor, reservedMinor, activeTaskCount) {
  const projection = applyWriteOff(projectSession(
    nonCancelled(orders),
    branch.serviceCharge,
    paidMinor,
    reservedMinor,
    Number(session.tipTotalMinor ?? 0),
    Number(session.paymentsWithTipsCount ?? 0),
    activeTaskCount,
  ), orders, branch, paidMinor, reservedMinor);
  tx.set(sessionRef, { ...projection, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return projection;
}

async function loadVisit(tx, db, sessionId) {
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const sessionSnap = await tx.get(sessionRef);
  if (!sessionSnap.exists) fail("failed-precondition", "This table session is not open.");
  const session = sessionSnap.data();
  const [ordersSnap, tasksSnap, accountsSnap, branchSnap, tableSnap, intentsSnap] = await Promise.all([
    tx.get(db.collection("orders").where("tableSessionId", "==", sessionId)),
    tx.get(db.collection("preparationTasks").where("tableSessionId", "==", sessionId)),
    tx.get(db.collection("itemPaymentAccounts").where("tableSessionId", "==", sessionId)),
    tx.get(db.collection("branches").doc(session.branchId)),
    tx.get(db.collection("tables").doc(session.tableId)),
    tx.get(db.collection("paymentIntents").where("tableSessionId", "==", sessionId)),
  ]);
  const orders = ordersSnap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() })).filter((order) => sameVisit(order, session));
  const tasks = tasksSnap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() })).filter((task) => sameVisit(task, session));
  const accounts = accountsSnap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() })).filter((account) => sameVisit(account, session));
  if (!branchSnap.exists || branchSnap.data().restaurantId !== session.restaurantId) {
    fail("failed-precondition", "The table hierarchy is inconsistent.");
  }
  const intents = intentsSnap.docs.map((doc) => ({ ...doc.data(), id: doc.id, ref: doc.ref })).filter((row) => sameVisit(row, session));
  const members = orders.some((order) => order.shared) ? await tx.get(sessionRef.collection("participants")) : null;
  return { sessionRef, session, orders, tasks, accounts, branch: branchSnap.data(), tableSnap, intents,
    participantIds: members?.docs.map((doc) => doc.id) ?? [] };
}

function activeTaskCount(tasks) {
  return tasks.filter((task) => task.status === "HELD" || task.status === "PENDING" || task.status === "IN_PROGRESS" || task.status === "READY").length;
}

/** Attention already stored on held tasks, open cash, unpriced remakes, complaints, and payment failures. */
export function floorAlerts(tasks, cashOpen, complaintOpen = false, paymentFailed = false) {
  const alerts = new Set();
  for (const task of tasks) {
    if (undecidedRemake(task)) {
      alerts.add("remake");
    }
    if (task?.primaryComponent !== true || task?.approvalPending !== true) continue;
    if (task.allergyFlag === true) alerts.add("allergy");
    if (task.alcoholApproval === true) alerts.add("alcohol");
    if (task.quantityApproval === true) alerts.add("quantity");
  }
  if (cashOpen) alerts.add("cash");
  if (complaintOpen) alerts.add("complaint");
  if (paymentFailed) alerts.add("payment");
  return [...alerts];
}

function refreshOrderStatus(tx, order, tasks) {
  const own = tasks.filter((task) => task.orderId === order.id);
  if (!own.length || own.some((task) => task.status === "HELD" || task.status === "PENDING" || task.status === "IN_PROGRESS" || task.status === "READY")) return;
  const status = own.every((task) => task.status === "CANCELLED") ? "CANCELLED" : "SERVED";
  if (order.status !== status) {
    tx.update(order.ref, { status, updatedAt: FieldValue.serverTimestamp() });
    order.status = status;
  }
}

export async function listKitchenStations(db, uid, data) {
  const restaurantId = String(data?.restaurantId ?? "").trim();
  const branchId = String(data?.branchId ?? "").trim();
  const profile = await profileOf(db, uid, ["KITCHEN", "BAR", "RUNNERS"]);
  const stationDevice = profile.role === "STATION_DEVICE" && sameBranch(profile, restaurantId, branchId);
  if (!stationDevice && !isCook(profile, restaurantId, branchId) && !isFloor(profile, restaurantId, branchId)) {
    fail("permission-denied", "Caller cannot view this kitchen.");
  }
  const snap = await db.collection("preparationStations").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId).get();
  return {
    stations: snap.docs.filter((doc) => !stationDevice || !profile.stationId || doc.id === profile.stationId).map((doc) => ({
      id: doc.id,
      name: String(doc.data().name ?? ""),
      stationType: storedStationType(doc.data().stationType),
      status: doc.data().status === "PAUSED" ? "PAUSED" : "ACTIVE",
    })).sort((left, right) => left.name.localeCompare(right.name)),
  };
}

function cancelOrphanDrinks(tx, db, visit, food, actorId, profile) {
  const { changed, affected } = reconcileLinkedDrinks(tx, visit, food, true);
  if (!changed.length) return;
  for (const order of affected) {
    refreshOrderStatus(tx, order, visit.tasks);
    tx.update(order.ref, { lines: order.lines, subtotalMinor: orderGrossMinor(order), updatedAt: FieldValue.serverTimestamp() });
  }
  const { restaurantId, branchId, paidMinor, reservedMinor } = visit.session;
  const projection = projectSession(nonCancelled(visit.orders), visit.branch.serviceCharge);
  if (projection.grossTotalMinor < Number(paidMinor ?? 0) + Number(reservedMinor ?? 0)) {
    fail("failed-precondition", "Cancellation conflicts with existing payments.");
  }
  audit(tx, db, { restaurantId, branchId, actorId, role: profile.role, actorName: profile.displayName ?? null, action: "LINKED_COURSE_CANCELLED",
    detail: { sessionId: visit.sessionRef.id, orderId: food.orderId, course: food.course, cancelledTaskIds: changed } });
}

async function advanceCard(db, uid, data) {
  if (!uid) fail("unauthenticated", "Staff authentication is required.");
  const card = parseCard(data);
  const log = db.collection("auditLogs").doc();
  const result = await db.runTransaction(async (tx) => {
    const [visit, staff, deviceSnap] = await Promise.all([
      loadVisit(tx, db, card.sessionId), tx.get(db.collection("users").doc(uid)), tx.get(db.collection("stationDevices").doc(uid)),
    ]);
    const { restaurantId, branchId } = visit.session;
    const staffProfile = staffProfileFor(staff.data(), restaurantId);
    const manager = staffProfile?.active === true && isFloor(staffProfile, restaurantId, branchId);
    const device = manager ? null : activeDevice(deviceSnap);
    if (!manager && (!device || !sameBranch(device, restaurantId, branchId))) {
      fail("permission-denied", "Caller cannot operate this station.");
    }
    const stationId = card.runner ? "" : String(visit.tasks.find((task) => task.id === card.tasks[0].taskId)?.preparationStationId ?? "");
    const stationSnap = stationId && !stationId.includes("/") ? await tx.get(db.collection("preparationStations").doc(stationId)) : null;
    const station = stationSnap?.exists && sameBranch(stationSnap.data(), restaurantId, branchId) ? stationSnap.data() : null;
    const { rows, replay, reopening } = resolveCard(visit, card, device, station);
    const table = visit.tableSnap.data();
    const active = table?.activeTableSessionId === card.sessionId && visit.session.status === "OPEN";
    const awaitingClear = table?.seatingStatus === "NEEDS_CLEARING" && table.clearingSessionId === card.sessionId
      && !table.activeTableSessionId && table.clearingOutstandingMinor === 0
      && table.lastClearing?.sessionId !== card.sessionId;
    if (replay && (card.action !== "UNDO_SERVED" || active)) return { batchId: rows[0].lastCardId, unchanged: true };
    if (!table || !sameVisit(table, visit.session) || !(reopening ? awaitingClear : active)) {
      fail("failed-precondition", "This visit is no longer active.");
    }
    const now = FieldValue.serverTimestamp();
    if (reopening) {
      tx.update(visit.sessionRef, {
        status: "OPEN", closedAt: null, closedByUid: null, closureType: null,
        autoSettled: false, outstandingAtCloseMinor: null, updatedAt: now,
      });
      tx.update(visit.tableSnap.ref, {
        activeTableSessionId: card.sessionId, seatingStatus: "SEATED",
        clearingSessionId: null, clearingOutstandingMinor: 0, updatedAt: now,
      });
    }
    const role = manager ? staffProfile.role : "STATION_DEVICE";
    const before = rows.map((task) => task.status);
    applyCard(tx, rows, card, log.id, now);
    for (const orderId of new Set(rows.map((task) => task.orderId))) {
      const order = visit.orders.find((entry) => entry.id === orderId);
      if (card.action === "UNDO_SERVED" && order.status === "SERVED") {
        order.status = "SUBMITTED";
        tx.update(order.ref, { status: order.status, updatedAt: now });
      }
      // One card can mix drinks and several food courses routed to the same station.
      const courses = new Map();
      for (const row of rows) {
        const course = String(row.course ?? "").trim().toLowerCase().replace(/s$/, "");
        if (row.orderId === orderId && !row.isDrink && !courses.has(course)) courses.set(course, row);
      }
      for (const task of courses.values()) {
        if (card.action === "READY") releaseReadyDrinks(tx, visit, task, now);
        if (card.action === "UNDO_READY") reconcileLinkedDrinks(tx, visit, task, false);
      }
      refreshOrderStatus(tx, order, visit.tasks);
    }
    const projection = applyProjection(tx, visit.sessionRef, visit.orders, visit.branch, visit.session,
      Number(visit.session.paidMinor ?? 0), Number(visit.session.reservedMinor ?? 0), activeTaskCount(visit.tasks));
    finishSettledVisit(tx, db, visit, projection, uid, role, null, staffProfile?.displayName ?? device?.mode ?? null);
    tx.create(log, { restaurantId, branchId, actorId: uid, role, actorName: staff.data()?.displayName ?? device?.mode ?? null,
      action: `PREPARATION_CARD_${card.action}`, createdAt: now, detail: { sessionId: card.sessionId,
        sourceBatchId: card.batchId, ...(reopening ? { reopened: true } : {}),
        changes: rows.map((task, i) => ({ taskId: task.id, before: before[i], after: task.status })) } });
    return { batchId: log.id, unchanged: false };
  });
  if (!result.unchanged) await touchGuestTableView(db, card.sessionId);
  return result;
}

export async function advancePreparationTask(db, uid, data) {
  if (data?.action || data?.tasks) return advanceCard(db, uid, data);
  const taskId = String(data?.taskId ?? "").trim();
  const status = String(data?.status ?? "").trim();
  if (!taskId || !["PENDING", "IN_PROGRESS", "READY", "SERVED", "CANCELLED"].includes(status)) {
    fail("invalid-argument", "Task status is not valid.");
  }
  const callerProfile = await profileOf(db, uid, ["KITCHEN", "BAR", "RUNNERS"]);
  const moved = await db.runTransaction(async (tx) => {
    const taskRef = db.collection("preparationTasks").doc(taskId);
    const taskSnap = await tx.get(taskRef);
    if (!taskSnap.exists) fail("not-found", "Preparation task was not found.");
    const task = taskSnap.data();
    const restaurantId = task.restaurantId;
    const branchId = task.branchId;
    const profile = staffProfileFor(callerProfile, restaurantId);
    const current = String(task.status ?? "");
    const priorStatus = task.priorStatus === "PENDING" || task.priorStatus === "IN_PROGRESS" ? task.priorStatus : "";
    const recalling = status === "READY" && current === "SERVED";
    const alreadyReady = status === "READY" && current === "READY";
    const alreadyCooking = status === "IN_PROGRESS" && current === "IN_PROGRESS";
    const markingReady = status === "READY" && (current === "PENDING" || current === "IN_PROGRESS");
    const unready = current === "READY" && (status === "PENDING" || status === "IN_PROGRESS");
    const starting = status === "IN_PROGRESS" && current === "PENDING";
    const serving = status === "SERVED";
    const cancelling = status === "CANCELLED";
    const device = profile.role === "STATION_DEVICE" ? activeDevice(await tx.get(db.collection("stationDevices").doc(uid))) : null;
    const runner = deviceMatches(device, "RUNNERS", restaurantId, branchId);
    const station = (deviceMatches(device, "KITCHEN", restaurantId, branchId) || deviceMatches(device, "BAR", restaurantId, branchId))
      && device.stationId === task.preparationStationId;
    if (profile.role === "STATION_DEVICE" && !(runner
      ? (serving && (current === "READY" || current === "SERVED")) || recalling
      : station && !serving && !recalling && !cancelling)) {
      fail("permission-denied", "This device cannot update this preparation task.");
    }
    if (!device && !isFloor(profile, restaurantId, branchId)) fail("permission-denied", "Caller cannot operate this branch.");
    if (task.readyBatchId || task.servedBatchId) fail("failed-precondition", "Use the complete station card.");
    if (alreadyReady || alreadyCooking || (serving && current === "SERVED")) {
      return { taskId, status: current, sessionId: String(task.tableSessionId ?? ""), unchanged: true };
    }
    if (!recalling && current === "HELD") fail("failed-precondition", "This task is waiting for release.");
    if (!recalling && (current === "SERVED" || current === "CANCELLED")) fail("failed-precondition", "This task is already finished.");
    if (recalling && !runner && !station && !isCook(profile, restaurantId, branchId) && !isFloor(profile, restaurantId, branchId)) {
      fail("permission-denied", "Caller cannot recall this dish.");
    }
    if (unready) {
      if (!station && !isCook(profile, restaurantId, branchId)) fail("permission-denied", "Caller cannot update preparation.");
      if (status !== (priorStatus || "PENDING")) fail("failed-precondition", "Undo must return this dish to its previous preparation state.");
    } else if ((markingReady || starting) && !station && !isCook(profile, restaurantId, branchId)) {
      fail("permission-denied", "Caller cannot update preparation.");
    }
    if (serving && !runner && !isFloor(profile, restaurantId, branchId)) fail("permission-denied", "Caller cannot mark a dish served.");
    if (cancelling && !station && !isCook(profile, restaurantId, branchId) && !isFloor(profile, restaurantId, branchId)) {
      fail("permission-denied", "Caller cannot cancel this task.");
    }
    if (!recalling && !unready && !markingReady && !starting && !serving && !cancelling) {
      fail("failed-precondition", "This preparation change is not allowed.");
    }
    const visit = await loadVisit(tx, db, task.tableSessionId);
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const order = visit.orders.find((entry) => entry.id === task.orderId);
    if (!order) fail("failed-precondition", "The order for this task is missing.");
    if (serving && current !== "READY" && !task.isDrink && visit.tasks.some((drink) =>
      drink.status === "HELD" && drink.releaseAt !== "NOW" && drink.serviceOrderId === task.orderId
      && drink.serviceCourse === task.course)) {
      fail("failed-precondition", "Mark the linked course ready before serving it.");
    }
    if (cancelling) {
      const reason = String(data?.reason ?? "").trim();
      if (!reason || reason.length > 200) fail("invalid-argument", "A reason is required.");
      const [lineId, optionId] = String(task.orderComponentId ?? "").split(":");
      const line = componentOf(order, lineId, "");
      const component = componentOf(order, lineId, optionId || "");
      if (!line || !component) fail("failed-precondition", "The order component is missing.");
      const targets = optionId ? [component] : [line, ...asArray(line.modifiers)];
      if (line.shares?.length || targets.some((entry) => Number(entry.quantityReserved ?? 0) > 0 || Number(entry.quantityPaid ?? 0) > 0)) {
        fail("failed-precondition", "Reserved or paid quantity cannot be cancelled.");
      }
      const before = auditLineSnapshot(line);
      const beforeGross = orderGrossMinor(order);
      for (const entry of targets) entry.quantityCancelled = Number(entry.quantity ?? 0);
      if (!optionId) {
        for (const related of visit.tasks) {
          if (related.id === taskId || related.orderId !== order.id) continue;
          const componentId = String(related.orderComponentId ?? "");
          if (componentId !== lineId && !componentId.startsWith(`${lineId}:`)) continue;
          if (related.status === "SERVED" || related.status === "CANCELLED") continue;
          related.status = "CANCELLED";
          tx.update(related.ref, {
            status: "CANCELLED",
            cancelledAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
      const cancellingAmount = beforeGross - orderGrossMinor(order);
      const nextGross = orderGrossMinor(order);
      const charge = projectSession(
        nonCancelled(visit.orders.map((entry) => entry.id === order.id ? order : entry)),
        visit.branch.serviceCharge,
        Number(visit.session.paidMinor ?? 0),
        Number(visit.session.reservedMinor ?? 0),
        0,
        0,
        0,
      );
      if (charge.paidMinor + charge.reservedMinor > charge.grossTotalMinor) {
        fail("failed-precondition", "Cancelling this dish would drop the bill below money already taken.");
      }
      tx.update(order.ref, { lines: order.lines, subtotalMinor: nextGross, updatedAt: FieldValue.serverTimestamp() });
      audit(tx, db, {
        restaurantId,
        branchId,
        actorId: uid,
        actorName: profile.displayName ?? profile.mode ?? null,
        role: profile.role,
        action: "ORDER_ADJUSTED",
        detail: {
          taskId, orderId: order.id, lineId, cancelledAmountMinor: cancellingAmount, reason,
          before, after: auditLineSnapshot(line),
        },
      });
    }
    if (recalling && order.status === "SERVED") {
      tx.update(order.ref, { status: "SUBMITTED", updatedAt: FieldValue.serverTimestamp() });
      order.status = "SUBMITTED";
    }
    tx.update(taskRef, {
      status,
      preparationVersion: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
      ...(markingReady ? { priorStatus: current, readyAt: FieldValue.serverTimestamp() } : {}),
      ...(unready ? { priorStatus: FieldValue.delete(), readyAt: FieldValue.delete() } : {}),
      ...(serving ? { servedAt: FieldValue.serverTimestamp() } : {}),
      ...(recalling ? { servedAt: null } : {}),
      ...(cancelling ? { cancelledAt: FieldValue.serverTimestamp() } : {}),
    });
    if (unready) {
      audit(tx, db, {
        restaurantId,
        branchId,
        actorId: uid,
        actorName: profile.displayName ?? profile.mode ?? null,
        role: profile.role,
        action: "PREPARATION_RETURNED",
        detail: { taskId, status },
      });
    }
    if (recalling) {
      audit(tx, db, {
        restaurantId,
        branchId,
        actorId: uid,
        actorName: profile.displayName ?? profile.mode ?? null,
        role: profile.role,
        action: "PREPARATION_RECALLED",
        detail: { taskId },
      });
    }
    task.status = status;
    const tasks = visit.tasks;
    tasks.find((entry) => entry.id === taskId).status = status;
    if (cancelling) cancelOrphanDrinks(tx, db, visit, task, uid, profile);
    if (unready) reconcileLinkedDrinks(tx, visit, task, false);
    if (markingReady || cancelling) releaseReadyDrinks(tx, visit, task, FieldValue.serverTimestamp());
    refreshOrderStatus(tx, order, tasks);
    const projection = applyProjection(
      tx,
      visit.sessionRef,
      visit.orders,
      visit.branch,
      visit.session,
      Number(visit.session.paidMinor ?? 0),
      Number(visit.session.reservedMinor ?? 0),
      activeTaskCount(tasks),
    );
    finishSettledVisit(tx, db, visit, projection, uid, profile.role, null, profile.displayName ?? profile.mode ?? null);
    return { taskId, status, sessionId: String(task.tableSessionId ?? "") };
  });
  await touchGuestTableView(db, moved.sessionId);
  return { taskId: moved.taskId, status: moved.status };
}

export async function releaseGuestMains(db, auth) {
  if (auth?.token?.firebase?.sign_in_provider !== "anonymous" || !auth.uid) fail("permission-denied", "Guest authentication is required.");
  fail("failed-precondition", "Eligible food is sent automatically.");
}

export async function releaseStaffMains(db, auth) {
  if (!auth?.uid || auth.uid.includes("/") || auth.token?.firebase?.sign_in_provider === "anonymous") {
    fail("permission-denied", "Staff authentication is required.");
  }
  fail("failed-precondition", "Eligible food is sent automatically.");
}

const REJECTION_REASON_MAX = 200;

function approvalDecision(data) {
  const decision = String(data?.decision ?? "").trim();
  if (decision !== "APPROVE" && decision !== "REJECT") {
    fail("invalid-argument", "Decision must be APPROVE or REJECT.");
  }
  if (decision !== "REJECT") return { rejected: false, reason: "" };
  const reason = String(data?.reason ?? "").trim();
  if (!reason || reason.length > REJECTION_REASON_MAX) {
    fail("invalid-argument", "A rejection reason is required.");
  }
  return { rejected: true, reason };
}

export async function approveGuestOrderLine(db, uid, data) {
  const callerProfile = await profileOf(db, uid);
  const sessionId = String(data?.sessionId ?? "").trim();
  const taskId = String(data?.taskId ?? "").trim();
  if (!sessionId || sessionId.includes("/") || !taskId || taskId.includes("/")) fail("invalid-argument", "A session and task are required.");
  const { rejected, reason } = approvalDecision(data);
  const approvedByName = String(callerProfile.displayName ?? "").trim() || null;
  const approved = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const { restaurantId, branchId } = visit.session;
    const profile = staffProfileFor(callerProfile, restaurantId);
    const selected = visit.tasks.find((task) => task.id === taskId && task.primaryComponent);
    if (!selected) fail("not-found", "The order item was not found.");
    const manager = isPlatformAdmin(profile) || isOwner(profile, restaurantId)
      || (profile.role === "SHIFT_MANAGER" && sameBranch(profile, restaurantId, branchId));
    if (!manager) fail("permission-denied", "Manager approval is required.");
    if (!selected.approvalPending) {
      const alreadyApproved = selected.approvalGranted === true;
      const alreadyRejected = selected.approvalRejected === true;
      if ((alreadyApproved && !rejected) || (alreadyRejected && rejected)) return { ok: true };
      fail("failed-precondition", alreadyApproved
        ? "This item was already approved."
        : alreadyRejected
          ? "This item was already rejected."
          : "This item is not awaiting approval.");
    }
    if (visit.session.status !== "OPEN" || selected.status !== "HELD") fail("failed-precondition", "This hold is no longer active.");
    const disclosureRef = db.collection("allergyDisclosures").doc(taskId);
    const disclosure = selected.hasAllergyDisclosure ? await tx.get(disclosureRef) : null;
    const allergyText = disclosure?.data()?.allergyText;
    if (selected.hasAllergyDisclosure && !rejected && !allergyText) fail("failed-precondition", "The allergy declaration could not be loaded.");
    const component = String(selected.orderComponentId);
    const order = visit.orders.find((entry) => entry.id === selected.orderId);
    if (!order) fail("failed-precondition", "The order for this task is missing.");
    if (rejected) {
      const line = componentOf(order, component, "");
      if (!line || line.shares?.length || [line, ...asArray(line.modifiers)].some((entry) =>
        Number(entry.quantityReserved ?? 0) > 0 || Number(entry.quantityPaid ?? 0) > 0)) {
        fail("failed-precondition", "Reserved or paid quantity cannot be rejected.");
      }
      for (const entry of [line, ...asArray(line.modifiers)]) {
        entry.quantityCancelled = Number(entry.quantity ?? 0);
      }
      line.rejectedReason = reason;
      const paid = Number(visit.session.paidMinor ?? 0);
      const reserved = Number(visit.session.reservedMinor ?? 0);
      const projected = projectSession(nonCancelled(visit.orders), visit.branch.serviceCharge, paid, reserved);
      if (paid + reserved > projected.grossTotalMinor) {
        fail("failed-precondition", "Rejecting this item would drop the bill below money already taken.");
      }
      tx.update(order.ref, { lines: order.lines, subtotalMinor: orderGrossMinor(order), updatedAt: FieldValue.serverTimestamp() });
    }
    for (const task of visit.tasks) {
      if (task.orderId !== selected.orderId || task.status !== "HELD") continue;
      if (task.orderComponentId !== component && !String(task.orderComponentId).startsWith(`${component}:`)) continue;
      task.status = rejected ? "CANCELLED" : task.releaseAt === "NOW" ? "PENDING" : "HELD";
      task.approvalPending = false;
      tx.update(task.ref, {
        approvalPending: false,
        approvalRejected: rejected,
        approvalGranted: !rejected,
        status: task.status,
        decidedByUid: uid,
        ...(task.status === "PENDING" ? { eligibleAt: FieldValue.serverTimestamp() } : {}),
        ...(rejected ? { rejectedReason: reason } : { approvedByName, ...(allergyText ? { allergyText } : {}) }),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    if (disclosure?.exists) tx.delete(disclosureRef);
    if (selected.alcoholApproval && !rejected) {
      tx.update(visit.sessionRef, { alcoholApproved: true });
      for (const task of visit.tasks) {
        if (!task.alcoholApproval || !task.approvalPending || task.status !== "HELD") continue;
        // One alcohol decision covers the visit, never another line's safety or quantity hold.
        if (task.allergyFlag || task.quantityApproval || task.allergenReview || task.hasAllergyDisclosure) {
          tx.update(task.ref, { alcoholApproval: false });
          continue;
        }
        task.approvalPending = false;
        task.status = task.releaseAt === "NOW" ? "PENDING" : "HELD";
        tx.update(task.ref, { status: task.status, approvalPending: false, approvalGranted: true,
          decidedByUid: uid, approvedByName, updatedAt: FieldValue.serverTimestamp(),
          ...(task.status === "PENDING" ? { eligibleAt: FieldValue.serverTimestamp() } : {}) });
      }
    }
    if (rejected) {
      cancelOrphanDrinks(tx, db, visit, selected, uid, profile);
      releaseReadyDrinks(tx, visit, selected, FieldValue.serverTimestamp());
      refreshOrderStatus(tx, order, visit.tasks);
      const projection = applyProjection(tx, visit.sessionRef, visit.orders, visit.branch, visit.session,
        Number(visit.session.paidMinor ?? 0), Number(visit.session.reservedMinor ?? 0), activeTaskCount(visit.tasks));
      finishSettledVisit(tx, db, visit, projection, uid, profile.role, null, profile.displayName ?? profile.mode ?? null);
    }
    audit(tx, db, {
      restaurantId,
      branchId,
      actorId: uid,
      role: profile.role,
      action: rejected ? "ORDER_LINE_REJECTED" : "ORDER_LINE_APPROVED",
      actorName: approvedByName,
      detail: { sessionId, orderId: order.id, taskId, decision: rejected ? "REJECT" : "APPROVE", ...(rejected ? { reason } : {}) },
    });
    return { ok: true };
  });
  await touchGuestTableView(db, sessionId);
  return approved;
}

function recordedPayments(snapshot, sessionId, session) {
  return snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }))
    .filter(payment => payment.status === "RECORDED" && payment.tableSessionId === sessionId && sameVisit(payment, session))
    .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0)
      || (b.createdAt?.nanoseconds ?? 0) - (a.createdAt?.nanoseconds ?? 0) || b.id.localeCompare(a.id));
}

function latestCollection(payments) {
  return payments.find(payment => payment.method === "CASH" && payment.intentId && payment.itemPaymentAccountId);
}

// Include the last reversible collection even after automatic settlement removes
// its visit from the open floor. Cleared and reseated tables drop out immediately.
async function doneCashRequests(db, restaurantId, branchId, sessions) {
  const tables = await db.collection("tables").where("restaurantId", "==", restaurantId)
    .where("branchId", "==", branchId).get();
  const clearing = tables.docs.filter((doc) => doc.data().seatingStatus === "NEEDS_CLEARING"
    && !doc.data().activeTableSessionId && doc.data().clearingSessionId);
  const closed = await Promise.all(clearing.map((doc) =>
    db.collection("tableSessions").doc(doc.data().clearingSessionId).get()));
  const rows = closed.filter((doc, index) => doc.exists && doc.data().autoSettled
    && doc.data().status === "CLOSED" && doc.data().tableId === clearing[index].id
    && sameVisit(doc.data(), { restaurantId, branchId }));
  const visits = [...sessions, ...rows].filter(doc => doc.data().lastPaymentId);
  const payments = await Promise.all(visits.map(async visit => {
    const snap = await db.collection("payments").where("tableSessionId", "==", visit.id).get();
    return latestCollection(recordedPayments(snap, visit.id, visit.data()));
  }));
  return payments.flatMap((payment, index) => {
    const visit = visits[index];
    if (!payment) return [];
    return [{ sessionId: visit.id, paymentId: payment.id, intentId: payment.intentId,
      tableLabel: visit.data().tableLabel ?? "", billAmountMinor: payment.billAmountMinor,
      completedAtMs: payment.createdAt?.toMillis?.() ?? 0 }];
  }).sort((a, b) => b.completedAtMs - a.completedAtMs);
}

async function stuckTables(db, restaurantId, branchId) {
  const tables = await db.collection("tables").where("restaurantId", "==", restaurantId)
    .where("branchId", "==", branchId).where("seatingStatus", "==", "NEEDS_CLEARING").get();
  const clearing = tables.docs.filter((doc) => !doc.data().activeTableSessionId && doc.data().clearingSessionId);
  const closed = await Promise.all(clearing.map((doc) => db.collection("tableSessions").doc(doc.data().clearingSessionId).get()));
  return closed.flatMap((doc, index) => {
    const row = doc.data();
    if (!row || row.status !== "CLOSED" || row.closureType !== "EXCEPTIONAL" || row.exceptionalRecovery
      || row.tableId !== clearing[index].id || !sameVisit(row, { restaurantId, branchId })) return [];
    return [{
      sessionId: doc.id,
      tableLabel: String(row.tableLabel ?? ""),
      outstandingMinor: Number(row.outstandingMinor ?? 0),
      activeTaskCount: Number(row.activeTaskCount ?? 0),
      reason: String(row.exceptionalReason ?? ""),
      currency: String(row.currency || "ILS"),
    }];
  });
}

const serviceModes = ["RUNNERS", "KITCHEN", "BAR", "HOSTESS"];
function serviceTarget(request) {
  if (request?.targetStation === "PREPARATION" && request.targetStationId) return "PREPARATION";
  return serviceModes.includes(request?.targetStation) ? request.targetStation : "RUNNERS";
}

function deviceMatchesRequest(device, request, restaurantId, branchId) {
  const target = serviceTarget(request);
  if (target === "PREPARATION") return ["KITCHEN", "BAR"].includes(device?.mode)
    && deviceMatches(device, device.mode, restaurantId, branchId) && device.stationId === request.targetStationId;
  return deviceMatches(device, target, restaurantId, branchId);
}

export async function getStationServiceQueue(db, uid, data) {
  const { restaurantId, branchId } = data;
  const device = await profileOf(db, uid, serviceModes);
  if (device.role !== "STATION_DEVICE" || !deviceMatches(device, device.mode, restaurantId, branchId)) {
    fail("permission-denied", "Station access required.");
  }
  const sessions = await db.collection("tableSessions").where("restaurantId", "==", restaurantId)
    .where("branchId", "==", branchId).where("status", "==", "OPEN").get();
  const groups = await Promise.all(sessions.docs.map(async session => {
    const requests = session.ref.collection("serviceRequests");
    const standard = await requests.where("targetStation", "==", device.mode).get();
    const custom = ["KITCHEN", "BAR"].includes(device.mode) && device.stationId
      ? await requests.where("targetStationId", "==", device.stationId).get() : null;
    return [...standard.docs, ...(custom?.docs ?? [])].flatMap(doc => {
      const row = doc.data();
      if (row.restaurantId !== restaurantId || row.branchId !== branchId || row.tableSessionId !== session.id
        || !deviceMatchesRequest(device, row, restaurantId, branchId) || !["PENDING", "COMPLETED"].includes(row.status)) return [];
      return [{ sessionId: session.id, requestId: doc.id, requestVersion: row.requestVersion ?? 0,
        table: session.data().tableLabel ?? "", kind: row.kind, note: row.note ?? "", ...(row.noteTranslationSource === String(row.note ?? "").trim() && row.noteTranslations ? { noteTranslations: row.noteTranslations } : {}), status: row.status, time: row.requestedAtMs ?? 0 }];
    });
  }));
  return groups.flat().sort((a,b) => a.time - b.time);
}

function millisOf(value) {
  const millis = typeof value?.toMillis === "function" ? value.toMillis() : Number(value ?? 0);
  return Number.isFinite(millis) && millis > 0 ? millis : 0;
}

/** Move metadata recorded on the visit by a table move, or null when the visit never moved. */
function visitMove(visit) {
  const movedFromTableId = typeof visit.movedFromTableId === "string" ? visit.movedFromTableId.trim() : "";
  if (!movedFromTableId) return null;
  const earlier = new Set([movedFromTableId, ...(Array.isArray(visit.previousTableIds) ? visit.previousTableIds : [])]);
  return {
    at: millisOf(visit.movedAt),
    earlier,
    fields: { movedFromTableId, movedFromTableLabel: String(visit.movedFromTableLabel ?? "").trim() || movedFromTableId },
  };
}

/** Only jobs that already existed when the visit moved carry the move. */
function movedJobFields(move, job, createdAtMs) {
  if (!move) return {};
  if (job.movedFromTableId || move.earlier.has(job.tableId)) return move.fields;
  return move.at && createdAtMs && createdAtMs <= move.at ? move.fields : {};
}

// The shift console needs approval decisions, not direct access to the audit log.
export async function getBranchApprovalHistory(db, uid, data) {
  const restaurantId = String(data?.restaurantId ?? "").trim();
  const branchId = String(data?.branchId ?? "").trim();
  const cursor = String(data?.cursor ?? "");
  if (!restaurantId || !branchId || [restaurantId, branchId, cursor].some(value => value.includes("/"))) {
    fail("invalid-argument", "Invalid approval history scope.");
  }
  const profile = staffProfileFor(await profileOf(db, uid), restaurantId);
  if (profile?.role !== "SHIFT_MANAGER" || !sameBranch(profile, restaurantId, branchId)) {
    fail("permission-denied", "Only this branch's manager can read these decisions.");
  }
  let query = db.collection("auditLogs").where("restaurantId", "==", restaurantId)
    .where("branchId", "==", branchId).where("action", "in", ["ORDER_LINE_APPROVED", "ORDER_LINE_REJECTED"])
    .orderBy("__name__");
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.limit(50).get();
  const rows = snapshot.docs.map(doc => {
    const record = doc.data();
    return {
      id: doc.id, actorName: String(record.actorName ?? ""), actorId: String(record.actorId ?? ""),
      role: String(record.role ?? record.actorRole ?? ""), approved: record.action === "ORDER_LINE_APPROVED",
      orderId: String(record.detail?.orderId ?? ""), taskId: String(record.detail?.taskId ?? ""),
      reason: String(record.detail?.reason ?? ""), at: (record.createdAt ?? record.at)?.toMillis?.() ?? null,
    };
  });
  return { rows, ...(rows.length === 50 ? { next: rows.at(-1).id } : {}) };
}

export async function getBranchFloor(db, uid, data) {
  const restaurantId = String(data?.restaurantId ?? "").trim();
  const branchId = String(data?.branchId ?? "").trim();
  const profile = staffProfileFor(await profileOf(db, uid, ["RUNNERS"]), restaurantId);
  if (!deviceMatches(profile, "RUNNERS", restaurantId, branchId) && !isFloor(profile, restaurantId, branchId)) fail("permission-denied", "Caller cannot view this floor.");
  const [sessions, settings] = await Promise.all([
    db.collection("tableSessions").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId).where("status", "==", "OPEN").get(),
    profile.role === "STATION_DEVICE" ? null : db.collection("restaurants").doc(restaurantId).get(),
  ]);
  const overdueBefore = Date.now() - (Number(settings?.data()?.stationTimers?.runnersRed) || 5) * 60000;
  const sessionRows = await Promise.all(sessions.docs.map(async (session) => {
    const [requests, intents, tasks, failures] = await Promise.all([
      session.ref.collection("serviceRequests").get(),
      db.collection("paymentIntents").where("tableSessionId", "==", session.id).get(),
      db.collection("preparationTasks").where("tableSessionId", "==", session.id).get(),
      profile.role === "STATION_DEVICE" ? [] : loadSessionPaymentFailures(null, db, session.id),
    ]);
    const tableLabel = String(session.data().tableLabel ?? "");
    const visit = { ...session.data(), id: session.id };
    const move = visitMove(visit);
    const intentsById = move ? new Map(intents.docs.map((intent) => [intent.id, intent.data()])) : null;
    // A reversed cash collection reopens as a replacement intent; date it from the original request.
    const cashOrigin = (intent) => {
      let origin = intent;
      for (let hops = 0; hops < 20 && !origin.movedFromTableId && intentsById?.has(origin.replacesIntentId); hops += 1) {
        origin = intentsById.get(origin.replacesIntentId);
      }
      return origin;
    };
    const openIntents = intents.docs.filter((intent) => intent.data().status === "OPEN" && sameVisit(intent.data(), visit));
    const pendingRequests = requests.docs.filter((request) => request.data().status === "PENDING"
      && (profile.role !== "STATION_DEVICE" || serviceTarget(request.data()) === "RUNNERS")
      && (!request.data().restaurantId || request.data().restaurantId === restaurantId)
      && (!request.data().branchId || request.data().branchId === branchId)
      && (!request.data().tableSessionId || request.data().tableSessionId === session.id));
    const [peopleSnap, accountSnap, ordersSnap] = await Promise.all([
      openIntents.length || pendingRequests.length ? session.ref.collection("participants").get() : null,
      openIntents.length ? db.collection("itemPaymentAccounts").where("tableSessionId", "==", session.id).get() : null,
      openIntents.length ? db.collection("orders").where("tableSessionId", "==", session.id).get() : null,
    ]);
    const people = new Map((peopleSnap?.docs ?? []).filter((person) =>
      (!person.data().restaurantId || person.data().restaurantId === restaurantId)
      && (!person.data().branchId || person.data().branchId === branchId)
      && (!person.data().tableSessionId || person.data().tableSessionId === session.id))
      .map((person) => [person.id, String(person.data().displayName ?? "")]));
    const accounts = new Map((accountSnap?.docs ?? []).map((doc) => [doc.id, { ...doc.data(), id: doc.id }]));
    const orders = (ordersSnap?.docs ?? []).map((doc) => ({ ...doc.data(), id: doc.id }));
    const cashOpen = openIntents.length > 0;
    const complaintOpen = requests.docs.some((request) => request.data().complaint === true && (request.data().managerStatus === "PENDING" || (!request.data().managerStatus && request.data().status === "PENDING")));
    const paymentFailures = failures.filter((row) => sameVisit(row, session.data())).map(paymentFailureView).filter(Boolean);
    const alerts = floorAlerts(tasks.docs.map((doc) => doc.data()), cashOpen, complaintOpen, paymentFailures.length > 0);
    if (tasks.docs.some((doc) => doc.data().status === "READY" && doc.data().readyAt?.toMillis() <= overdueBefore)
      || intents.docs.some((doc) => doc.data().status === "OPEN" && doc.data().createdAt?.toMillis() <= overdueBefore)
      || requests.docs.some((doc) => doc.data().status === "PENDING" && doc.data().requestedAtMs > 0
        && doc.data().requestedAtMs <= overdueBefore)) alerts.push("late");
    return {
      sessionId: session.id,
      alerts,
      serviceRequests: pendingRequests.map((request) => ({
        id: request.id,
        requestVersion: request.data().requestVersion ?? 0,
        sessionId: session.id,
        tableLabel,
        kind: request.data().kind,
        note: String(request.data().note ?? ""),
        guestName: people.get(request.data().authUid) ?? "",
        ...(request.data().noteTranslationSource === String(request.data().note ?? "").trim() && request.data().noteTranslations
          ? { noteTranslations: request.data().noteTranslations } : {}),
        requestedAtMs: Number(request.data().requestedAtMs ?? 0),
        ...movedJobFields(move, request.data(), millisOf(request.data().requestedAtMs) || millisOf(request.data().createdAt)),
      })),
      doneServiceRequests: requests.docs.filter((request) => request.data().status === "COMPLETED"
        && (profile.role !== "STATION_DEVICE" || serviceTarget(request.data()) === "RUNNERS")).map((request) => ({
        id: request.id,
        requestVersion: request.data().requestVersion ?? 0,
        sessionId: session.id,
        tableLabel,
        kind: request.data().kind,
        completedAtMs: typeof request.data().completedAt?.toMillis === "function" ? request.data().completedAt.toMillis() : 0,
      })),
      cashRequests: openIntents.map((intent) => {
        const origin = cashOrigin(intent.data());
        return {
          intentId: intent.id,
          sessionId: session.id,
          tableLabel: move && tableLabel ? tableLabel : String(intent.data().tableLabel ?? tableLabel),
          ...runnerCashIdentity({ ...intent.data(), id: intent.id }, accounts.get(intent.data().accountId), orders, people, visit),
          billAmountMinor: Number(intent.data().billAmountMinor ?? 0),
          createdAtMs: typeof intent.data().createdAt?.toMillis === "function" ? intent.data().createdAt.toMillis() : 0,
          ...movedJobFields(move, origin, millisOf(origin.createdAt)),
        };
      }),
      paymentFailures,
    };
  }));
  return {
    stuckTables: canRecoverExceptionalClosure(profile, restaurantId, branchId) ? await stuckTables(db, restaurantId, branchId) : [],
    serviceRequests: sessionRows.flatMap((row) => row.serviceRequests),
    doneServiceRequests: sessionRows.flatMap((row) => row.doneServiceRequests),
    cashRequests: sessionRows.flatMap((row) => row.cashRequests),
    paymentFailures: sessionRows.flatMap((row) => row.paymentFailures),
    doneCashRequests: profile.role === "STATION_DEVICE" || profile.role === "SHIFT_MANAGER" || isOwner(profile, restaurantId)
      ? await doneCashRequests(db, restaurantId, branchId, sessions.docs) : [],
    tables: (profile.role === "STATION_DEVICE" ? [] : sessions.docs).map((doc) => {
      const row = doc.data();
      return {
        sessionId: doc.id,
        tableId: String(row.tableId ?? ""),
        tableLabel: String(row.tableLabel ?? ""),
        grossTotalMinor: Number(row.grossTotalMinor ?? 0),
        paidMinor: Number(row.paidMinor ?? 0),
        outstandingMinor: Number(row.outstandingMinor ?? 0),
        tipTotalMinor: Number(row.tipTotalMinor ?? 0),
        paymentsWithTipsCount: Number(row.paymentsWithTipsCount ?? 0),
        openOrderCount: Number(row.openOrderCount ?? 0),
        activeTaskCount: Number(row.activeTaskCount ?? 0),
        currency: String(row.currency || "ILS"),
        alerts: sessionRows.find((entry) => entry.sessionId === doc.id)?.alerts ?? [],
      };
    }).sort((left, right) => left.tableLabel.localeCompare(right.tableLabel)),
  };
}

export async function completeGuestServiceRequest(db, uid, data) {
  const sessionId = String(data?.sessionId ?? "");
  const requestId = String(data?.requestId ?? "");
  if (!sessionId || !requestId || [sessionId, requestId].some((id) => /[/]/.test(id) || id === "." || id === "..")) {
    fail("invalid-argument", "A session and request are required.");
  }
  const callerProfile = await profileOf(db, uid, serviceModes);
  const session = db.collection("tableSessions").doc(sessionId);
  const request = session.collection("serviceRequests").doc(requestId);
  let authUid = "";
  const completed = await db.runTransaction(async (tx) => {
    const [sessionSnap, requestSnap] = await Promise.all([tx.get(session), tx.get(request)]);
    const row = sessionSnap.data();
    const profile = staffProfileFor(callerProfile, row?.restaurantId);
    if (!row || (!deviceMatchesRequest(profile, requestSnap.data(), row.restaurantId, row.branchId) && !isFloor(profile, row.restaurantId, row.branchId))) fail("permission-denied", "Caller cannot operate this table.");
    if (!requestSnap.exists) fail("not-found", "Service request was not found.");
    authUid = String(requestSnap.data().authUid ?? "");
    const { status, requestVersion = 0 } = requestSnap.data();
    if (row.status !== "OPEN" || !["PENDING", "COMPLETED"].includes(status)) fail("failed-precondition", "That request is no longer active.");
    if (status === "COMPLETED") return { ok: true };
    if (data.requestVersion != null && data.requestVersion !== requestVersion) fail("failed-precondition", "The request changed.");
    tx.update(request, { status: "COMPLETED", requestVersion: requestVersion + 1, completedAt: FieldValue.serverTimestamp() });
    audit(tx, db, { restaurantId: row.restaurantId, branchId: row.branchId, actorId: uid, actorName: profile.displayName ?? profile.mode ?? null, role: profile.role,
      action: "SERVICE_REQUEST_COMPLETED", detail: { sessionId, requestId, requestVersion } });
    return { ok: true };
  });
  if (authUid) await mirrorGuestServiceRequests(db, sessionId, authUid);
  return completed;
}

export async function recallGuestServiceRequest(db, uid, data) {
  const sessionId = String(data?.sessionId ?? "");
  const requestId = String(data?.requestId ?? "");
  if (!sessionId || !requestId || [sessionId, requestId].some((id) => /[/]/.test(id) || id === "." || id === "..")) {
    fail("invalid-argument", "A session and request are required.");
  }
  const callerProfile = await profileOf(db, uid, serviceModes);
  const session = db.collection("tableSessions").doc(sessionId);
  const request = session.collection("serviceRequests").doc(requestId);
  let authUid = "";
  const recalled = await db.runTransaction(async (tx) => {
    const [sessionSnap, requestSnap] = await Promise.all([tx.get(session), tx.get(request)]);
    const row = sessionSnap.data();
    const profile = staffProfileFor(callerProfile, row?.restaurantId);
    if (!row || row.status !== "OPEN" || (!deviceMatchesRequest(profile, requestSnap.data(), row.restaurantId, row.branchId) && !isFloor(profile, row.restaurantId, row.branchId))) {
      fail("permission-denied", "Caller cannot operate this table.");
    }
    if (!requestSnap.exists) fail("not-found", "Service request was not found.");
    const { status, requestVersion = 0 } = requestSnap.data();
    if (status === "PENDING" && data.requestVersion === requestVersion - 1) return { ok: true };
    if (status !== "COMPLETED" || (data.requestVersion != null && data.requestVersion !== requestVersion)) {
      fail("failed-precondition", "Only the current completed request can be recalled.");
    }
    authUid = String(requestSnap.data().authUid ?? "");
    tx.update(request, { status: "PENDING", requestVersion: requestVersion + 1, completedAt: null, updatedAt: FieldValue.serverTimestamp() });
    audit(tx, db, { restaurantId: row.restaurantId, branchId: row.branchId, actorId: uid, actorName: profile.displayName ?? profile.mode ?? null, role: profile.role,
      action: "SERVICE_REQUEST_RECALLED", detail: { sessionId, requestId, requestVersion } });
    return { ok: true };
  });
  if (authUid) await mirrorGuestServiceRequests(db, sessionId, authUid);
  return recalled;
}

export async function getTableFloor(db, uid, data) {
  const sessionId = String(data?.sessionId ?? "").trim();
  const sessionSnap = await db.collection("tableSessions").doc(sessionId).get();
  if (!sessionSnap.exists) fail("not-found", "This table session was not found.");
  const session = sessionSnap.data();
  const profile = staffProfileFor(await profileOf(db, uid), session.restaurantId);
  if (!isFloor(profile, session.restaurantId, session.branchId)) fail("permission-denied", "Caller cannot view this table.");
  const canReadAllergy = isPlatformAdmin(profile) || isOwner(profile, session.restaurantId) || profile.role === "SHIFT_MANAGER";
  const [ordersSnap, tasksSnap, accountsSnap, paymentsSnap, intentsSnap, disclosures, participantsSnap, requestsSnap, failureRows] = await Promise.all([
    db.collection("orders").where("tableSessionId", "==", sessionId).get(),
    db.collection("preparationTasks").where("tableSessionId", "==", sessionId).get(),
    db.collection("itemPaymentAccounts").where("tableSessionId", "==", sessionId).get(),
    db.collection("payments").where("tableSessionId", "==", sessionId).get(),
    db.collection("paymentIntents").where("tableSessionId", "==", sessionId).get(),
    canReadAllergy ? db.collection("allergyDisclosures").where("tableSessionId", "==", sessionId).get() : null,
    db.collection("tableSessions").doc(sessionId).collection("participants").get(),
    db.collection("tableSessions").doc(sessionId).collection("serviceRequests").get(),
    loadSessionPaymentFailures(null, db, sessionId),
  ]);
  const row = (doc) => ({ id: doc.id, ...doc.data() });
  const allergyNotes = new Map((disclosures?.docs ?? []).map(row).filter((entry) => sameVisit(entry, session))
    .map((entry) => [entry.id, entry.allergyText]));
  const billing = {
    orders: ordersSnap.docs.map(row).filter((order) => sameVisit(order, session)),
    tasks: tasksSnap.docs.map(row).filter((task) => sameVisit(task, session)),
    participants: participantsSnap.docs.map(row),
    participantIds: participantsSnap.docs.map((doc) => doc.id),
  };
  let balances = new Map();
  let cashItems = [];
  let cashItemsCoverAll = false;
  if (session.status === "OPEN") {
    try {
      balances = unpaidSeatBalances(billing);
      cashItems = payableItems(billing);
      // Price a copy so the response still shows the stored order state.
      const copy = { ...billing, orders: billing.orders.map((order) => ({ ...order, lines: JSON.parse(JSON.stringify(asArray(order.lines))) })) };
      if (cashItems.length) {
        claimSelection(copy, cashItems.map(({ orderId, lineId, quantity, shareParticipantId }) => ({
          orderId, lineId, quantity, ...(shareParticipantId ? { shareParticipantId } : {}),
        })), "quantityPaid");
        cashItemsCoverAll = !hasOpenCharges(copy);
      }
    } catch (error) {
      if (!(error instanceof TableSessionError)) throw error;
      cashItemsCoverAll = false;
    }
  }
  return {
    cashItems,
    cashItemsCoverAll,
    session: {
      sessionId,
      status: session.status,
      tableLabel: String(session.tableLabel ?? ""),
      currency: String(session.currency || "ILS"),
      grossTotalMinor: Number(session.grossTotalMinor ?? 0),
      paidMinor: Number(session.paidMinor ?? 0),
      reservedMinor: Number(session.reservedMinor ?? 0),
      outstandingMinor: Number(session.outstandingMinor ?? 0),
      sharedPayableMinor: Number(session.sharedPayableMinor ?? 0),
      tipTotalMinor: Number(session.tipTotalMinor ?? 0),
      paymentsWithTipsCount: Number(session.paymentsWithTipsCount ?? 0),
    },
    orders: ordersSnap.docs.map(row).filter((order) => sameVisit(order, session)).map((order) => ({
      orderId: order.id,
      status: order.status,
      guestId: order.beneficiaryParticipantId ?? order.participantAuthUid ?? null,
      guestName: order.participantDisplayName ?? null,
      shared: order.shared === true,
      subtotalMinor: Number(order.subtotalMinor ?? 0),
      lines: asArray(order.lines).map((line) => ({
        lineId: line.lineId,
        name: line.nameSnapshot,
        quantity: Number(line.quantity ?? 0),
        quantityCancelled: Number(line.quantityCancelled ?? 0),
        quantityReserved: Number(line.quantityReserved ?? 0),
        quantityPaid: Number(line.quantityPaid ?? 0),
        unitPriceMinor: Number(line.unitPriceMinor ?? 0),
        drinkTiming: line.drinkTiming ?? null,
        serviceOrderId: line.serviceOrderId ?? null,
        shares: asArray(line.shares),
        notes: line.notes ?? "",
        comped: line.comped === true,
      })),
    })),
    tasks: tasksSnap.docs.map(row).filter((task) => sameVisit(task, session)).map((task) => ({
      taskId: task.id,
      readyBatchId: task.readyBatchId ?? null,
      preparationVersion: task.preparationVersion ?? 0,
      approvalPending: task.primaryComponent === true && task.approvalPending === true,
      allergyFlag: task.primaryComponent === true && task.allergyFlag === true,
      hasAllergyDisclosure: task.primaryComponent === true && task.hasAllergyDisclosure === true,
      ...(canReadAllergy && task.primaryComponent && (task.allergyText || allergyNotes.has(task.id))
        ? { allergyText: String(task.allergyText ?? allergyNotes.get(task.id)) } : {}),
      guestAllergens: task.primaryComponent === true && task.allergyFlag === true
        ? asArray(task.guestAllergens).map((id) => String(id ?? "").trim().toLowerCase()).filter(Boolean)
        : [],
      orderId: task.orderId,
      orderComponentId: task.orderComponentId ?? "",
      serviceTiming: task.serviceTiming ?? null,
      serviceOrderId: task.serviceOrderId ?? null,
      serviceCourse: task.serviceCourse ?? null,
      name: task.nameSnapshot,
      quantity: Number(task.quantity ?? 0),
      status: task.status,
      stationName: task.preparationStationNameSnapshot,
      guestName: task.primaryComponent === true ? String(task.guestDisplayName ?? "") : "",
      alcoholApproval: task.primaryComponent === true && task.alcoholApproval === true,
      quantityApproval: task.primaryComponent === true && task.quantityApproval === true,
      remake: task.remake === true,
      pinned: task.pinned === true,
      remakeId: task.remakeId ?? null,
      remakeCharge: task.remakeCharge ?? null,
      remakeReason: task.remakeReason ?? null,
    })),
    accounts: accountsSnap.docs.map(row).filter((account) => sameVisit(account, session)).map((account) => ({
      accountId: account.id,
      status: account.status,
      participantAuthUid: account.participantAuthUid,
      billAmountMinor: Number(account.billAmountMinor ?? 0),
      fullSelectionPriceMinor: Number(account.fullSelectionPriceMinor ?? 0),
      providerId: account.providerId ?? null,
      payplusCancelRequested: account.payplusCancelRequested === true,
      lines: asArray(account.lines).map((line) => ({ name: line.nameSnapshot, quantity: Number(line.quantity ?? 0) })),
    })),
    payments: paymentsSnap.docs.map(row).filter((payment) => sameVisit(payment, session) && payment.status === "RECORDED").map((payment) => ({
      paymentId: payment.id,
      itemPaymentAccountId: payment.itemPaymentAccountId ?? null,
      method: payment.method,
      recordingSource: payment.recordingSource,
      participantAuthUid: payment.participantAuthUid ?? null,
      coverage: asArray(payment.coverage).map(item => {
        const order = ordersSnap.docs.find(doc => doc.id === item.orderId)?.data();
        const participantId = item.shareParticipantId ?? (order?.shared ? null : order?.beneficiaryParticipantId ?? order?.participantAuthUid ?? null);
        return { participantId, name: item.nameSnapshot ?? "", quantity: Number(item.quantity ?? 0) };
      }),
      billAmountMinor: Number(payment.billAmountMinor ?? 0),
      tipAmountMinor: Number(payment.tipAmountMinor ?? 0),
      totalCollectedMinor: Number(payment.totalCollectedMinor ?? 0),
    })),
    requests: intentsSnap.docs.map(row).filter((intent) => sameVisit(intent, session) && intent.status === "OPEN").map((intent) => ({
      intentId: intent.id,
      participantAuthUid: intent.participantAuthUid,
      billAmountMinor: Number(intent.billAmountMinor ?? 0),
      tipAmountMinor: Number(intent.tipAmountMinor ?? 0),
    })),
    paymentFailures: failureRows.filter((entry) => sameVisit(entry, session)).map(paymentFailureView).filter(Boolean),
    participants: participantsSnap.docs.map((doc) => ({
      participantId: doc.id,
      displayName: String(doc.data().displayName ?? ""),
      unpaidClosed: doc.data().unpaidClosed === true,
      ...(doc.data().unpaidClosed === true ? { unpaidMinor: Number(doc.data().unpaidMinor ?? 0) } : { unpaidBalanceMinor: balances.get(doc.id) ?? 0 }),
    })),
    remakes: tasksSnap.docs.map(row).filter((task) => sameVisit(task, session) && task.remake === true && task.primaryComponent === true).map((task) => ({
      remakeId: task.remakeId,
      taskId: task.id,
      orderId: task.orderId,
      lineId: String(task.orderComponentId ?? "").split(":remake:")[0],
      name: task.nameSnapshot,
      guestName: task.guestDisplayName ?? null,
      reason: task.remakeReason ?? null,
      charge: task.remakeCharge ?? null,
      status: task.status,
      pinned: task.pinned === true,
      ...(undecidedRemake(task) ? remakePricing(billing, task) : {}),
    })),
    complaints: requestsSnap.docs.map(row).filter((request) => request.complaint === true).map((request) => ({
      requestId: request.id,
      kind: request.kind,
      note: String(request.note ?? ""),
      status: request.status,
      managerStatus: request.managerStatus ?? null,
      remakeDeclined: request.remakeDeclined === true,
      remakeRequested: request.remakeRequested === true,
      orderId: request.orderId ?? null,
      lineId: request.lineId ?? null,
    })),
  };
}

function idempotent(idemSnap, authUid, field) {
  if (!idemSnap.exists) return null;
  const prior = idemSnap.data();
  if (prior.authUid !== authUid) fail("permission-denied", "This request belongs to someone else.");
  if (!prior[field]) fail("failed-precondition", "This request key has already been used for a different action.");
  return prior;
}

export async function createItemPaymentAccount(db, auth, data, hosted = false) {
  if (!auth?.uid || auth.token?.firebase?.sign_in_provider && auth.token.firebase.sign_in_provider !== "anonymous") {
    fail("permission-denied", "Guest ordering requires anonymous authentication.");
  }
  const sessionId = String(data?.sessionId ?? "").trim();
  const key = String(data?.idempotencyKey ?? "").trim();
  const selections = asArray(data?.selections);
  if (!sessionId || !KEY.test(key) || (!hosted && !selections.length)) fail("invalid-argument", "A session, key, and selection are required.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const idemRef = sessionRef.collection("idempotency").doc(key);
  return db.runTransaction(async (tx) => {
    const [sessionSnap, participantSnap, idemSnap] = await Promise.all([
      tx.get(sessionRef),
      tx.get(sessionRef.collection("participants").doc(auth.uid)),
      tx.get(idemRef),
    ]);
    const prior = idempotent(idemSnap, auth.uid, "accountId");
    if (prior?.accountId) return { accountId: prior.accountId, billAmountMinor: prior.billAmountMinor, alreadyCreated: true };
    if (!sessionSnap.exists || sessionSnap.data().status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
    const visit = await loadVisit(tx, db, sessionId);
    const restaurant = (await tx.get(db.collection("restaurants").doc(visit.session.restaurantId))).data();
    const cash = restaurant && restaurant.cashPaymentsEnabled !== false;
    const demo = resolvePaymentProvider(restaurant?.paymentProviderId).checkout === "demo_card";
    if (hosted) {
      if (!payplusRestaurantEnabled(visit.session.restaurantId, restaurant) || (visit.session.currency || "ILS") !== "ILS")
        fail("failed-precondition", "PayPlus unavailable.");
      if (!selections.length) selections.push(...openRemainderSelections(visit));
    } else if (data?.method != null && !["CASH", "DEMO_CARD"].includes(data.method)) {
      fail("invalid-argument", "Unsupported payment method.");
    }
    if (!hosted && data.method !== "DEMO_CARD") assertCashOnly(data);
    if ((!hosted && !cash && !demo) || (data?.method === "CASH" && !cash) || (data?.method === "DEMO_CARD" && !demo)) {
      fail("failed-precondition", "No matching payment method is enabled.");
    }
    const priced = claimSelection(visit, selections, "quantityReserved");
    const chosen = priced.chosen;
    const fullSelectionPriceMinor = priced.fullSelectionPriceMinor;
    const sharedPayableMinor = Number(visit.session.sharedPayableMinor ?? 0);
    const billAmountMinor = Math.min(fullSelectionPriceMinor, sharedPayableMinor);
    if (billAmountMinor <= 0) fail("failed-precondition", "Nothing remains on the shared bill.");
    if (hosted && (data.billAmountMinor !== billAmountMinor || !chosen.length)) fail("failed-precondition", "Review the amount again.");
    const accountRef = db.collection("itemPaymentAccounts").doc();
    tx.set(accountRef, {
      restaurantId: visit.session.restaurantId,
      branchId: visit.session.branchId,
      tableSessionId: sessionId,
      tableId: visit.session.tableId,
      participantAuthUid: auth.uid,
      status: "RESERVED",
      ...(hosted ? { providerId: "payplus", payplusMode: payplusEnvironment(), payplusGenerationStarted: false }
        : data.method === "DEMO_CARD" || !cash ? { providerId: "demo" } : {}),
      fullSelectionPriceMinor,
      billAmountMinor,
      lines: chosen,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    for (const order of visit.orders) {
      tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
    }
    applyProjection(
      tx,
      sessionRef,
      visit.orders,
      visit.branch,
      visit.session,
      Number(visit.session.paidMinor ?? 0),
      Number(visit.session.reservedMinor ?? 0) + billAmountMinor,
      activeTaskCount(visit.tasks),
    );
    audit(tx, db, {
      restaurantId: visit.session.restaurantId,
      branchId: visit.session.branchId,
      actorId: auth.uid,
      role: "GUEST",
      action: "ITEM_PAYMENT_ACCOUNT_RESERVED",
      detail: { accountId: accountRef.id, billAmountMinor, fullSelectionPriceMinor },
    });
    tx.set(idemRef, { authUid: auth.uid, accountId: accountRef.id, billAmountMinor, createdAt: FieldValue.serverTimestamp() });
    return { accountId: accountRef.id, billAmountMinor, fullSelectionPriceMinor, alreadyCreated: false };
  });
}

function assertCashOnly(source) {
  if (source?.providerId || source?.simulated || source?.simulation || source?.last4 || source?.cardLast4
    || source?.recordingSource === "DEMO_PROVIDER" || source?.method && source.method !== "CASH") {
    fail("invalid-argument", "A simulated payment cannot be recorded as cash.");
  }
}

export async function createGuestPaymentRequest(db, auth, data) {
  if (!auth?.uid) fail("unauthenticated", "Guest authentication is required.");
  guestOnly(auth);
  assertCashOnly(data);
  const sessionId = String(data?.sessionId ?? "").trim();
  const key = String(data?.idempotencyKey ?? "").trim();
  const billAmountMinor = money(data?.billAmountMinor, "billAmountMinor");
  const tipAmountMinor = money(data?.tipAmountMinor, "tipAmountMinor");
  if (!sessionId || !KEY.test(key) || billAmountMinor <= 0) fail("invalid-argument", "A session, key, and bill amount are required.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const idemRef = sessionRef.collection("idempotency").doc(key);
  const created = await db.runTransaction(async (tx) => {
    const [sessionSnap, participantSnap, idemSnap] = await Promise.all([
      tx.get(sessionRef),
      tx.get(sessionRef.collection("participants").doc(auth.uid)),
      tx.get(idemRef),
    ]);
    const prior = idempotent(idemSnap, auth.uid, "intentId");
    if (prior?.intentId) return { intentId: prior.intentId, alreadyCreated: true };
    if (tipAmountMinor !== 0) fail("invalid-argument", "Tips are not supported in GAIA.");
    if (!sessionSnap.exists || sessionSnap.data().status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
    const session = sessionSnap.data();
    const restaurantSnap = await tx.get(db.collection("restaurants").doc(session.restaurantId));
    if (!restaurantSnap.exists || restaurantSnap.data().cashPaymentsEnabled === false) {
      fail("failed-precondition", "Cash payment is turned off.");
    }
    const visit = await loadVisit(tx, db, sessionId);
    const selections = asArray(data?.selections);
    const intentRef = db.collection("paymentIntents").doc();
    const guestName = String(participantSnap.data().displayName ?? "").trim() || null;
    let lockedAmount = billAmountMinor;
    if (selections.length) {
      const priced = claimSelection(visit, selections, "quantityReserved");
      const payable = Number(visit.session.sharedPayableMinor ?? 0);
      lockedAmount = Math.min(priced.fullSelectionPriceMinor, payable);
      if (lockedAmount <= 0 || lockedAmount !== billAmountMinor) {
        fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
      }
      const accountRef = db.collection("itemPaymentAccounts").doc();
      tx.set(accountRef, {
        restaurantId: visit.session.restaurantId,
        branchId: visit.session.branchId,
        tableSessionId: sessionId,
        tableId: visit.session.tableId,
        participantAuthUid: auth.uid,
        status: "RESERVED",
        fullSelectionPriceMinor: priced.fullSelectionPriceMinor,
        billAmountMinor: lockedAmount,
        lines: priced.chosen,
        intentId: intentRef.id,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(intentRef, {
        restaurantId: visit.session.restaurantId,
        branchId: visit.session.branchId,
        tableSessionId: sessionId,
        tableLabel: String(visit.session.tableLabel ?? ""),
        participantAuthUid: auth.uid,
        guestDisplayName: guestName,
        billAmountMinor: lockedAmount,
        tipAmountMinor,
        accountId: accountRef.id,
        status: "OPEN",
        createdAt: FieldValue.serverTimestamp(),
      });
      for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
      applyProjection(
        tx,
        sessionRef,
        visit.orders,
        visit.branch,
        visit.session,
        Number(visit.session.paidMinor ?? 0),
        Number(visit.session.reservedMinor ?? 0) + lockedAmount,
        activeTaskCount(visit.tasks),
      );
    } else {
      assertPayable(visit);
      const payable = Number(visit.session.sharedPayableMinor ?? 0);
      if (billAmountMinor <= 0 || billAmountMinor !== payable) {
        fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
      }
      const covered = openRemainderSelections(visit);
      const priced = covered.length
        ? claimSelection(visit, covered, "quantityReserved")
        : { chosen: [], fullSelectionPriceMinor: 0 };
      const accountRef = db.collection("itemPaymentAccounts").doc();
      tx.set(accountRef, {
        restaurantId: visit.session.restaurantId,
        branchId: visit.session.branchId,
        tableSessionId: sessionId,
        tableId: visit.session.tableId,
        participantAuthUid: auth.uid,
        status: "RESERVED",
        fullSelectionPriceMinor: priced.fullSelectionPriceMinor,
        billAmountMinor,
        lines: priced.chosen,
        intentId: intentRef.id,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(intentRef, {
        restaurantId: visit.session.restaurantId,
        branchId: visit.session.branchId,
        tableSessionId: sessionId,
        tableLabel: String(visit.session.tableLabel ?? ""),
        participantAuthUid: auth.uid,
        guestDisplayName: guestName,
        billAmountMinor,
        tipAmountMinor,
        accountId: accountRef.id,
        status: "OPEN",
        createdAt: FieldValue.serverTimestamp(),
      });
      for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
      applyProjection(
        tx,
        sessionRef,
        visit.orders,
        visit.branch,
        visit.session,
        Number(visit.session.paidMinor ?? 0),
        Number(visit.session.reservedMinor ?? 0) + billAmountMinor,
        activeTaskCount(visit.tasks),
      );
    }
    tx.set(idemRef, { authUid: auth.uid, intentId: intentRef.id, createdAt: FieldValue.serverTimestamp() });
    return { intentId: intentRef.id, alreadyCreated: false };
  });
  await touchGuestTableView(db, sessionId);
  return created;
}

function writePayment(tx, db, {
  session,
  billAmountMinor,
  tipAmountMinor,
  method,
  staffUid,
  participantAuthUid,
  initiatedBy,
  allocation,
  accountId,
  recordingSource = "STAFF_RECORDED",
  providerId = null,
  providerReference = null,
  cardLast4 = null,
  coverage = [],
  intentId = null,
}) {
  const paymentRef = db.collection("payments").doc();
  tx.set(paymentRef, {
    restaurantId: session.restaurantId,
    branchId: session.branchId,
    tableSessionId: session.id,
    method,
    recordingSource,
    initiatedBy,
    participantAuthUid,
    staffUid,
    allocation,
    itemPaymentAccountId: accountId,
    coverage,
    intentId,
    providerId,
    providerReference,
    cardLast4,
    billAmountMinor,
    tipAmountMinor,
    totalCollectedMinor: billAmountMinor + tipAmountMinor,
    status: "RECORDED",
    simulated: method === "DEMO_CARD" || recordingSource === "DEMO_PROVIDER" || recordingSource === "PAYPLUS_SANDBOX",
    createdAt: FieldValue.serverTimestamp(),
  });
  return paymentRef;
}

export async function recordStaffPayment(db, uid, data) {
  if (data?.action === "UNDO_CASH" || data?.action === "REVERSE_CASH") return reverseRunnerCashPayment(db, uid, data);
  if (data?.action) fail("invalid-argument", "Unknown payment action.");
  assertCashOnly(data);
  const sessionId = String(data?.sessionId ?? "").trim();
  const key = String(data?.idempotencyKey ?? "").trim();
  const method = String(data?.method ?? "").trim();
  const accountId = String(data?.accountId ?? "").trim();
  const intentId = String(data?.intentId ?? "").trim();
  if (!sessionId || !KEY.test(key) || method !== "CASH") fail("invalid-argument", "Session, key, and cash payment are required.");
  if (money(data?.tipAmountMinor ?? 0, "tipAmountMinor") !== 0) fail("invalid-argument", "Tips are not supported in GAIA.");
  if (intentId && (intentId.includes("/") || method !== "CASH")) {
    fail("invalid-argument", "A guest cash request must be settled using its own item account and cash.");
  }
  const selections = asArray(data?.selections);
  const participantIds = asArray(data?.participantIds);
  const allocated = selections.length > 0 || participantIds.length > 0;
  if ((data?.selections != null && !Array.isArray(data.selections)) || (data?.participantIds != null && !Array.isArray(data.participantIds))
    || (allocated && (intentId || accountId))) {
    fail("invalid-argument", "A payment selection is only valid for manual cash.");
  }
  const fingerprint = intentId || accountId ? null : JSON.stringify([
    Number(data?.billAmountMinor),
    selections.map((row) => [row?.orderId, row?.lineId, row?.optionId ?? null, row?.shareParticipantId ?? null, Number(row?.quantity)]),
    participantIds.map(String),
  ]);
  const callerProfile = await profileOf(db, uid, ["RUNNERS"]);
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const idemRef = sessionRef.collection("idempotency").doc(key);
  const recorded = await db.runTransaction(async (tx) => {
    const idemSnap = await tx.get(idemRef);
    const visit = await loadVisit(tx, db, sessionId);
    const profile = staffProfileFor(callerProfile, visit.session.restaurantId);
    const failureRows = await loadSessionPaymentFailures(tx, db, sessionId);
    if (!(intentId && method === "CASH" && deviceMatches(profile, "RUNNERS", visit.session.restaurantId, visit.session.branchId)) && !isFloor(profile, visit.session.restaurantId, visit.session.branchId)) fail("permission-denied", "Caller cannot record payment.");
    const intentSnap = intentId ? await tx.get(db.collection("paymentIntents").doc(intentId)) : null;
    const intent = intentSnap?.data();
    assertCashOnly(intent);
    if (intentId && (!intent || !sameVisit(intent, visit.session) || intent.tableSessionId !== sessionId)) {
      fail("failed-precondition", "The payment request is no longer open.");
    }
    if (intent && !intent.accountId && Number(intent.holdMinor ?? 0) > 0) {
      fail("failed-precondition", "This is a legacy cash request. Cancel it and ask the guest to request cash again.");
    }
    if (intent && accountId && accountId !== intent.accountId) {
      fail("invalid-argument", "A guest cash request must be settled using its own item account and cash.");
    }
    if (intent?.status === "RECORDED" && intent.paymentId) {
      return { paymentId: intent.paymentId, outstandingMinor: Number(visit.session.outstandingMinor ?? 0), alreadyRecorded: true };
    }
    const prior = idempotent(idemSnap, uid, "paymentId");
    if (prior?.fingerprint && prior.fingerprint !== fingerprint) {
      fail("failed-precondition", "This request key has already been used for a different payment.");
    }
    if (prior?.paymentId) return { paymentId: prior.paymentId, alreadyRecorded: true };
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    visit.session.id = sessionId;
    let billAmountMinor = money(data?.billAmountMinor, "billAmountMinor");
    const restaurant = await tx.get(db.collection("restaurants").doc(visit.session.restaurantId));
    if (!restaurant.exists || (!intentId && restaurant.data().cashPaymentsEnabled === false)) {
      fail("failed-precondition", "Cash payment is turned off.");
    }
    const tipAmountMinor = 0;
    let coverage = [];
    let participantAuthUid = null;
    let initiatedBy = "STAFF";
    let settledAccountId = accountId;
    let linkedIntentRef = null;
    if (!intentId && settledAccountId) {
      const pendingAccount = visit.accounts.find((entry) => entry.id === settledAccountId);
      if (pendingAccount) linkedIntentRef = await openLinkedIntentRef(tx, db, pendingAccount);
    }
    if (intentId) {
      if (intent.status !== "OPEN") {
        fail("failed-precondition", "The payment request is no longer open.");
      }
      const intentAccountId = String(intent.accountId ?? "").trim();
      billAmountMinor = Number(intent.billAmountMinor ?? 0);
      if (!intentAccountId || Number(intent.tipAmountMinor ?? 0) !== 0) fail("failed-precondition", "Cancel and replace this legacy cash request.");
      participantAuthUid = String(intent.participantAuthUid ?? "");
      initiatedBy = "GUEST";
      settledAccountId = settledAccountId || intentAccountId;
    }
    let reservedMinor = Number(visit.session.reservedMinor ?? 0);
    let paidMinor = Number(visit.session.paidMinor ?? 0);
    if (settledAccountId) {
      const account = visit.accounts.find((entry) => entry.id === settledAccountId);
      if (!account || account.status !== "RESERVED") fail("failed-precondition", "The item account is not waiting for payment.");
      assertCashOnly(account);
      billAmountMinor = Number(account.billAmountMinor ?? 0);
      if (intent && (account.intentId !== intentId || intent.billAmountMinor !== billAmountMinor)) fail("failed-precondition", "The cash request changed.");
      coverage = asArray(account.lines);
      if (!coverage.length) assertPayable(visit);
      for (const selected of coverage) moveAllocation(visit, selected, "RESERVED", "PAID");
      reservedMinor -= billAmountMinor;
      paidMinor += billAmountMinor;
      tx.update(account.ref, { status: "PAID", updatedAt: FieldValue.serverTimestamp() });
      for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
      participantAuthUid = participantAuthUid || String(account.participantAuthUid ?? "");
      audit(tx, db, {
        restaurantId: visit.session.restaurantId,
        branchId: visit.session.branchId,
        actorId: uid,
        actorName: profile.displayName ?? profile.mode ?? null,
        role: profile.role,
        action: "ITEM_PAYMENT_ACCOUNT_PAID",
        detail: { accountId: settledAccountId, billAmountMinor },
      });
    } else {
      if (billAmountMinor <= 0 || billAmountMinor > Number(visit.session.sharedPayableMinor ?? 0)) {
        fail("failed-precondition", "That amount is above the remaining shared bill.");
      }
      coverage = allocated
        ? settleSelection(tx, visit, manualCashSelections(visit, selections, participantIds), billAmountMinor)
        : settleRemainder(tx, visit, billAmountMinor);
      paidMinor += billAmountMinor;
    }
    const tips = Number(visit.session.paymentsWithTipsCount ?? 0) + (tipAmountMinor > 0 ? 1 : 0);
    const projection = projectSession(
      nonCancelled(visit.orders),
      visit.branch.serviceCharge,
      paidMinor,
      reservedMinor,
      Number(visit.session.tipTotalMinor ?? 0) + tipAmountMinor,
      tips,
      activeTaskCount(visit.tasks),
    );
    const paymentRef = writePayment(tx, db, {
      session: visit.session,
      billAmountMinor,
      tipAmountMinor,
      method,
      staffUid: uid,
      participantAuthUid,
      initiatedBy,
      allocation: settledAccountId ? "ITEM_ACCOUNT" : "SHARED",
      accountId: settledAccountId || null,
      coverage,
      intentId: intentId || linkedIntentRef?.id || null,
    });
    const recordedIntent = intentSnap?.ref ?? linkedIntentRef;
    if (recordedIntent) tx.update(recordedIntent, { status: "RECORDED", paymentId: paymentRef.id, updatedAt: FieldValue.serverTimestamp() });
    tx.set(sessionRef, { ...projection, lastPaymentId: paymentRef.id, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    finishSettledVisit(tx, db, visit, projection, uid, profile.role, settledAccountId, profile.displayName ?? profile.mode ?? null);
    resolvePaymentFailures(tx, failureRows, {
      visit,
      accountId: settledAccountId || null,
      all: projection.outstandingMinor === 0,
    });
    audit(tx, db, {
      restaurantId: visit.session.restaurantId,
      branchId: visit.session.branchId,
      actorId: uid,
      actorName: profile.displayName ?? profile.mode ?? null,
      role: profile.role,
      action: "PAYMENT_RECORDED",
      detail: { paymentId: paymentRef.id, billAmountMinor, tipAmountMinor, method },
    });
    tx.set(idemRef, { authUid: uid, paymentId: paymentRef.id, ...(fingerprint ? { fingerprint } : {}), createdAt: FieldValue.serverTimestamp() });
    return { paymentId: paymentRef.id, outstandingMinor: projection.outstandingMinor, alreadyRecorded: false };
  });
  await touchGuestTableView(db, sessionId);
  return recorded;
}

// The original payment ID is the deduplication key. A replacement intent keeps a
// delayed retry of the original collection from recording the cash a second time.
export async function reverseRunnerCashPayment(db, uid, data) {
  if (!uid) fail("unauthenticated", "Staff authentication is required.");
  const sessionId = String(data?.sessionId ?? "").trim();
  const paymentId = String(data?.paymentId ?? "").trim();
  if (!sessionId || !paymentId || sessionId.includes("/") || paymentId.includes("/")) {
    fail("invalid-argument", "A visit and original payment are required.");
  }
  const result = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const { sessionRef, session, tableSnap } = visit;
    const { restaurantId, branchId } = session;
    const paymentRef = db.collection("payments").doc(paymentId);
    const [staff, device, original] = await Promise.all([
      tx.get(db.collection("users").doc(uid)), tx.get(db.collection("stationDevices").doc(uid)), tx.get(paymentRef),
    ]);
    const profile = staffProfileFor(staff.data(), restaurantId);
    const runner = deviceMatches(activeDevice(device), "RUNNERS", restaurantId, branchId);
    if (!runner && !(profile?.active && (isOwner(profile, restaurantId)
      || (profile.role === "SHIFT_MANAGER" && sameBranch(profile, restaurantId, branchId))))) {
      fail("permission-denied", "Only the branch runner or manager may correct this collection.");
    }
    const managerCorrection = data.action === "REVERSE_CASH";
    const reason = String(data.reason ?? "").trim();
    if (managerCorrection && runner) fail("permission-denied", "Only a manager can reverse an earlier payment.");
    if (managerCorrection && (!reason || reason.length > 200)) fail("invalid-argument", "A reason is required.");
    const payment = original.data();
    if (!payment || !sameVisit(payment, session) || payment.tableSessionId !== sessionId
      || payment.method !== "CASH" || (!managerCorrection && !payment.intentId)) {
      fail("failed-precondition", "This payment cannot be reversed.");
    }
    assertCashOnly(payment);
    if (payment.status === "REVERSED") return { paymentId, intentId: payment.replacementIntentId, alreadyReversed: true };
    const table = tableSnap.data();
    const canReopen = session.status === "CLOSED" && session.autoSettled && table?.seatingStatus === "NEEDS_CLEARING"
      && table.clearingSessionId === sessionId && !table.activeTableSessionId;
    const active = session.status === "OPEN" && table?.activeTableSessionId === sessionId;
    const account = visit.accounts.find((row) => row.id === payment.itemPaymentAccountId);
    const intent = visit.intents.find((row) => row.id === payment.intentId);
    assertCashOnly(intent);
    assertCashOnly(account);
    const payments = recordedPayments(await tx.get(db.collection("payments").where("tableSessionId", "==", sessionId)), sessionId, session);
    const collection = Boolean(payment.intentId);
    if (!table || !sameVisit(table, session) || (!active && (managerCorrection || !canReopen))
      || (!managerCorrection && latestCollection(payments)?.id !== paymentId)
      || payment.status !== "RECORDED" || session.paidMinor < payment.billAmountMinor
      || (payment.itemPaymentAccountId && (!account || !["PAID", "CLOSED"].includes(account.status)
        || payment.billAmountMinor !== account.billAmountMinor))
      || (collection && (!account || intent?.status !== "RECORDED" || intent.paymentId !== paymentId
        || intent.accountId !== account.id || account.intentId !== intent.id))) {
      fail("failed-precondition", "The visit or payment changed. Manager intervention is required.");
    }
    const members = await tx.get(sessionRef.collection("participants"));
    const closedSeats = new Set(members.docs.filter((doc) => doc.data().unpaidClosed === true).map((doc) => doc.id));
    const coverage = asArray(account?.lines ?? payment.coverage);
    if (!coverage.length) fail("failed-precondition", "Original payment coverage is unavailable.");
    if (closedSeats.has(account?.participantAuthUid) || coverage.some((entry) => {
      const order = visit.orders.find((row) => row.id === entry.orderId);
      return closedSeats.has(entry.shareParticipantId || order?.beneficiaryParticipantId || order?.participantAuthUid);
    })) fail("failed-precondition", "A closed seat's payment cannot be reversed.");
    if (!runner && !managerCorrection) fail("permission-denied", "Manager corrections require a reason.");
    for (const entry of coverage) moveAllocation(visit, entry, "PAID", collection ? "RESERVED" : "OPEN");
    const replacement = collection ? db.collection("paymentIntents").doc() : null;
    const now = FieldValue.serverTimestamp();
    const amount = payment.billAmountMinor;
    if (replacement) {
      tx.create(replacement, {
        restaurantId, branchId, tableSessionId: sessionId, tableLabel: session.tableLabel ?? "",
        participantAuthUid: account.participantAuthUid, guestDisplayName: intent.guestDisplayName ?? null,
        billAmountMinor: amount, tipAmountMinor: 0, status: "OPEN", accountId: account.id,
        replacesIntentId: intent.id, createdAt: now,
      });
      tx.update(intent.ref, { status: "REVERSED", updatedAt: now });
      tx.update(account.ref, { status: "RESERVED", intentId: replacement.id, updatedAt: now });
    } else if (account) {
      tx.update(account.ref, { status: "CANCELLED", updatedAt: now });
    }
    tx.update(original.ref, { status: "REVERSED", reversedBy: uid, reversedAt: now,
      replacementIntentId: replacement?.id ?? null, ...(managerCorrection ? { reversalReason: reason } : {}) });
    for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: now });
    const remaining = payments.find(row => row.id !== paymentId);
    tx.update(sessionRef, {
      paidMinor: session.paidMinor - amount, reservedMinor: session.reservedMinor + (collection ? amount : 0),
      sharedPayableMinor: Number(session.sharedPayableMinor ?? 0) + (collection ? 0 : amount),
      outstandingMinor: session.outstandingMinor + amount, lastPaymentId: remaining?.id ?? null, updatedAt: now,
      ...(canReopen ? { status: "OPEN", closedAt: null, closedByUid: null, closureType: null,
        autoSettled: false, outstandingAtCloseMinor: null } : {}),
    });
    if (canReopen) tx.update(tableSnap.ref, { activeTableSessionId: sessionId, seatingStatus: "SEATED",
      clearingSessionId: null, clearingOutstandingMinor: 0, updatedAt: now });
    audit(tx, db, { restaurantId, branchId, actorId: uid, actorName: runner ? "RUNNERS" : profile.displayName ?? null, role: runner ? "STATION_DEVICE" : profile.role,
      action: "CASH_COLLECTION_REVERSED", detail: { sessionId, paymentId, amount, intentId: replacement?.id ?? null,
        reopened: Boolean(canReopen), ...(managerCorrection ? { reason } : {}) } });
    return { paymentId, intentId: replacement?.id ?? null, alreadyReversed: false };
  });
  await touchGuestTableView(db, sessionId);
  return result;
}

function guestOnly(auth) {
  if (!auth?.uid || (auth.token?.firebase?.sign_in_provider && auth.token.firebase.sign_in_provider !== "anonymous")) {
    fail("permission-denied", "Guest checkout requires anonymous authentication.");
  }
}

function pricedTargets(order, lineId, optionId) {
  const component = componentOf(order, lineId, optionId);
  if (!component) return null;
  if (optionId) return [{ component, optionId, unitPriceMinor: Number(component.unitPriceMinor ?? 0) }];
  const modifiers = asArray(component.modifiers);
  const looseExtra = modifiers
    .filter((modifier) => !String(modifier.optionId ?? ""))
    .reduce((sum, modifier) => sum + Number(modifier.unitPriceMinor ?? 0), 0);
  const targets = [{
    component,
    optionId: "",
    unitPriceMinor: Number(component.unitPriceMinor ?? 0) + looseExtra,
  }];
  for (const modifier of modifiers) {
    const modifierOptionId = String(modifier.optionId ?? "");
    if (!modifierOptionId) continue;
    targets.push({
      component: modifier,
      optionId: modifierOptionId,
      unitPriceMinor: Number(modifier.unitPriceMinor ?? 0),
    });
  }
  return targets;
}

function openRemainderSelections(visit) {
  const selections = [];
  for (const order of visit.orders) {
    if (order.status === "CANCELLED") continue;
    for (const line of asArray(order.lines)) {
      const lineId = String(line.lineId ?? "");
      const quantity = availableQuantity(line);
      if (!lineId || !Number.isInteger(quantity) || quantity < 1) continue;
      selections.push({ orderId: order.id, lineId, quantity });
    }
  }
  return selections;
}

function claimSelection(visit, selections, quantityField) {
  const chosen = [];
  let fullSelectionPriceMinor = 0;
  for (const selection of selections) {
    const order = visit.orders.find((entry) => entry.id === String(selection?.orderId ?? ""));
    const lineId = String(selection?.lineId ?? "");
    const optionId = String(selection?.optionId ?? "");
    const quantity = Number(selection?.quantity);
    if (!order || !lineId || !Number.isInteger(quantity) || quantity < 1) fail("invalid-argument", "Each selection needs an order, line, and quantity.");
    assertPayable(visit, order.id, lineId);
    if (order.status === "CANCELLED") fail("failed-precondition", "The order was cancelled.");
    if (order.shared) {
      const shares = claimShares(order, componentOf(order, lineId, ""), visit.participantIds,
        selection, quantityField === "quantityPaid" ? "PAID" : "RESERVED");
      chosen.push(...shares);
      fullSelectionPriceMinor += shares.reduce((sum, share) => sum + share.unitPriceMinor, 0);
      continue;
    }
    if (selection.shareParticipantId) fail("invalid-argument", "Only a shared order has shares.");
    const targets = pricedTargets(order, lineId, optionId);
    if (!targets || targets.some((target) => quantity > availableQuantity(target.component))) {
      fail("failed-precondition", "That quantity is no longer available.");
    }
    for (const target of targets) {
      target.component[quantityField] = Number(target.component[quantityField] ?? 0) + quantity;
      fullSelectionPriceMinor += target.unitPriceMinor * quantity;
      chosen.push({
        orderId: order.id,
        lineId,
        optionId: target.optionId || null,
        quantity,
        unitPriceMinor: target.unitPriceMinor,
        nameSnapshot: String(target.component.nameSnapshot ?? ""),
      });
    }
  }
  return { chosen, fullSelectionPriceMinor };
}

function declinedPayment(visit, auth, data, accountId, selections) {
  if (accountId) {
    const account = visit.accounts.find((entry) => entry.id === accountId);
    if (!account || account.status !== "RESERVED") fail("failed-precondition", "The item account is not waiting for payment.");
    if (account.participantAuthUid !== auth.uid) fail("permission-denied", "This guest did not create the account.");
    const billAmountMinor = Number(account.billAmountMinor ?? 0);
    if (money(data?.billAmountMinor, "billAmountMinor") !== billAmountMinor) {
      fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
    }
    if (!asArray(account.lines).length) assertPayable(visit);
    return { billAmountMinor, targets: paymentFailureTargets(visit.orders, asArray(account.lines)) };
  }
  const preview = { ...visit, orders: visit.orders.map(order => ({ ...order, lines: structuredClone(order.lines) })) };
  if (selections.length) {
    const priced = claimSelection(preview, selections, "quantityPaid");
    const billAmountMinor = Math.min(priced.fullSelectionPriceMinor, Number(visit.session.sharedPayableMinor ?? 0));
    if (billAmountMinor <= 0 || money(data?.billAmountMinor, "billAmountMinor") !== billAmountMinor) {
      fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
    }
    return { billAmountMinor, targets: paymentFailureTargets(visit.orders, priced.chosen) };
  }
  const billAmountMinor = money(data?.billAmountMinor, "billAmountMinor");
  if (billAmountMinor <= 0 || billAmountMinor !== Number(visit.session.sharedPayableMinor ?? 0)) {
    fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
  }
  const { chosen } = claimSelection(preview, openRemainderSelections(preview), "quantityPaid");
  return { billAmountMinor, targets: paymentFailureTargets(visit.orders, chosen) };
}

async function flagHostedRecovery(db, accountId, account) {
  const accountRef = db.collection("itemPaymentAccounts").doc(accountId);
  const sessionRef = db.collection("tableSessions").doc(account.tableSessionId);
  const failureRef = incidentRef(db, account.tableSessionId, account.participantAuthUid);
  await db.runTransaction(async tx => {
    const [reservation, session, failure, participant] = await Promise.all([
      tx.get(accountRef), tx.get(sessionRef), tx.get(failureRef),
      tx.get(sessionRef.collection("participants").doc(account.participantAuthUid)),
    ]);
    if (reservation.data()?.status !== "RESERVED" || session.data()?.status !== "OPEN"
      || (failure.data()?.status === "OPEN" && failure.data()?.accountId === accountId)) return;
    writeOpenPaymentFailure(tx, db, failure.data(), {
      restaurantId: account.restaurantId, branchId: account.branchId,
      tableSessionId: account.tableSessionId, tableLabel: session.data().tableLabel,
      guestName: participant.data()?.displayName,
      participantAuthUid: account.participantAuthUid, accountId,
      billAmountMinor: account.billAmountMinor, outstandingMinor: session.data().outstandingMinor,
      reason: "PAYPLUS_RECONCILIATION",
    });
  });
}

async function disableHostedLink(page, api) {
  const current = (await page.get()).data();
  if (current?.state !== "OPEN" || current.disableAcknowledgedAt) return;
  try {
    await api.disable(current.uid);
    await page.update({ disableAcknowledgedAt: FieldValue.serverTimestamp() });
  } catch {
    // A failed or ambiguous provider reply must leave the reservation locked.
  }
}

export async function hostedCheckout(db, auth, data, api = payplusClient()) {
  guestOnly(auth);
  assertNoCardSecrets(data);
  const { sessionId, billAmountMinor, selections, idempotencyKey } = data;
  if (data.cancelLink === true && !data.accountId) fail("invalid-argument", "A reserved payment is required.");
  const accountId = data.accountId || (await createItemPaymentAccount(db, auth,
    { sessionId, billAmountMinor, selections, idempotencyKey }, true)).accountId;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(accountId)) fail("invalid-argument", "Invalid account.");
  const ref = db.collection("itemPaymentAccounts").doc(accountId);
  const account = (await ref.get()).data();
  if (!account || account.providerId !== "payplus" || !payplusEnabled(account.restaurantId)
    || account.participantAuthUid !== auth.uid || account.tableSessionId !== sessionId || account.billAmountMinor !== billAmountMinor)
    fail("permission-denied", "Invalid payment account.");
  if ((account.payplusMode ?? "sandbox") !== payplusEnvironment()) fail("failed-precondition", "Payment environment changed. Contact your manager.");
  if (account.status === "PAID") return { paid: true };
  if (account.status === "CANCELLED") return { released: true };
  if (account.status !== "RESERVED") fail("failed-precondition", "Account is not reserved.");
  const page = db.collection("payplusPages").doc(accountId);
  const cancelling = data.cancelLink === true;
  const claim = await db.runTransaction(async tx => {
    const [reservation, existing] = await Promise.all([tx.get(ref), tx.get(page)]);
    const current = reservation.data();
    if (current?.status === "PAID" || current?.status === "CANCELLED") return { state: current.status };
    if (current?.status !== "RESERVED") fail("failed-precondition", "Account is not reserved.");
    if (cancelling || current.payplusCancelRequested) {
      if (!existing.exists && current.payplusGenerationStarted === false) {
        // Only a positively identified, unsubmitted reservation is safe to release.
        await releaseReservedAccount(tx, db, ref, current, auth.uid, "GUEST");
        return { state: "CANCELLED" };
      }
      if (!current.payplusCancelRequested) {
        tx.update(ref, { payplusCancelRequested: true, updatedAt: FieldValue.serverTimestamp() });
      }
    }
    if (existing.exists) return existing.data();
    if (current.payplusGenerationStarted !== false) {
      // A missing page on an older or interrupted account is not proof of non-payment.
      return { state: "UNKNOWN" };
    }
    const restaurant = (await tx.get(db.collection("restaurants").doc(current.restaurantId))).data();
    if (!payplusRestaurantEnabled(current.restaurantId, restaurant)) {
      await releaseReservedAccount(tx, db, ref, current, auth.uid, "GUEST");
      return { state: "CANCELLED" };
    }
    tx.update(ref, { payplusGenerationStarted: true, updatedAt: FieldValue.serverTimestamp() });
    tx.create(page, {
      restaurantId: current.restaurantId, branchId: current.branchId,
      state: "CREATING", createdAt: FieldValue.serverTimestamp(),
    });
    return null;
  });
  if (claim?.state === "CANCELLED") return { released: true };
  if (claim?.state === "PAID") return { paid: true };
  if (claim?.state === "UNKNOWN") {
    await flagHostedRecovery(db, accountId, account);
    return { pending: true, ...((cancelling || account.payplusCancelRequested) && { cancelPending: true }) };
  }
  if (cancelling) {
    await disableHostedLink(page, api);
    await flagHostedRecovery(db, accountId, account);
  }
  if (!claim) {
    let link;
    try {
      link = await api.generate(accountId, billAmountMinor, data.returnPath);
    } catch (error) {
      await flagHostedRecovery(db, accountId, account);
      throw error;
    }
    await db.runTransaction(async tx => {
      const current = await tx.get(page);
      if (current.data()?.state === "CREATING") tx.update(page, { uid: link.uid, state: "OPEN" });
      else if (current.data()?.uid !== link.uid) fail("failed-precondition", "PayPlus link changed.");
    });
    const current = (await ref.get()).data();
    if (current?.payplusCancelRequested) {
      await disableHostedLink(page, api);
      return { pending: true, cancelPending: true };
    }
    if (current?.status === "PAID") return { paid: true };
    return { url: link.url };
  }
  if (!["OPEN", "CREATING"].includes(claim.state)) fail("unavailable", "Payment link is pending reconciliation.");
  let verified;
  try {
    verified = await api.verify(accountId, claim.state === "OPEN" ? claim.uid : null, billAmountMinor);
  } catch (error) {
    if (!cancelling && !account.payplusCancelRequested) throw error;
    return { pending: true, cancelPending: true };
  }
  if (claim.state === "CREATING") {
    // An ambiguous creation may only be recovered from authenticated provider evidence.
    if (!verified?.requestUid) {
      await flagHostedRecovery(db, accountId, account);
      return { pending: true, ...((cancelling || account.payplusCancelRequested) && { cancelPending: true }) };
    }
    await db.runTransaction(async tx => {
      const current = (await tx.get(page)).data();
      if (current?.state === "CREATING") tx.update(page, { uid: verified.requestUid, state: "OPEN" });
      else if (current?.uid !== verified.requestUid) fail("failed-precondition", "PayPlus request changed.");
    });
  }
  if (!verified) {
    const current = (await ref.get()).data();
    if (current?.status === "PAID") return { paid: true };
    if (current?.payplusCancelRequested) {
      await disableHostedLink(page, api);
      return { pending: true, cancelPending: true };
    }
    return data.resumeLink === true
      ? { pending: true, url: payplusLinkOrigin(account.payplusMode ?? "sandbox") + "/" + claim.uid }
      : { pending: true };
  }
  await completeGuestCheckout(db, auth, { sessionId, accountId, billAmountMinor, idempotencyKey: "payplus_" + accountId }, verified);
  return { paid: true };
}

// Only the server looks up account ownership and requests provider evidence.
export async function reconcilePayplus(db, api) {
  if (!payplusEnabled(process.env.PAYPLUS_RESTAURANT_ID)) return;
  const pages = await db.collection("payplusPages").where("state", "in", ["OPEN", "CREATING"]).get();
  for (const page of pages.docs) {
    const account = (await db.collection("itemPaymentAccounts").doc(page.id).get()).data();
    if (!account || !payplusEnabled(account.restaurantId) || account.status !== "RESERVED") continue;
    try {
      const result = await hostedCheckout(db, { uid: account.participantAuthUid }, {
        accountId: page.id, sessionId: account.tableSessionId, billAmountMinor: account.billAmountMinor,
      }, api);
      if (result.pending && Date.now() - (page.data().createdAt?.toMillis?.() ?? 0) >= 30 * 60_000)
        await flagHostedRecovery(db, page.id, account);
    } catch {
      await page.ref.update({ lastCheckFailedAt: FieldValue.serverTimestamp() });
      if (Date.now() - (page.data().createdAt?.toMillis?.() ?? 0) >= 30 * 60_000)
        await flagHostedRecovery(db, page.id, account);
    }
  }
}

export async function completeGuestCheckout(db, auth, data, verified = null) {
  guestOnly(auth);
  if (data?.method != null && data.method !== "DEMO_CARD") fail("invalid-argument", "Only Demo Card is supported here.");
  assertNoCardSecrets(data);
  if (money(data?.tipAmountMinor ?? 0, "tipAmountMinor") !== 0) fail("invalid-argument", "Tips are not supported in GAIA.");
  if (!verified) assertDemoCheckoutAllowed();
  const sessionId = String(data?.sessionId ?? "").trim();
  const key = String(data?.idempotencyKey ?? "").trim();
  const accountId = String(data?.accountId ?? "").trim();
  const selections = asArray(data?.selections);
  const attempt = verified ? {} : parseDemoAttempt(data);
  if (!sessionId || !KEY.test(key)) fail("invalid-argument", "A session, key, and card ending are required.");
  if (accountId && selections.length) fail("invalid-argument", "Pay either selected items or a saved bill.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const idemRef = sessionRef.collection("idempotency").doc(key);
  const settled = await db.runTransaction(async (tx) => {
    const [participantSnap, idemSnap, incidentSnap] = await Promise.all([
      tx.get(sessionRef.collection("participants").doc(auth.uid)),
      tx.get(idemRef),
      tx.get(incidentRef(db, sessionId, auth.uid)),
    ]);
    const prior = idempotent(idemSnap, auth.uid, attempt.declined ? "demoDeclined" : "paymentId");
    if (prior?.demoDeclined) return { failed: true };
    if (prior?.paymentId) {
      if (verified) {
        const payment = await tx.get(db.collection("payments").doc(prior.paymentId));
        const row = payment.data();
        if (row?.providerId !== "payplus" || row.providerReference !== verified.providerReference
          || row.itemPaymentAccountId !== accountId || row.billAmountMinor !== data.billAmountMinor
          || row.tableSessionId !== sessionId || row.participantAuthUid !== auth.uid)
          fail("failed-precondition", "Conflicting payment reference.");
        const receipt = await tx.get(db.collection("payplusReceipts").doc(verified.providerReference));
        if (receipt.data()?.accountId !== accountId || receipt.data()?.paymentId !== prior.paymentId)
          fail("failed-precondition", "Conflicting PayPlus receipt.");
        if (verified.approvalNumber && !receipt.data().approvalNumber)
          tx.update(receipt.ref, { approvalNumber: verified.approvalNumber });
      }
      return { paymentId: prior.paymentId, billAmountMinor: prior.billAmountMinor, outstandingMinor: prior.outstandingMinor ?? null, alreadyRecorded: true };
    }
    if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
    const visit = await loadVisit(tx, db, sessionId);
    const failureRows = await loadSessionPaymentFailures(tx, db, sessionId);
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    visit.session.id = sessionId;
    const restaurantSnap = await tx.get(db.collection("restaurants").doc(visit.session.restaurantId));
    const provider = resolvePaymentProvider(restaurantSnap.exists ? restaurantSnap.data().paymentProviderId : undefined);
    if (verified) {
      const page = db.collection("payplusPages").doc(accountId);
      const receipt = db.collection("payplusReceipts").doc(verified.providerReference);
      const [state, used] = await Promise.all([tx.get(page), tx.get(receipt)]);
      const hostedAccount = visit.accounts.find(a => a.id === accountId && a.providerId === "payplus");
      if (!hostedAccount || (hostedAccount.payplusMode ?? "sandbox") !== payplusEnvironment()
        || (verified.mode && verified.mode !== payplusEnvironment())) fail("failed-precondition", "Payment environment mismatch.");
      if (!payplusEnabled(visit.session.restaurantId) || state.data()?.state !== "OPEN" || used.exists
        || (verified.requestUid && state.data()?.uid !== verified.requestUid)
        || !visit.accounts.some(a => a.id === accountId && a.providerId === "payplus"))
        fail("failed-precondition", "Payment already handled or unavailable.");
    } else if (provider.checkout !== "demo_card" || String(data?.providerId ?? "") !== "demo") {
      fail("failed-precondition", "This restaurant is not using the demo card checkout.");
    }
    if (attempt.declined) {
      const { billAmountMinor, targets } = declinedPayment(visit, auth, data, accountId, selections);
      const guestName = String(participantSnap.data().displayName ?? "").trim();
      writeOpenPaymentFailure(tx, db, incidentSnap.exists ? incidentSnap.data() : null, {
        restaurantId: visit.session.restaurantId,
        branchId: visit.session.branchId,
        tableSessionId: sessionId,
        tableLabel: String(visit.session.tableLabel ?? visit.tableSnap.data()?.label ?? ""),
        participantAuthUid: auth.uid,
        guestName,
        accountId: accountId || null,
        targets,
        billAmountMinor,
        outstandingMinor: Number(visit.session.outstandingMinor ?? 0),
      });
      audit(tx, db, {
        restaurantId: visit.session.restaurantId,
        branchId: visit.session.branchId,
        actorId: auth.uid,
        role: "GUEST",
        action: "PAYMENT_FAILED",
        detail: { sessionId, accountId: accountId || null, billAmountMinor, method: "DEMO_CARD", simulated: true },
      });
      tx.create(idemRef, { authUid: auth.uid, demoDeclined: true, createdAt: FieldValue.serverTimestamp() });
      return {
        failed: true,
        billAmountMinor,
        outstandingMinor: Number(visit.session.outstandingMinor ?? 0),
        reservedMinor: Number(visit.session.reservedMinor ?? 0),
      };
    }
    let billAmountMinor = 0;
    let reservedMinor = Number(visit.session.reservedMinor ?? 0);
    let paidMinor = Number(visit.session.paidMinor ?? 0);
    let paidAccountId = accountId || null;
    let coverage = [];
    if (accountId) {
      const account = visit.accounts.find((entry) => entry.id === accountId);
      if (!account || account.status !== "RESERVED") fail("failed-precondition", "The item account is not waiting for payment.");
      if (!verified && account.providerId === "payplus") fail("failed-precondition", "PayPlus verification required.");
      if (account.participantAuthUid !== auth.uid) fail("permission-denied", "This guest did not create the account.");
      const linkedIntentRef = await openLinkedIntentRef(tx, db, account);
      billAmountMinor = Number(account.billAmountMinor ?? 0);
      if (money(data?.billAmountMinor, "billAmountMinor") !== billAmountMinor) {
        fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
      }
      coverage = asArray(account.lines);
      if (!coverage.length) assertPayable(visit);
      for (const selected of coverage) moveAllocation(visit, selected, "RESERVED", "PAID");
      reservedMinor -= billAmountMinor;
      paidMinor += billAmountMinor;
      tx.update(account.ref, { status: "PAID", updatedAt: FieldValue.serverTimestamp() });
      if (linkedIntentRef) tx.update(linkedIntentRef, { status: "RECORDED", updatedAt: FieldValue.serverTimestamp() });
      for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
    } else if (selections.length) {
      const priced = claimSelection(visit, selections, "quantityPaid");
      coverage = priced.chosen;
      const sharedPayableMinor = Number(visit.session.sharedPayableMinor ?? 0);
      billAmountMinor = Math.min(priced.fullSelectionPriceMinor, sharedPayableMinor);
      if (billAmountMinor <= 0 || money(data?.billAmountMinor, "billAmountMinor") !== billAmountMinor) {
        fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
      }
      paidMinor += billAmountMinor;
      const accountRef = db.collection("itemPaymentAccounts").doc();
      paidAccountId = accountRef.id;
      tx.set(accountRef, {
        restaurantId: visit.session.restaurantId,
        branchId: visit.session.branchId,
        tableSessionId: sessionId,
        tableId: visit.session.tableId,
        participantAuthUid: auth.uid,
        status: "PAID",
        fullSelectionPriceMinor: priced.fullSelectionPriceMinor,
        billAmountMinor,
        lines: priced.chosen,
        providerId: "demo",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
    } else {
      billAmountMinor = money(data?.billAmountMinor, "billAmountMinor");
      if (billAmountMinor <= 0 || billAmountMinor !== Number(visit.session.sharedPayableMinor ?? 0)) {
        fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
      }
      coverage = settleRemainder(tx, visit, billAmountMinor);
      paidMinor += billAmountMinor;
    }
    const charge = verified ?? approveDemoCharge({ last4: attempt.last4 || "4242", amountMinor: billAmountMinor });
    const projection = projectSession(
      nonCancelled(visit.orders),
      visit.branch.serviceCharge,
      paidMinor,
      reservedMinor,
      Number(visit.session.tipTotalMinor ?? 0),
      Number(visit.session.paymentsWithTipsCount ?? 0),
      activeTaskCount(visit.tasks),
    );
    const paymentRef = writePayment(tx, db, {
      session: visit.session,
      billAmountMinor,
      tipAmountMinor: 0,
      method: verified ? "PAYPLUS_CARD" : "DEMO_CARD",
      staffUid: null,
      participantAuthUid: auth.uid,
      initiatedBy: "GUEST",
      allocation: paidAccountId ? "ITEM_ACCOUNT" : "SHARED",
      accountId: paidAccountId,
      recordingSource: verified ? (payplusEnvironment() === "production" ? "PAYPLUS_LIVE" : "PAYPLUS_SANDBOX") : "DEMO_PROVIDER",
      providerId: charge.providerId,
      providerReference: charge.providerReference,
      cardLast4: attempt.last4,
      coverage,
    });
    if (verified) {
      tx.update(db.collection("payplusPages").doc(accountId), { state: "PAID" });
      tx.create(db.collection("payplusReceipts").doc(charge.providerReference), {
        accountId, paymentId: paymentRef.id, restaurantId: visit.session.restaurantId, branchId: visit.session.branchId,
        tableSessionId: sessionId, billAmountMinor, createdAt: FieldValue.serverTimestamp(),
        ...(charge.approvalNumber ? { approvalNumber: charge.approvalNumber } : {}),
      });
    }
    tx.set(sessionRef, { ...projection, lastPaymentId: paymentRef.id, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    finishSettledVisit(tx, db, visit, projection, auth.uid, "GUEST", paidAccountId);
    resolvePaymentFailures(tx, failureRows, { visit, accountId: paidAccountId, all: projection.outstandingMinor === 0 });
    audit(tx, db, {
      restaurantId: visit.session.restaurantId,
      branchId: visit.session.branchId,
      actorId: auth.uid,
      role: "GUEST",
      action: "PAYMENT_RECORDED",
      detail: { paymentId: paymentRef.id, billAmountMinor, method: verified ? "PAYPLUS_CARD" : "DEMO_CARD", providerId: charge.providerId },
    });
    tx.set(idemRef, {
      authUid: auth.uid,
      paymentId: paymentRef.id,
      billAmountMinor,
      outstandingMinor: projection.outstandingMinor,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { paymentId: paymentRef.id, outstandingMinor: projection.outstandingMinor, billAmountMinor, alreadyRecorded: false };
  });
  await touchGuestTableView(db, sessionId);
  if (settled.failed) fail("failed-precondition", "Simulated payment declined. Retry Demo Card or choose another enabled method.");
  return settled;
}

export async function cancelItemPaymentAccount(db, actor, data) {
  const accountId = String(data?.accountId ?? "").trim();
  if (!accountId) fail("invalid-argument", "accountId is required.");
  const guest = Boolean(actor.auth?.uid && actor.auth.token?.firebase?.sign_in_provider === "anonymous");
  const profile = guest ? null : await profileOf(db, actor.uid);
  const accountRef = db.collection("itemPaymentAccounts").doc(accountId);
  return db.runTransaction(async (tx) => {
    const accountSnap = await tx.get(accountRef);
    if (!accountSnap.exists) fail("not-found", "Item account was not found.");
    const account = accountSnap.data();
    if (account.providerId === "payplus") fail("failed-precondition", "Verify provider status before releasing the payment.");
    if (account.status !== "RESERVED") fail("failed-precondition", "Only an unpaid account can be cancelled.");
    let role = "GUEST";
    let actorId = actor.auth?.uid ?? "";
    if (guest) {
      if (account.participantAuthUid !== actor.auth.uid) fail("permission-denied", "This guest did not create the account.");
    } else if (!profile || !isFloor(profile, account.restaurantId, account.branchId)) {
      fail("permission-denied", "Caller cannot cancel this account.");
    } else {
      role = staffProfileFor(profile, account.restaurantId).role;
      actorId = actor.uid;
    }
    return releaseReservedAccount(tx, db, accountRef, account, actorId, role, profile?.displayName ?? null);
  });
}

async function releaseReservedAccount(tx, db, accountRef, account, actorId, role, actorName = null) {
    const accountId = accountRef.id;
    const guest = role === "GUEST";
    const visit = await loadVisit(tx, db, account.tableSessionId);
    if (visit.session.status !== "OPEN" && guest) fail("failed-precondition", "This table session is not open.");
    let linkedIntent = null;
    if (account.intentId) {
      const intentSnap = await tx.get(db.collection("paymentIntents").doc(String(account.intentId)));
      if (intentSnap.exists && intentSnap.data().status === "OPEN" && intentSnap.data().accountId === accountId) linkedIntent = intentSnap.ref;
    }
    for (const selected of asArray(account.lines)) moveAllocation(visit, selected, "RESERVED", "OPEN");
    for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
    tx.update(accountRef, { status: "CANCELLED", updatedAt: FieldValue.serverTimestamp() });
    if (linkedIntent) tx.update(linkedIntent, { status: "CANCELLED", updatedAt: FieldValue.serverTimestamp() });
    applyProjection(
      tx,
      visit.sessionRef,
      visit.orders,
      visit.branch,
      visit.session,
      Number(visit.session.paidMinor ?? 0),
      Number(visit.session.reservedMinor ?? 0) - Number(account.billAmountMinor ?? 0),
      activeTaskCount(visit.tasks),
    );
    audit(tx, db, {
      restaurantId: account.restaurantId,
      branchId: account.branchId,
      actorId,
      actorName,
      role,
      action: "ITEM_PAYMENT_ACCOUNT_CANCELLED",
      detail: {
        accountId,
        quantities: asArray(account.lines).map((line) => ({ orderId: line.orderId, lineId: line.lineId, quantity: line.quantity })),
      },
    });
    return { accountId, status: "CANCELLED" };
}

export async function cancelGuestPaymentRequest(db, actor, data) {
  const intentId = String(data?.intentId ?? "").trim();
  if (!intentId) fail("invalid-argument", "intentId is required.");
  const guest = Boolean(actor.auth?.uid && actor.auth.token?.firebase?.sign_in_provider === "anonymous");
  const profile = guest ? null : await profileOf(db, actor.uid);
  const intentRef = db.collection("paymentIntents").doc(intentId);
  return db.runTransaction(async (tx) => {
    const intentSnap = await tx.get(intentRef);
    if (!intentSnap.exists) fail("not-found", "The payment request was not found.");
    const intent = intentSnap.data();
    if (intent.status !== "OPEN") fail("failed-precondition", "The payment request is no longer open.");
    let role = "GUEST";
    let actorId = actor.auth?.uid ?? "";
    if (guest) {
      if (intent.participantAuthUid !== actor.auth.uid) fail("permission-denied", "This guest did not request the cash.");
    } else if (!profile || !isFloor(profile, intent.restaurantId, intent.branchId)) {
      fail("permission-denied", "Caller cannot cancel this payment request.");
    } else {
      role = staffProfileFor(profile, intent.restaurantId).role;
      actorId = actor.uid;
    }
    const visit = await loadVisit(tx, db, intent.tableSessionId);
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    let reservedMinor = Number(visit.session.reservedMinor ?? 0);
    if (intent.accountId) {
      const account = visit.accounts.find((entry) => entry.id === intent.accountId);
      if (account && account.status === "RESERVED") {
        for (const selected of asArray(account.lines)) moveAllocation(visit, selected, "RESERVED", "OPEN");
        for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
        reservedMinor -= Number(account.billAmountMinor ?? 0);
        tx.update(account.ref, { status: "CANCELLED", updatedAt: FieldValue.serverTimestamp() });
      }
    } else {
      reservedMinor -= Number(intent.holdMinor ?? 0);
    }
    tx.update(intentRef, { status: "CANCELLED", updatedAt: FieldValue.serverTimestamp() });
    applyProjection(
      tx,
      visit.sessionRef,
      visit.orders,
      visit.branch,
      visit.session,
      Number(visit.session.paidMinor ?? 0),
      Math.max(0, reservedMinor),
      activeTaskCount(visit.tasks),
    );
    audit(tx, db, {
      restaurantId: intent.restaurantId,
      branchId: intent.branchId,
      actorId,
      actorName: profile?.displayName ?? null,
      role,
      action: "GUEST_PAYMENT_REQUEST_CANCELLED",
      detail: { intentId },
    });
    return { intentId, status: "CANCELLED" };
  });
}

export async function closeItemPaymentAccount(db, uid, data) {
  const accountId = String(data?.accountId ?? "").trim();
  const profile = await profileOf(db, uid);
  const accountRef = db.collection("itemPaymentAccounts").doc(accountId);
  return db.runTransaction(async (tx) => {
    const accountSnap = await tx.get(accountRef);
    if (!accountSnap.exists || accountSnap.data().status !== "PAID") fail("failed-precondition", "Only a paid account can be closed.");
    const account = accountSnap.data();
    if (!isFloor(profile, account.restaurantId, account.branchId)) fail("permission-denied", "Caller cannot close this account.");
    const sessionSnap = await tx.get(db.collection("tableSessions").doc(account.tableSessionId));
    if (!sessionSnap.exists) fail("failed-precondition", "This table session was not found.");
    if (sessionSnap.data().status === "OPEN") {
      const payments = await tx.get(db.collection("payments").where("tableSessionId", "==", account.tableSessionId));
      if (recordedPayments(payments, account.tableSessionId, sessionSnap.data())
        .some(payment => payment.method === "CASH" && payment.itemPaymentAccountId === accountId)) {
        fail("failed-precondition", "Cash accounts must remain reversible while the visit is open.");
      }
    }
    tx.update(accountRef, { status: "CLOSED", updatedAt: FieldValue.serverTimestamp() });
    audit(tx, db, {
      restaurantId: account.restaurantId,
      branchId: account.branchId,
      actorId: uid,
      actorName: profile.displayName ?? null,
      role: staffProfileFor(profile, account.restaurantId).role,
      action: "ITEM_PAYMENT_ACCOUNT_CLOSED",
      detail: { accountId },
    });
    return { accountId, status: "CLOSED", sessionStatus: sessionSnap.data().status };
  });
}

export async function closeTableSession(db, uid, data) {
  const sessionId = String(data?.sessionId ?? "").trim();
  const mode = String(data?.mode ?? "").trim();
  if (mode === "EXCEPTIONAL") fail("failed-precondition", "A table cannot be closed with a balance. Close each unpaid seat instead.");
  if (mode === "RECOVER_EXCEPTIONAL") return recoverExceptionalClosure(db, uid, data);
  if (!sessionId || mode !== "NORMAL") fail("invalid-argument", "Session and closure mode are required.");
  const callerProfile = await profileOf(db, uid, ["HOSTESS"]);
  return db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const profile = staffProfileFor(callerProfile, visit.session.restaurantId);
    if (visit.session.status === "CLOSED" && visit.session.autoSettled && mode === "NORMAL"
      && (deviceMatches(profile, "HOSTESS", visit.session.restaurantId, visit.session.branchId)
        || isSeatingStaff(profile, visit.session.restaurantId, visit.session.branchId))) {
      return { sessionId, status: "CLOSED", outstandingMinor: 0 };
    }
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (!deviceMatches(profile, "HOSTESS", visit.session.restaurantId, visit.session.branchId) && !isSeatingStaff(profile, visit.session.restaurantId, visit.session.branchId)) {
      fail("permission-denied", "Caller cannot close this table.");
    }
    const outstandingMinor = Number(visit.session.outstandingMinor ?? 0);
    if (visit.tasks.some(isHeld) || visit.accounts.some((account) => account.status === "RESERVED")
      || visit.intents.some((intent) => intent.status === "OPEN") || visit.session.reservedMinor > 0) {
      fail("failed-precondition", "Resolve outstanding holds and reservations before closing.");
    }
    if (visit.tasks.some(undecidedRemake)) {
      fail("failed-precondition", "Decide the remake charge before closing.");
    }
    const ordersOpen = visit.orders.some((order) => order.status !== "SERVED" && order.status !== "CANCELLED");
    const tasksOpen = visit.tasks.some((task) => task.status === "PENDING" || task.status === "IN_PROGRESS" || task.status === "READY");
    const reserved = visit.accounts.some((account) => account.status === "RESERVED");
    if (outstandingMinor !== 0) {
      fail("failed-precondition", "An outstanding balance prevents closing this table session.");
    }
    if (ordersOpen || tasksOpen || reserved) {
      fail("failed-precondition", "Open orders prevent closing this table session.");
    }
    const table = visit.tableSnap.data();
    if (!table || !sameVisit(table, visit.session) || table.activeTableSessionId !== sessionId) {
      fail("failed-precondition", "This visit is no longer active at this table.");
    }
    tx.update(visit.sessionRef, {
      status: "CLOSED",
      closureType: mode,
      exceptionalReason: null,
      closedByUid: uid,
      outstandingAtCloseMinor: outstandingMinor,
      closedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(visit.tableSnap.ref, {
      seatingStatus: "NEEDS_CLEARING",
      clearingSessionId: sessionId,
      clearingOutstandingMinor: outstandingMinor,
      activeTableSessionId: null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    audit(tx, db, {
      restaurantId: visit.session.restaurantId,
      branchId: visit.session.branchId,
      actorId: uid,
      actorName: profile.displayName ?? profile.mode ?? null,
      role: profile.role,
      action: "TABLE_SESSION_CLOSED_NORMAL",
      detail: { sessionId, outstandingMinor },
    });
    return { sessionId, status: "CLOSED", outstandingMinor };
  });
}
