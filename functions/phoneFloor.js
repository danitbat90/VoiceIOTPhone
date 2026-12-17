import { activeDevice, deviceMatches } from "./stationDevices.js";
import { courseOf, guestCourseTasks } from "./drinkTiming.js";
import { FieldValue } from "firebase-admin/firestore";
import { assertStaffOrderRole, orderGrossMinor, projectSession } from "./phoneOrdering.js";
import { approveDemoCharge, assertNoCardSecrets, resolvePaymentProvider } from "./payments/providers.js";
import { touchGuestTableView } from "./guestTablePublish.js";
import { mirrorGuestServiceRequests } from "./guestExperience.js";
import { TableSessionError } from "./tableSession.js";

const KEY = /^[A-Za-z0-9_-]{16,80}$/;
const METHODS = new Set(["CASH", "EXTERNAL_CARD_TERMINAL"]);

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
  if (snap.data()?.active === true) return snap.data();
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

function isFloor(profile, restaurantId, branchId) {
  return isPlatformAdmin(profile)
    || isOwner(profile, restaurantId)
    || ((profile.role === "SHIFT_MANAGER" || profile.role === "WAITER") && sameBranch(profile, restaurantId, branchId));
}

function isSeatingStaff(profile, restaurantId, branchId) {
  return isFloor(profile, restaurantId, branchId)
    || (profile.role === "HOSTESS" && sameBranch(profile, restaurantId, branchId));
}

function isCook(profile, restaurantId, branchId) {
  return isPlatformAdmin(profile)
    || isOwner(profile, restaurantId)
    || ((profile.role === "SHIFT_MANAGER" || profile.role === "KITCHEN_EMPLOYEE") && sameBranch(profile, restaurantId, branchId));
}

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

function writeSettledLines(tx, orders) {
  for (const order of settleUnreservedQuantities(orders)) {
    tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
  }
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

function eachComponent(order, visit) {
  for (const line of asArray(order.lines)) {
    visit(line);
    for (const modifier of asArray(line.modifiers)) visit(modifier);
  }
}

function applyProjection(tx, sessionRef, orders, branch, session, paidMinor, reservedMinor, activeTaskCount) {
  const projection = projectSession(
    nonCancelled(orders),
    branch.serviceCharge,
    paidMinor,
    reservedMinor,
    Number(session.tipTotalMinor ?? 0),
    Number(session.paymentsWithTipsCount ?? 0),
    activeTaskCount,
  );
  tx.set(sessionRef, { ...projection, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return projection;
}

async function loadVisit(tx, db, sessionId) {
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const sessionSnap = await tx.get(sessionRef);
  if (!sessionSnap.exists) fail("failed-precondition", "This table session is not open.");
  const session = sessionSnap.data();
  const [ordersSnap, tasksSnap, accountsSnap, branchSnap] = await Promise.all([
    tx.get(db.collection("orders").where("tableSessionId", "==", sessionId)),
    tx.get(db.collection("preparationTasks").where("tableSessionId", "==", sessionId)),
    tx.get(db.collection("itemPaymentAccounts").where("tableSessionId", "==", sessionId)),
    tx.get(db.collection("branches").doc(session.branchId)),
  ]);
  const orders = ordersSnap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() })).filter((order) => sameVisit(order, session));
  const tasks = tasksSnap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() })).filter((task) => sameVisit(task, session));
  const accounts = accountsSnap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() })).filter((account) => sameVisit(account, session));
  if (!branchSnap.exists || branchSnap.data().restaurantId !== session.restaurantId) {
    fail("failed-precondition", "The table hierarchy is inconsistent.");
  }
  return { sessionRef, session, orders, tasks, accounts, branch: branchSnap.data() };
}

function activeTaskCount(tasks) {
  return tasks.filter((task) => task.status === "HELD" || task.status === "PENDING" || task.status === "IN_PROGRESS" || task.status === "READY").length;
}

/** Attention already stored on held tasks and open cash requests. Remake, complaints, and lateness are not inferred. */
export function floorAlerts(tasks, cashOpen) {
  const alerts = new Set();
  for (const task of tasks) {
    if (task?.primaryComponent !== true || task?.approvalPending !== true) continue;
    if (task.allergyFlag === true) alerts.add("allergy");
    if (task.alcoholApproval === true) alerts.add("alcohol");
    if (task.quantityApproval === true) alerts.add("quantity");
  }
  if (cashOpen) alerts.add("cash");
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
      status: doc.data().status === "PAUSED" ? "PAUSED" : "ACTIVE",
    })).sort((left, right) => left.name.localeCompare(right.name)),
  };
}

export async function advancePreparationTask(db, uid, data) {
  const taskId = String(data?.taskId ?? "").trim();
  const status = String(data?.status ?? "").trim();
  if (!taskId || !["PENDING", "IN_PROGRESS", "READY", "SERVED", "CANCELLED"].includes(status)) {
    fail("invalid-argument", "Task status is not valid.");
  }
  const profile = await profileOf(db, uid, ["KITCHEN", "BAR", "RUNNERS"]);
  const moved = await db.runTransaction(async (tx) => {
    const taskRef = db.collection("preparationTasks").doc(taskId);
    const taskSnap = await tx.get(taskRef);
    if (!taskSnap.exists) fail("not-found", "Preparation task was not found.");
    const task = taskSnap.data();
    const restaurantId = task.restaurantId;
    const branchId = task.branchId;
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
    if (alreadyReady || alreadyCooking || (runner && serving && current === "SERVED")) {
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
    if (cancelling) {
      const [lineId, optionId] = String(task.orderComponentId ?? "").split(":");
      const line = componentOf(order, lineId, "");
      const component = componentOf(order, lineId, optionId || "");
      if (!line || !component) fail("failed-precondition", "The order component is missing.");
      const targets = optionId ? [component] : [line, ...asArray(line.modifiers)];
      if (targets.some((entry) => Number(entry.quantityReserved ?? 0) > 0 || Number(entry.quantityPaid ?? 0) > 0)) {
        fail("failed-precondition", "Reserved or paid quantity cannot be cancelled.");
      }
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
        role: profile.role,
        action: "ORDER_ADJUSTED",
        detail: { taskId, orderId: order.id, cancelledAmountMinor: cancellingAmount },
      });
    }
    if (recalling && order.status === "SERVED") {
      tx.update(order.ref, { status: "SUBMITTED", updatedAt: FieldValue.serverTimestamp() });
      order.status = "SUBMITTED";
    }
    tx.update(taskRef, {
      status,
      updatedAt: FieldValue.serverTimestamp(),
      ...(markingReady ? { priorStatus: current } : {}),
      ...(unready ? { priorStatus: FieldValue.delete() } : {}),
      ...(serving ? { servedAt: FieldValue.serverTimestamp() } : {}),
      ...(recalling ? { servedAt: null } : {}),
      ...(cancelling ? { cancelledAt: FieldValue.serverTimestamp() } : {}),
    });
    if (unready) {
      audit(tx, db, {
        restaurantId,
        branchId,
        actorId: uid,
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
        role: profile.role,
        action: "PREPARATION_RECALLED",
        detail: { taskId },
      });
    }
    task.status = status;
    const tasks = visit.tasks.map((entry) => entry.id === taskId ? { ...entry, status } : entry);
    refreshOrderStatus(tx, order, tasks);
    applyProjection(
      tx,
      visit.sessionRef,
      visit.orders,
      visit.branch,
      visit.session,
      Number(visit.session.paidMinor ?? 0),
      Number(visit.session.reservedMinor ?? 0),
      activeTaskCount(tasks),
    );
    return { taskId, status, sessionId: String(task.tableSessionId ?? "") };
  });
  await touchGuestTableView(db, moved.sessionId);
  return { taskId: moved.taskId, status: moved.status };
}

export async function releaseGuestMains(db, auth, data) {
  if (auth?.token?.firebase?.sign_in_provider !== "anonymous" || !auth.uid) fail("permission-denied", "Guest authentication is required.");
  return releaseMains(db, auth.uid, data);
}

export async function releaseStaffMains(db, auth, data) {
  if (!auth?.uid || auth.uid.includes("/") || auth.token?.firebase?.sign_in_provider === "anonymous") {
    fail("permission-denied", "Staff authentication is required.");
  }
  const participantId = String(data?.participantId ?? "").trim();
  if (!/^staff-[a-z0-9_-]{8,100}$/i.test(participantId)) fail("invalid-argument", "Select a staff-entered diner.");
  return releaseMains(db, participantId, data, auth.uid);
}

async function releaseMains(db, participantId, data, staffUid = null) {
  const sessionId = String(data?.sessionId ?? "").trim();
  if (!sessionId || sessionId.includes("/")) fail("invalid-argument", "sessionId is required.");
  const released = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const membership = await tx.get(visit.sessionRef.collection("participants").doc(participantId));
    if (staffUid) {
      const [profile, table] = await Promise.all([
        tx.get(db.collection("users").doc(staffUid)),
        tx.get(db.collection("tables").doc(visit.session.tableId)),
      ]);
      assertStaffOrderRole(profile.data(), visit.session);
      if (table.data()?.activeTableSessionId !== sessionId) fail("failed-precondition", "This table session is no longer active.");
    }
    if (!membership.exists || membership.data().authUid !== participantId || visit.session.status !== "OPEN"
      || Boolean(staffUid) !== (membership.data().source === "STAFF_ENTRY")) fail("permission-denied", "This session is unavailable.");
    const courses = guestCourseTasks(visit.orders, visit.tasks, participantId);
    const starters = courses.filter((task) => courseOf(task.course) === "starter");
    if (!starters.length || starters.some((task) => !["SERVED", "CANCELLED"].includes(task.status))) fail("failed-precondition", "The starters have not been served.");
    const orderIds = new Set(visit.orders.filter((order) => order.shared !== true
      && (order.beneficiaryParticipantId || order.participantAuthUid) === participantId).map((order) => order.id));
    const mains = courses.filter((task) => courseOf(task.course) === "main" && !["SERVED", "CANCELLED"].includes(task.status));
    const mainsAwaitApproval = mains.length > 0 && mains.every((task) => task.approvalPending);
    for (const task of visit.tasks) {
      if (!orderIds.has(task.orderId) || task.status !== "HELD" || task.releaseAt !== "WITH_MAINS") continue;
      if (courseOf(task.course) !== "main" && mainsAwaitApproval) continue;
      tx.update(task.ref, { releaseAt: "NOW", status: task.approvalPending ? "HELD" : "PENDING", updatedAt: FieldValue.serverTimestamp() });
    }
    return { ok: true };
  });
  await touchGuestTableView(db, sessionId);
  return released;
}

const REJECTION_REASON_MAX = 200;

function alcoholOnlyHold(task) {
  return task?.alcoholApproval === true && task?.allergyFlag !== true && task?.quantityApproval !== true;
}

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
  const profile = await profileOf(db, uid);
  const sessionId = String(data?.sessionId ?? "").trim();
  const taskId = String(data?.taskId ?? "").trim();
  if (!sessionId || sessionId.includes("/") || !taskId || taskId.includes("/")) fail("invalid-argument", "A session and task are required.");
  const { rejected, reason } = approvalDecision(data);
  const approvedByName = String(profile.displayName ?? "").trim() || null;
  const approved = await db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    const { restaurantId, branchId } = visit.session;
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const selected = visit.tasks.find((task) => task.id === taskId && task.primaryComponent);
    if (!selected) fail("not-found", "The order item was not found.");
    const manager = isPlatformAdmin(profile) || isOwner(profile, restaurantId)
      || (profile.role === "SHIFT_MANAGER" && sameBranch(profile, restaurantId, branchId));
    const waiter = profile.role === "WAITER" && sameBranch(profile, restaurantId, branchId) && alcoholOnlyHold(selected);
    if (!manager && !waiter) fail("permission-denied", "Manager approval is required.");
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
    const disclosureRef = db.collection("allergyDisclosures").doc(taskId);
    const disclosure = selected.hasAllergyDisclosure ? await tx.get(disclosureRef) : null;
    const allergyText = disclosure?.data()?.allergyText;
    if (selected.hasAllergyDisclosure && !rejected && !allergyText) fail("failed-precondition", "The allergy declaration could not be loaded.");
    const component = String(selected.orderComponentId);
    const order = visit.orders.find((entry) => entry.id === selected.orderId);
    if (!order) fail("failed-precondition", "The order for this task is missing.");
    if (rejected) {
      const line = componentOf(order, component, "");
      if (!line || [line, ...asArray(line.modifiers)].some((entry) =>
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
        ...(rejected ? { rejectedReason: reason } : { approvedByName, ...(allergyText ? { allergyText } : {}) }),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    if (disclosure?.exists) tx.delete(disclosureRef);
    if (selected.alcoholApproval && !rejected) tx.update(visit.sessionRef, { alcoholApproved: true });
    const course = courseOf(selected.course);
    if (course === "starter" || course === "main") {
      const owner = order.beneficiaryParticipantId || order.participantAuthUid;
      const courses = guestCourseTasks(visit.orders, visit.tasks, owner)
        .filter((task) => courseOf(task.course) === course && task.status !== "SERVED");
      if (courses.some((task) => !["HELD", "CANCELLED"].includes(task.status))
        || courses.every((task) => task.status === "CANCELLED")) {
        const releaseAt = course === "starter" ? "WITH_STARTERS" : "WITH_MAINS";
        const orderIds = new Set(visit.orders.filter((candidate) => candidate.shared !== true
          && (candidate.beneficiaryParticipantId || candidate.participantAuthUid) === owner).map((candidate) => candidate.id));
        for (const task of visit.tasks) {
          if (!orderIds.has(task.orderId) || task.status !== "HELD" || task.releaseAt !== releaseAt
            || courseOf(task.course) === course) continue;
          task.status = task.approvalPending ? "HELD" : "PENDING";
          tx.update(task.ref, { releaseAt: "NOW", status: task.status, updatedAt: FieldValue.serverTimestamp() });
        }
      }
    }
    if (rejected) {
      refreshOrderStatus(tx, order, visit.tasks);
      applyProjection(tx, visit.sessionRef, visit.orders, visit.branch, visit.session,
        Number(visit.session.paidMinor ?? 0), Number(visit.session.reservedMinor ?? 0), activeTaskCount(visit.tasks));
    }
    audit(tx, db, {
      restaurantId,
      branchId,
      actorId: uid,
      role: profile.role,
      action: rejected ? "ORDER_LINE_REJECTED" : "ORDER_LINE_APPROVED",
      detail: { taskId, decision: rejected ? "REJECT" : "APPROVE", ...(rejected ? { reason } : {}) },
    });
    return { ok: true };
  });
  await touchGuestTableView(db, sessionId);
  return approved;
}

export async function getBranchFloor(db, uid, data) {
  const restaurantId = String(data?.restaurantId ?? "").trim();
  const branchId = String(data?.branchId ?? "").trim();
  const profile = await profileOf(db, uid, ["RUNNERS"]);
  if (!deviceMatches(profile, "RUNNERS", restaurantId, branchId) && !isFloor(profile, restaurantId, branchId)) fail("permission-denied", "Caller cannot view this floor.");
  const sessions = await db.collection("tableSessions").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId).where("status", "==", "OPEN").get();
  const sessionRows = await Promise.all(sessions.docs.map(async (session) => {
    const [requests, intents, tasks] = await Promise.all([
      session.ref.collection("serviceRequests").get(),
      db.collection("paymentIntents").where("tableSessionId", "==", session.id).get(),
      db.collection("preparationTasks").where("tableSessionId", "==", session.id).get(),
    ]);
    const tableLabel = String(session.data().tableLabel ?? "");
    const cashOpen = intents.docs.some((intent) => intent.data().status === "OPEN");
    return {
      sessionId: session.id,
      alerts: floorAlerts(tasks.docs.map((doc) => doc.data()), cashOpen),
      serviceRequests: requests.docs.filter((request) => request.data().status === "PENDING").map((request) => ({
        id: request.id,
        sessionId: session.id,
        tableLabel,
        kind: request.data().kind,
        note: String(request.data().note ?? ""),
        requestedAtMs: Number(request.data().requestedAtMs ?? 0),
      })),
      doneServiceRequests: requests.docs.filter((request) => request.data().status === "COMPLETED").map((request) => ({
        id: request.id,
        sessionId: session.id,
        tableLabel,
        kind: request.data().kind,
        completedAtMs: typeof request.data().completedAt?.toMillis === "function" ? request.data().completedAt.toMillis() : 0,
      })),
      cashRequests: intents.docs.filter((intent) => intent.data().status === "OPEN").map((intent) => ({
        intentId: intent.id,
        sessionId: session.id,
        tableLabel: String(intent.data().tableLabel ?? tableLabel),
        guestName: String(intent.data().guestDisplayName ?? ""),
        billAmountMinor: Number(intent.data().billAmountMinor ?? 0),
        createdAtMs: typeof intent.data().createdAt?.toMillis === "function" ? intent.data().createdAt.toMillis() : 0,
      })),
    };
  }));
  return {
    serviceRequests: sessionRows.flatMap((row) => row.serviceRequests),
    doneServiceRequests: sessionRows.flatMap((row) => row.doneServiceRequests),
    cashRequests: sessionRows.flatMap((row) => row.cashRequests),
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
  const profile = await profileOf(db, uid, ["RUNNERS"]);
  const session = db.collection("tableSessions").doc(sessionId);
  const request = session.collection("serviceRequests").doc(requestId);
  let authUid = "";
  const completed = await db.runTransaction(async (tx) => {
    const [sessionSnap, requestSnap] = await Promise.all([tx.get(session), tx.get(request)]);
    const row = sessionSnap.data();
    if (!row || (!deviceMatches(profile, "RUNNERS", row.restaurantId, row.branchId) && !isFloor(profile, row.restaurantId, row.branchId))) fail("permission-denied", "Caller cannot operate this table.");
    if (!requestSnap.exists) fail("not-found", "Service request was not found.");
    authUid = String(requestSnap.data().authUid ?? "");
    if (requestSnap.data().status === "PENDING") {
      tx.update(request, { status: "COMPLETED", completedAt: FieldValue.serverTimestamp() });
    }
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
  const profile = await profileOf(db, uid, ["RUNNERS"]);
  const session = db.collection("tableSessions").doc(sessionId);
  const request = session.collection("serviceRequests").doc(requestId);
  let authUid = "";
  const recalled = await db.runTransaction(async (tx) => {
    const [sessionSnap, requestSnap] = await Promise.all([tx.get(session), tx.get(request)]);
    const row = sessionSnap.data();
    if (!row || row.status !== "OPEN" || (!deviceMatches(profile, "RUNNERS", row.restaurantId, row.branchId) && !isFloor(profile, row.restaurantId, row.branchId))) {
      fail("permission-denied", "Caller cannot operate this table.");
    }
    if (!requestSnap.exists) fail("not-found", "Service request was not found.");
    if (requestSnap.data().status !== "COMPLETED") fail("failed-precondition", "Only a completed request can be recalled.");
    authUid = String(requestSnap.data().authUid ?? "");
    tx.update(request, { status: "PENDING", completedAt: null, updatedAt: FieldValue.serverTimestamp() });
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
  const profile = await profileOf(db, uid);
  if (!isFloor(profile, session.restaurantId, session.branchId)) fail("permission-denied", "Caller cannot view this table.");
  const canReadAllergy = isPlatformAdmin(profile) || isOwner(profile, session.restaurantId) || profile.role === "SHIFT_MANAGER";
  const [ordersSnap, tasksSnap, accountsSnap, paymentsSnap, intentsSnap, disclosures] = await Promise.all([
    db.collection("orders").where("tableSessionId", "==", sessionId).get(),
    db.collection("preparationTasks").where("tableSessionId", "==", sessionId).get(),
    db.collection("itemPaymentAccounts").where("tableSessionId", "==", sessionId).get(),
    db.collection("payments").where("tableSessionId", "==", sessionId).get(),
    db.collection("paymentIntents").where("tableSessionId", "==", sessionId).get(),
    canReadAllergy ? db.collection("allergyDisclosures").where("tableSessionId", "==", sessionId).get() : null,
  ]);
  const row = (doc) => ({ id: doc.id, ...doc.data() });
  const allergyNotes = new Map((disclosures?.docs ?? []).map(row).filter((entry) => sameVisit(entry, session))
    .map((entry) => [entry.id, entry.allergyText]));
  return {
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
      subtotalMinor: Number(order.subtotalMinor ?? 0),
      lines: asArray(order.lines).map((line) => ({
        lineId: line.lineId,
        name: line.nameSnapshot,
        quantity: Number(line.quantity ?? 0),
        quantityCancelled: Number(line.quantityCancelled ?? 0),
        quantityReserved: Number(line.quantityReserved ?? 0),
        quantityPaid: Number(line.quantityPaid ?? 0),
        unitPriceMinor: Number(line.unitPriceMinor ?? 0),
      })),
    })),
    tasks: tasksSnap.docs.map(row).filter((task) => sameVisit(task, session)).map((task) => ({
      taskId: task.id,
      approvalPending: task.primaryComponent === true && task.approvalPending === true,
      allergyFlag: task.primaryComponent === true && task.allergyFlag === true,
      ...(canReadAllergy && task.primaryComponent && (task.allergyText || allergyNotes.has(task.id))
        ? { allergyText: String(task.allergyText ?? allergyNotes.get(task.id)) } : {}),
      guestAllergens: task.primaryComponent === true && task.allergyFlag === true
        ? asArray(task.guestAllergens).map((id) => String(id ?? "").trim().toLowerCase()).filter(Boolean)
        : [],
      orderId: task.orderId,
      name: task.nameSnapshot,
      quantity: Number(task.quantity ?? 0),
      status: task.status,
      stationName: task.preparationStationNameSnapshot,
      guestName: task.primaryComponent === true ? String(task.guestDisplayName ?? "") : "",
      alcoholApproval: task.primaryComponent === true && task.alcoholApproval === true,
      quantityApproval: task.primaryComponent === true && task.quantityApproval === true,
    })),
    accounts: accountsSnap.docs.map(row).filter((account) => sameVisit(account, session)).map((account) => ({
      accountId: account.id,
      status: account.status,
      participantAuthUid: account.participantAuthUid,
      billAmountMinor: Number(account.billAmountMinor ?? 0),
      fullSelectionPriceMinor: Number(account.fullSelectionPriceMinor ?? 0),
      lines: asArray(account.lines).map((line) => ({ name: line.nameSnapshot, quantity: Number(line.quantity ?? 0) })),
    })),
    payments: paymentsSnap.docs.map(row).filter((payment) => sameVisit(payment, session)).map((payment) => ({
      paymentId: payment.id,
      method: payment.method,
      recordingSource: payment.recordingSource,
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
  };
}

function idempotent(tx, idemSnap, authUid) {
  if (!idemSnap.exists) return null;
  const prior = idemSnap.data();
  if (prior.authUid !== authUid) fail("permission-denied", "This request belongs to someone else.");
  return prior;
}

export async function createItemPaymentAccount(db, auth, data) {
  if (!auth?.uid || auth.token?.firebase?.sign_in_provider && auth.token.firebase.sign_in_provider !== "anonymous") {
    fail("permission-denied", "Guest ordering requires anonymous authentication.");
  }
  const sessionId = String(data?.sessionId ?? "").trim();
  const key = String(data?.idempotencyKey ?? "").trim();
  const selections = asArray(data?.selections);
  if (!sessionId || !KEY.test(key) || !selections.length) fail("invalid-argument", "A session, key, and selection are required.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const idemRef = sessionRef.collection("idempotency").doc(key);
  return db.runTransaction(async (tx) => {
    const [sessionSnap, participantSnap, idemSnap] = await Promise.all([
      tx.get(sessionRef),
      tx.get(sessionRef.collection("participants").doc(auth.uid)),
      tx.get(idemRef),
    ]);
    const prior = idempotent(tx, idemSnap, auth.uid);
    if (prior?.accountId) return { accountId: prior.accountId, alreadyCreated: true };
    if (!sessionSnap.exists || sessionSnap.data().status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
    const visit = await loadVisit(tx, db, sessionId);
    const priced = claimSelection(visit, selections, "quantityReserved");
    const chosen = priced.chosen;
    const fullSelectionPriceMinor = priced.fullSelectionPriceMinor;
    const sharedPayableMinor = Number(visit.session.sharedPayableMinor ?? 0);
    const billAmountMinor = Math.min(fullSelectionPriceMinor, sharedPayableMinor);
    if (billAmountMinor <= 0) fail("failed-precondition", "Nothing remains on the shared bill.");
    const accountRef = db.collection("itemPaymentAccounts").doc();
    tx.set(accountRef, {
      restaurantId: visit.session.restaurantId,
      branchId: visit.session.branchId,
      tableSessionId: sessionId,
      tableId: visit.session.tableId,
      participantAuthUid: auth.uid,
      status: "RESERVED",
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
    tx.set(idemRef, { authUid: auth.uid, accountId: accountRef.id, createdAt: FieldValue.serverTimestamp() });
    return { accountId: accountRef.id, billAmountMinor, fullSelectionPriceMinor, alreadyCreated: false };
  });
}

export async function createGuestPaymentRequest(db, auth, data) {
  if (!auth?.uid) fail("unauthenticated", "Guest authentication is required.");
  const sessionId = String(data?.sessionId ?? "").trim();
  const key = String(data?.idempotencyKey ?? "").trim();
  const billAmountMinor = money(data?.billAmountMinor, "billAmountMinor");
  const tipAmountMinor = money(data?.tipAmountMinor, "tipAmountMinor");
  if (!sessionId || !KEY.test(key) || billAmountMinor <= 0) fail("invalid-argument", "A session, key, and bill amount are required.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const idemRef = sessionRef.collection("idempotency").doc(key);
  return db.runTransaction(async (tx) => {
    const [sessionSnap, participantSnap, idemSnap] = await Promise.all([
      tx.get(sessionRef),
      tx.get(sessionRef.collection("participants").doc(auth.uid)),
      tx.get(idemRef),
    ]);
    const prior = idempotent(tx, idemSnap, auth.uid);
    if (prior?.intentId) return { intentId: prior.intentId, alreadyCreated: true };
    if (tipAmountMinor !== 0) fail("invalid-argument", "Tips are not supported in GAIA.");
    if (!sessionSnap.exists || sessionSnap.data().status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
    const session = sessionSnap.data();
    const restaurantSnap = await tx.get(db.collection("restaurants").doc(session.restaurantId));
    if (restaurantSnap.exists && restaurantSnap.data().cashPaymentsEnabled === false) {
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
    providerId,
    providerReference,
    cardLast4,
    billAmountMinor,
    tipAmountMinor,
    totalCollectedMinor: billAmountMinor + tipAmountMinor,
    status: "RECORDED",
    createdAt: FieldValue.serverTimestamp(),
  });
  return paymentRef;
}

export async function recordStaffPayment(db, uid, data) {
  const sessionId = String(data?.sessionId ?? "").trim();
  const key = String(data?.idempotencyKey ?? "").trim();
  const method = String(data?.method ?? "").trim();
  const accountId = String(data?.accountId ?? "").trim();
  const intentId = String(data?.intentId ?? "").trim();
  if (!sessionId || !KEY.test(key) || !METHODS.has(method)) fail("invalid-argument", "Session, key, and payment method are required.");
  if (intentId && (intentId.includes("/") || method !== "CASH")) {
    fail("invalid-argument", "A guest cash request must be settled using its own item account and cash.");
  }
  const profile = await profileOf(db, uid, ["RUNNERS"]);
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const idemRef = sessionRef.collection("idempotency").doc(key);
  const recorded = await db.runTransaction(async (tx) => {
    const idemSnap = await tx.get(idemRef);
    const visit = await loadVisit(tx, db, sessionId);
    if (!(intentId && method === "CASH" && deviceMatches(profile, "RUNNERS", visit.session.restaurantId, visit.session.branchId)) && !isFloor(profile, visit.session.restaurantId, visit.session.branchId)) fail("permission-denied", "Caller cannot record payment.");
    const intentSnap = intentId ? await tx.get(db.collection("paymentIntents").doc(intentId)) : null;
    const intent = intentSnap?.data();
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
    const prior = idempotent(tx, idemSnap, uid);
    if (prior?.paymentId) return { paymentId: prior.paymentId, alreadyRecorded: true };
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    visit.session.id = sessionId;
    let billAmountMinor = money(data?.billAmountMinor, "billAmountMinor");
    let tipAmountMinor = 0;
    if (!intentId && money(data?.tipAmountMinor, "tipAmountMinor") !== 0) fail("invalid-argument", "Tips are not supported in GAIA.");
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
      tipAmountMinor = Number(intent.tipAmountMinor ?? 0);
      participantAuthUid = String(intent.participantAuthUid ?? "");
      initiatedBy = "GUEST";
      settledAccountId = settledAccountId || intentAccountId;
    }
    let reservedMinor = Number(visit.session.reservedMinor ?? 0);
    let paidMinor = Number(visit.session.paidMinor ?? 0);
    if (settledAccountId) {
      const account = visit.accounts.find((entry) => entry.id === settledAccountId);
      if (!account || account.status !== "RESERVED") fail("failed-precondition", "The item account is not waiting for payment.");
      billAmountMinor = Number(account.billAmountMinor ?? 0);
      for (const selected of asArray(account.lines)) {
        const order = visit.orders.find((entry) => entry.id === selected.orderId);
        const component = order ? componentOf(order, selected.lineId, selected.optionId || "") : null;
        if (!component || Number(component.quantityReserved ?? 0) < Number(selected.quantity ?? 0)) {
          fail("failed-precondition", "The reserved quantity is missing.");
        }
        component.quantityReserved = Number(component.quantityReserved ?? 0) - Number(selected.quantity ?? 0);
        component.quantityPaid = Number(component.quantityPaid ?? 0) + Number(selected.quantity ?? 0);
      }
      reservedMinor -= billAmountMinor;
      paidMinor += billAmountMinor;
      tx.update(account.ref, { status: "PAID", updatedAt: FieldValue.serverTimestamp() });
      if (linkedIntentRef) tx.update(linkedIntentRef, { status: "RECORDED", updatedAt: FieldValue.serverTimestamp() });
      for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
      participantAuthUid = participantAuthUid || String(account.participantAuthUid ?? "");
      audit(tx, db, {
        restaurantId: visit.session.restaurantId,
        branchId: visit.session.branchId,
        actorId: uid,
        role: profile.role,
        action: "ITEM_PAYMENT_ACCOUNT_PAID",
        detail: { accountId: settledAccountId, billAmountMinor },
      });
    } else {
      if (billAmountMinor <= 0 || billAmountMinor > Number(visit.session.sharedPayableMinor ?? 0)) {
        fail("failed-precondition", "That amount is above the remaining shared bill.");
      }
      if (billAmountMinor === Number(visit.session.sharedPayableMinor ?? 0)) writeSettledLines(tx, visit.orders);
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
    });
    if (intentSnap) tx.update(intentSnap.ref, { status: "RECORDED", paymentId: paymentRef.id, updatedAt: FieldValue.serverTimestamp() });
    tx.set(sessionRef, { ...projection, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    audit(tx, db, {
      restaurantId: visit.session.restaurantId,
      branchId: visit.session.branchId,
      actorId: uid,
      role: profile.role,
      action: "PAYMENT_RECORDED",
      detail: { paymentId: paymentRef.id, billAmountMinor, tipAmountMinor, method },
    });
    tx.set(idemRef, { authUid: uid, paymentId: paymentRef.id, createdAt: FieldValue.serverTimestamp() });
    return { paymentId: paymentRef.id, outstandingMinor: projection.outstandingMinor, alreadyRecorded: false };
  });
  await touchGuestTableView(db, sessionId);
  return recorded;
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

export async function completeGuestCheckout(db, auth, data) {
  guestOnly(auth);
  assertNoCardSecrets(data);
  if (resolvePaymentProvider("demo").checkout !== "demo_card") {
    fail("failed-precondition", "Demo Card is available only in a demo or test environment.");
  }
  const sessionId = String(data?.sessionId ?? "").trim();
  const key = String(data?.idempotencyKey ?? "").trim();
  const last4 = String(data?.last4 ?? "").trim();
  const accountId = String(data?.accountId ?? "").trim();
  const selections = asArray(data?.selections);
  if (!sessionId || !KEY.test(key) || !/^\d{4}$/.test(last4)) fail("invalid-argument", "A session, key, and card ending are required.");
  if (accountId && selections.length) fail("invalid-argument", "Pay either selected items or a saved bill.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const idemRef = sessionRef.collection("idempotency").doc(key);
  const settled = await db.runTransaction(async (tx) => {
    const [participantSnap, idemSnap] = await Promise.all([
      tx.get(sessionRef.collection("participants").doc(auth.uid)),
      tx.get(idemRef),
    ]);
    const prior = idempotent(tx, idemSnap, auth.uid);
    if (prior?.paymentId) return { paymentId: prior.paymentId, outstandingMinor: prior.outstandingMinor ?? null, alreadyRecorded: true };
    if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
    const visit = await loadVisit(tx, db, sessionId);
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    visit.session.id = sessionId;
    const restaurantSnap = await tx.get(db.collection("restaurants").doc(visit.session.restaurantId));
    const provider = resolvePaymentProvider(restaurantSnap.exists ? restaurantSnap.data().paymentProviderId : undefined);
    if (provider.checkout !== "demo_card" || String(data?.providerId ?? "") !== "demo") {
      fail("failed-precondition", "This restaurant is not using the demo card checkout.");
    }
    let billAmountMinor = 0;
    let reservedMinor = Number(visit.session.reservedMinor ?? 0);
    let paidMinor = Number(visit.session.paidMinor ?? 0);
    let paidAccountId = accountId || null;
    if (accountId) {
      const account = visit.accounts.find((entry) => entry.id === accountId);
      if (!account || account.status !== "RESERVED") fail("failed-precondition", "The item account is not waiting for payment.");
      if (account.participantAuthUid !== auth.uid) fail("permission-denied", "This guest did not create the account.");
      const linkedIntentRef = await openLinkedIntentRef(tx, db, account);
      billAmountMinor = Number(account.billAmountMinor ?? 0);
      if (money(data?.billAmountMinor, "billAmountMinor") !== billAmountMinor) {
        fail("failed-precondition", "The amount changed. Refresh the bill and try again.");
      }
      for (const selected of asArray(account.lines)) {
        const order = visit.orders.find((entry) => entry.id === selected.orderId);
        const component = order ? componentOf(order, selected.lineId, selected.optionId || "") : null;
        if (!component || Number(component.quantityReserved ?? 0) < Number(selected.quantity ?? 0)) {
          fail("failed-precondition", "The reserved quantity is missing.");
        }
        component.quantityReserved = Number(component.quantityReserved ?? 0) - Number(selected.quantity ?? 0);
        component.quantityPaid = Number(component.quantityPaid ?? 0) + Number(selected.quantity ?? 0);
      }
      reservedMinor -= billAmountMinor;
      paidMinor += billAmountMinor;
      tx.update(account.ref, { status: "PAID", updatedAt: FieldValue.serverTimestamp() });
      if (linkedIntentRef) tx.update(linkedIntentRef, { status: "RECORDED", updatedAt: FieldValue.serverTimestamp() });
      for (const order of visit.orders) tx.update(order.ref, { lines: order.lines, updatedAt: FieldValue.serverTimestamp() });
    } else if (selections.length) {
      const priced = claimSelection(visit, selections, "quantityPaid");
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
      if (billAmountMinor <= 0 || billAmountMinor > Number(visit.session.sharedPayableMinor ?? 0)) {
        fail("failed-precondition", "That amount is above the remaining shared bill.");
      }
      if (billAmountMinor === Number(visit.session.sharedPayableMinor ?? 0)) writeSettledLines(tx, visit.orders);
      paidMinor += billAmountMinor;
    }
    const charge = approveDemoCharge({ last4, amountMinor: billAmountMinor });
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
      method: "DEMO_CARD",
      staffUid: null,
      participantAuthUid: auth.uid,
      initiatedBy: "GUEST",
      allocation: paidAccountId ? "ITEM_ACCOUNT" : "SHARED",
      accountId: paidAccountId,
      recordingSource: "DEMO_PROVIDER",
      providerId: charge.providerId,
      providerReference: charge.providerReference,
      cardLast4: charge.last4,
    });
    tx.set(sessionRef, { ...projection, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    audit(tx, db, {
      restaurantId: visit.session.restaurantId,
      branchId: visit.session.branchId,
      actorId: auth.uid,
      role: "GUEST",
      action: "PAYMENT_RECORDED",
      detail: { paymentId: paymentRef.id, billAmountMinor, method: "DEMO_CARD", providerId: "demo" },
    });
    tx.set(idemRef, {
      authUid: auth.uid,
      paymentId: paymentRef.id,
      outstandingMinor: projection.outstandingMinor,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { paymentId: paymentRef.id, outstandingMinor: projection.outstandingMinor, billAmountMinor, alreadyRecorded: false };
  });
  await touchGuestTableView(db, sessionId);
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
    if (account.status !== "RESERVED") fail("failed-precondition", "Only an unpaid account can be cancelled.");
    let role = "GUEST";
    let actorId = actor.auth?.uid ?? "";
    if (guest) {
      if (account.participantAuthUid !== actor.auth.uid) fail("permission-denied", "This guest did not create the account.");
    } else if (!profile || !isFloor(profile, account.restaurantId, account.branchId)) {
      fail("permission-denied", "Caller cannot cancel this account.");
    } else {
      role = profile.role;
      actorId = actor.uid;
    }
    const visit = await loadVisit(tx, db, account.tableSessionId);
    if (visit.session.status !== "OPEN" && guest) fail("failed-precondition", "This table session is not open.");
    let linkedIntent = null;
    if (account.intentId) {
      const intentSnap = await tx.get(db.collection("paymentIntents").doc(String(account.intentId)));
      if (intentSnap.exists && intentSnap.data().status === "OPEN" && intentSnap.data().accountId === accountId) linkedIntent = intentSnap.ref;
    }
    for (const selected of asArray(account.lines)) {
      const order = visit.orders.find((entry) => entry.id === selected.orderId);
      const component = order ? componentOf(order, selected.lineId, selected.optionId || "") : null;
      if (!component) fail("failed-precondition", "The reserved quantity is missing.");
      component.quantityReserved = Math.max(0, Number(component.quantityReserved ?? 0) - Number(selected.quantity ?? 0));
    }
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
      role,
      action: "ITEM_PAYMENT_ACCOUNT_CANCELLED",
      detail: {
        accountId,
        quantities: asArray(account.lines).map((line) => ({ orderId: line.orderId, lineId: line.lineId, quantity: line.quantity })),
      },
    });
    return { accountId, status: "CANCELLED" };
  });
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
      role = profile.role;
      actorId = actor.uid;
    }
    const visit = await loadVisit(tx, db, intent.tableSessionId);
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    let reservedMinor = Number(visit.session.reservedMinor ?? 0);
    if (intent.accountId) {
      const account = visit.accounts.find((entry) => entry.id === intent.accountId);
      if (account && account.status === "RESERVED") {
        for (const selected of asArray(account.lines)) {
          const order = visit.orders.find((entry) => entry.id === selected.orderId);
          const component = order ? componentOf(order, selected.lineId, selected.optionId || "") : null;
          if (!component) fail("failed-precondition", "The reserved quantity is missing.");
          component.quantityReserved = Math.max(0, Number(component.quantityReserved ?? 0) - Number(selected.quantity ?? 0));
        }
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
    tx.update(accountRef, { status: "CLOSED", updatedAt: FieldValue.serverTimestamp() });
    audit(tx, db, {
      restaurantId: account.restaurantId,
      branchId: account.branchId,
      actorId: uid,
      role: profile.role,
      action: "ITEM_PAYMENT_ACCOUNT_CLOSED",
      detail: { accountId },
    });
    return { accountId, status: "CLOSED", sessionStatus: sessionSnap.data().status };
  });
}

export async function closeTableSession(db, uid, data) {
  const sessionId = String(data?.sessionId ?? "").trim();
  const mode = String(data?.mode ?? "").trim();
  const reason = String(data?.reason ?? "").trim();
  if (!sessionId || !["NORMAL", "EXCEPTIONAL"].includes(mode)) fail("invalid-argument", "Session and closure mode are required.");
  const profile = await profileOf(db, uid, ["HOSTESS"]);
  return db.runTransaction(async (tx) => {
    const visit = await loadVisit(tx, db, sessionId);
    if (visit.session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (mode === "EXCEPTIONAL") {
      const shiftManagerHere = profile.role === "SHIFT_MANAGER" && sameBranch(profile, visit.session.restaurantId, visit.session.branchId);
      if (!isPlatformAdmin(profile) && !shiftManagerHere) {
        fail("permission-denied", "Caller cannot close a table with a balance.");
      }
      if (reason.length < 3 || reason.length > 200) fail("invalid-argument", "Exceptional closure requires a reason.");
    } else if (!deviceMatches(profile, "HOSTESS", visit.session.restaurantId, visit.session.branchId) && !isSeatingStaff(profile, visit.session.restaurantId, visit.session.branchId)) {
      fail("permission-denied", "Caller cannot close this table.");
    }
    const outstandingMinor = Number(visit.session.outstandingMinor ?? 0);
    if (mode === "NORMAL") {
      const ordersOpen = visit.orders.some((order) => order.status !== "SERVED" && order.status !== "CANCELLED");
      const tasksOpen = visit.tasks.some((task) => task.status === "PENDING" || task.status === "IN_PROGRESS" || task.status === "READY");
      const reserved = visit.accounts.some((account) => account.status === "RESERVED");
      if (outstandingMinor !== 0) {
        fail("failed-precondition", "An outstanding balance prevents closing this table session.");
      }
      if (ordersOpen || tasksOpen || reserved) {
        fail("failed-precondition", "Open orders prevent closing this table session.");
      }
    }
    const tableRef = db.collection("tables").doc(String(visit.session.tableId ?? ""));
    const tableSnap = await tx.get(tableRef);
    tx.update(visit.sessionRef, {
      status: "CLOSED",
      closureType: mode,
      exceptionalReason: mode === "EXCEPTIONAL" ? reason : null,
      closedByUid: uid,
      outstandingAtCloseMinor: outstandingMinor,
      closedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (tableSnap.exists) {
      const patch = {
        seatingStatus: "NEEDS_CLEARING",
        clearingOutstandingMinor: outstandingMinor,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (tableSnap.data().activeTableSessionId === sessionId) patch.activeTableSessionId = null;
      tx.update(tableRef, patch);
    }
    audit(tx, db, {
      restaurantId: visit.session.restaurantId,
      branchId: visit.session.branchId,
      actorId: uid,
      role: profile.role,
      action: mode === "NORMAL" ? "TABLE_SESSION_CLOSED_NORMAL" : "TABLE_SESSION_CLOSED_EXCEPTIONAL",
      detail: { sessionId, outstandingMinor, ...(mode === "EXCEPTIONAL" ? { reason } : {}) },
    });
    return { sessionId, status: "CLOSED", outstandingMinor };
  });
}
