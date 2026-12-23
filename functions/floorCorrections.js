import { FieldValue } from "firebase-admin/firestore";
import { orderGrossMinor, projectSession } from "./phoneOrdering.js";
import { isHeld, lineHeld, sharesFor } from "./payments/allocations.js";
import { touchGuestTableView } from "./guestTablePublish.js";
import { TableSessionError } from "./tableSession.js";
import { guestEvent } from "./guestEvent.js";
import { mirrorGuestServiceRequests } from "./guestExperience.js";

const REASON_MAX = 200;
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

function canCorrect(profile, restaurantId, branchId) {
  return isPlatformAdmin(profile)
    || isOwner(profile, restaurantId)
    || (profile.role === "SHIFT_MANAGER" && sameBranch(profile, restaurantId, branchId));
}

function canCloseSeat(profile, restaurantId, branchId) {
  return isPlatformAdmin(profile)
    || (profile.role === "SHIFT_MANAGER" && sameBranch(profile, restaurantId, branchId));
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

function writeProjection(tx, visit) {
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
  return projection;
}

function cancelUnpaid(line, quantity) {
  const take = Math.min(quantity, unpaidUnits(line));
  if (take <= 0) fail("failed-precondition", "No unpaid quantity remains on this item.");
  line.quantityCancelled = Number(line.quantityCancelled ?? 0) + take;
  for (const modifier of asArray(line.modifiers)) {
    modifier.quantityCancelled = Number(modifier.quantityCancelled ?? 0) + take;
  }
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
  const profile = await staffProfile(db, uid);
  const result = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const { restaurantId, branchId } = visit.session;
    if (!canCorrect(profile, restaurantId, branchId)) fail("permission-denied", "Only a shift manager or owner can change a sent item.");
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const order = visit.orders.find((entry) => entry.id === orderId);
    const line = order && componentOf(order, lineId);
    if (!order || !line) fail("not-found", "The order item was not found.");
    if (lineHeld(visit.tasks, orderId, lineId)) fail("failed-precondition", "Held items cannot be edited, voided or comped.");
    if (lockedMoney(line)) fail("failed-precondition", "Reserved or paid quantity cannot be changed.");
    const before = lineAmount(line);
    if (action === "EDIT") {
      if (data.notes != null) line.notes = String(data.notes).trim().slice(0, 240);
      if (data.quantity != null) {
        const next = Number(data.quantity);
        const min = Number(line.quantityReserved ?? 0) + Number(line.quantityPaid ?? 0) + Number(line.quantityCancelled ?? 0);
        if (!Number.isInteger(next) || next < min || next > Number(line.quantity ?? 0)) {
          fail("invalid-argument", "Edited quantity is not valid.");
        }
        const drop = Number(line.quantity ?? 0) - next;
        if (drop > 0) cancelUnpaid(line, drop);
        for (const task of visit.tasks) {
          if (task.orderId !== orderId || task.remake) continue;
          const componentId = String(task.orderComponentId ?? "");
          if (componentId !== lineId && !componentId.startsWith(`${lineId}:`)) continue;
          tx.update(task.ref, {
            quantity: componentId === lineId ? next - Number(line.quantityCancelled ?? 0) : task.quantity,
            notes: line.notes ?? task.notes ?? "",
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      } else {
        for (const task of visit.tasks) {
          if (task.orderId === orderId && String(task.orderComponentId ?? "") === lineId) {
            tx.update(task.ref, { notes: line.notes ?? "", updatedAt: FieldValue.serverTimestamp() });
          }
        }
      }
    } else if (action === "VOID") {
      const qty = data.quantity == null ? unpaidUnits(line) : Number(data.quantity);
      if (!Number.isInteger(qty) || qty <= 0) fail("invalid-argument", "Void quantity is not valid.");
      cancelUnpaid(line, qty);
      if (unpaidUnits(line) === 0 && remainingUnits(line) === Number(line.quantityPaid ?? 0) + Number(line.quantityReserved ?? 0)) {
        cancelOpenTasks(tx, visit, orderId, lineId);
      }
    } else {
      line.comped = true;
      cancelUnpaid(line, unpaidUnits(line));
    }
    const impactMinor = lineAmount(line) - before;
    tx.update(order.ref, { lines: order.lines, subtotalMinor: orderGrossMinor(order), updatedAt: FieldValue.serverTimestamp() });
    refreshOrderStatus(tx, order, visit.tasks);
    writeProjection(tx, visit);
    const auditAction = action === "COMP" ? "ORDER_LINE_COMPED" : action === "VOID" ? "ORDER_LINE_VOIDED" : "ORDER_ADJUSTED";
    audit(tx, db, {
      restaurantId, branchId, actorId: uid, role: profile.role, actorName: profile.displayName ?? null,
      action: auditAction,
      detail: {
        sessionId, orderId, lineId, reason, nameSnapshot: line.nameSnapshot ?? null,
        cancelledAmountMinor: Math.abs(Math.min(0, impactMinor)), impactMinor, quantity: Number(line.quantity ?? 0),
      },
    });
    return { ok: true, action, impactMinor };
  });
  await touchGuestTableView(db, sessionId);
  return result;
}

function remakeTasks(visit, order, line, remakeId, reason) {
  const source = originalTask(visit, order.id, line.lineId);
  const held = source && (source.status === "HELD" || source.approvalPending);
  const copies = visit.tasks.filter((task) => task.orderId === order.id && !task.remake
    && (task.orderComponentId === line.lineId || String(task.orderComponentId).startsWith(`${line.lineId}:`)));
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
    allergyFlag: task.allergyFlag === true,
    guestAllergens: asArray(task.guestAllergens),
    guestDisplayName: task.guestDisplayName ?? order.participantDisplayName ?? null,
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
  const profile = guest ? null : await staffProfile(db, auth?.uid);
  if (guest && (!auth?.uid || auth.uid.includes("/"))) fail("unauthenticated", "Guest authentication is required.");
  const result = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const { restaurantId, branchId } = visit.session;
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
    if (!existing) tx.set(requestRef, {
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
    writeProjection(tx, visit);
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
    audit(tx, db, { restaurantId: scope.restaurantId, branchId: scope.branchId, actorId: uid, role: profile.role,
      action: "COMPLAINT_ACKNOWLEDGED", detail: { sessionId, requestId } });
    return { ok: true };
  });
}

export async function requestRemake(db, uid, data) {
  return requestGuestComplaint(db, { uid }, { ...data, remakeRequested: true, kind: data?.kind ?? "RETURN_DISH" });
}

export async function priceRemake(db, uid, data) {
  const sessionId = requireId(data?.sessionId, "sessionId");
  const remakeId = requireId(data?.remakeId, "remakeId");
  const charge = String(data?.charge ?? "").trim().toUpperCase();
  if (!CHARGE[charge]) fail("invalid-argument", "Charge must be ONCE, TWICE or NONE.");
  const reason = requireReason(data?.reason);
  const profile = await staffProfile(db, uid);
  const result = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const { restaurantId, branchId } = visit.session;
    if (!canCorrect(profile, restaurantId, branchId)) fail("permission-denied", "Only a shift manager or owner can price a remake.");
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const tasks = visit.tasks.filter((task) => task.remakeId === remakeId);
    const primary = tasks.find((task) => task.primaryComponent);
    if (!primary) fail("not-found", "The remake was not found.");
    if (primary.remakeCharge) {
      if (primary.remakeCharge === charge) return { ok: true, remakeId, charge, alreadyPriced: true };
      fail("failed-precondition", "This remake was already priced.");
    }
    const order = visit.orders.find((entry) => entry.id === primary.orderId);
    const lineId = String(primary.orderComponentId ?? "").split(":remake:")[0];
    const line = order && componentOf(order, lineId);
    if (!order || !line) fail("failed-precondition", "The original dish is missing.");
    if (lineHeld(visit.tasks, order.id, lineId)) fail("failed-precondition", "Held items cannot be priced.");
    const dishMinor = lineAmount(line);
    let chargeMinor = 0;
    if (charge === "TWICE") {
      if (lockedMoney(line) && unpaidUnits(line) === 0) {
        // Original already settled: still add a new unpaid remake line.
      }
      const extraId = `remake-${remakeId}`.slice(0, 80);
      if (!componentOf(order, extraId)) {
        const extra = {
          ...line,
          lineId: extraId,
          quantity: remainingUnits(line) || 1,
          quantityCancelled: 0,
          quantityReserved: 0,
          quantityPaid: 0,
          remakeOf: line.lineId,
          writeOffMinor: 0,
        };
        delete extra.shares;
        order.lines.push(extra);
      }
      chargeMinor = dishMinor;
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
    writeProjection(tx, visit);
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

function guestUnpaidMinor(visit, participantId) {
  let unpaid = 0;
  for (const order of visit.orders) {
    if (order.status === "CANCELLED") continue;
    if (order.shared) {
      for (const line of asArray(order.lines)) {
        const shares = line.shares?.length ? line.shares : sharesFor(order, line, visit.participantIds);
        const share = shares.find((row) => row.participantId === participantId);
        if (share?.status === "OPEN") unpaid += Number(share.amountMinor ?? 0);
        if (share?.status === "RESERVED") fail("failed-precondition", "Resolve outstanding holds and reservations before closing.");
      }
      continue;
    }
    if (guestIdOf(order) !== participantId) continue;
    for (const line of asArray(order.lines)) {
      unpaid += [line, ...asArray(line.modifiers)].reduce((sum, item) =>
        sum + Number(item.unitPriceMinor ?? 0) * unpaidUnits(item), 0);
    }
  }
  return unpaid;
}

export async function closeUnpaidSeat(db, uid, data) {
  const sessionId = requireId(data?.sessionId, "sessionId");
  const participantId = requireId(data?.participantId, "participantId");
  const reason = requireReason(data?.reason);
  const profile = await staffProfile(db, uid);
  const result = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const { restaurantId, branchId } = visit.session;
    if (!canCloseSeat(profile, restaurantId, branchId)) fail("permission-denied", "Only a shift manager can close an unpaid seat.");
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const person = visit.participants.find((entry) => entry.id === participantId);
    if (!person) fail("not-found", "That guest is not at this table.");
    if (person.unpaidClosed === true) return { ok: true, participantId, unpaidMinor: Number(person.unpaidMinor ?? 0), alreadyClosed: true };
    if (visit.tasks.some((task) => isHeld(task) && visit.orders.some((order) => order.id === task.orderId && guestIdOf(order) === participantId))) {
      fail("failed-precondition", "Held items cannot be closed with an unpaid seat.");
    }
    if (visit.accounts.some((account) => account.status === "RESERVED" && account.participantAuthUid === participantId)
      || visit.intents.some((intent) => intent.status === "OPEN" && intent.participantAuthUid === participantId)) {
      fail("failed-precondition", "Resolve outstanding holds and reservations before closing.");
    }
    const unpaidMinor = guestUnpaidMinor(visit, participantId);
    if (unpaidMinor <= 0) fail("failed-precondition", "This seat has no unpaid balance.");
    for (const order of visit.orders) {
      if (order.status === "CANCELLED") continue;
      if (order.shared) {
        let touched = false;
        for (const line of asArray(order.lines)) {
          if (!line.shares?.length) line.shares = sharesFor(order, line, visit.participantIds);
          const share = line.shares.find((row) => row.participantId === participantId);
          if (!share || share.status !== "OPEN") continue;
          share.status = "WRITTEN_OFF";
          line.writeOffMinor = Number(line.writeOffMinor ?? 0) + Number(share.amountMinor ?? 0);
          touched = true;
        }
        if (touched) {
          tx.update(order.ref, {
            lines: order.lines,
            subtotalMinor: orderGrossMinor(order),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        continue;
      }
      if (guestIdOf(order) !== participantId) continue;
      for (const line of asArray(order.lines)) {
        if (lockedMoney(line)) fail("failed-precondition", "Reserved or paid quantity cannot be closed.");
        if (unpaidUnits(line) > 0) cancelUnpaid(line, unpaidUnits(line));
      }
      tx.update(order.ref, { lines: order.lines, subtotalMinor: orderGrossMinor(order), updatedAt: FieldValue.serverTimestamp() });
      refreshOrderStatus(tx, order, visit.tasks);
    }
    tx.update(person.ref, { unpaidClosed: true, unpaidMinor, unpaidReason: reason, unpaidClosedAt: FieldValue.serverTimestamp() });
    writeProjection(tx, visit);
    audit(tx, db, {
      restaurantId, branchId, actorId: uid, role: profile.role, actorName: profile.displayName ?? null,
      action: "UNPAID_SEAT_CLOSED",
      detail: {
        sessionId, participantId, guestName: person.displayName ?? null, reason, unpaidMinor,
      },
    });
    return { ok: true, participantId, unpaidMinor, alreadyClosed: false };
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
