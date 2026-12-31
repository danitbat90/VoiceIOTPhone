import { staffProfileFor } from "./staffMemberships.js";

const millis = (value) => {
  const n = typeof value?.toMillis === "function" ? value.toMillis() : Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const minutes = (value, fallback) => Number(value) > 0 && Number.isFinite(Number(value)) ? Number(value) : fallback;
const active = (task) => !["CANCELLED", "SERVED"].includes(task.status);
const sameBranch = (row, scope) => row.restaurantId === scope.restaurantId && row.branchId === scope.branchId;

export function approvalReminderOrdinal(createdAt, configuredMinutes, nowMs = Date.now()) {
  const since = millis(createdAt);
  return since > 0 ? Math.max(0, Math.floor((nowMs - since) / (minutes(configuredMinutes, 3) * 60_000))) : 0;
}

export function approvalReminderDue(createdAt, configuredMinutes, nowMs = Date.now()) {
  return approvalReminderOrdinal(createdAt, configuredMinutes, nowMs) > 0;
}

const drinkCourses = new Set(["drink", "drinks", "beverage"]);
function isBarWork(task) {
  if (task.isDrink === true || drinkCourses.has(String(task.course ?? "").toLowerCase())) return true;
  if (task.isDrink === false || ["starter", "main", "dessert", "starters", "mains", "desserts"].includes(String(task.course ?? "").toLowerCase())) return false;
  return /bar|beverage|drink|בר/i.test(String(task.preparationStationNameSnapshot ?? ""));
}

/** One incident per actual outstanding approval or runner job, not per alert category.
 * The timestamps are written when the work originates, never when a manager opens the UI.
 */
export function collectBranchIncidents({ scope, rows, clearing = [], settings = {}, nowMs = Date.now() }) {
  const lateMs = minutes(settings.stationTimers?.runnersRed, 5) * 60_000;
  const kitchenLateMs = minutes(settings.stationTimers?.kitchenRed, 15) * 60_000;
  const barLateMs = minutes(settings.stationTimers?.barRed, 7) * 60_000;
  const result = [];
  const add = (session, id, kinds, started, destination, approval = false, payment = null) => {
    const since = millis(started);
    const ageMs = since ? Math.max(0, nowMs - since) : 0;
    result.push({
      id, tableId: session.tableId, tableLabel: session.tableLabel ?? "",
      sessionId: session.id, kinds, destination, approval,
      reminderDue: approval && approvalReminderDue(since, settings.approvalReminderMinutes, nowMs),
      reminderOrdinal: approval ? approvalReminderOrdinal(since, settings.approvalReminderMinutes, nowMs) : 0,
      startedAtMs: since, ageMs,
      ...(payment && { payment }),
    });
  };
  const isLate = (value) => millis(value) > 0 && nowMs - millis(value) >= lateMs;
  for (const { session, tasks = [], requests = [], intents = [], failures = [] } of rows) {
    if (!sameBranch(session, scope) || !["OPEN", "CLOSED"].includes(session.status)) continue;
    if (session.status === "CLOSED") {
      for (const request of requests) {
        if (!sameBranch(request, scope) || request.tableSessionId !== session.id || !request.complaint
          || request.managerStatus !== "PENDING" || !String(request.note ?? "").trim()) continue;
        add(session, `complaint:${session.id}:${request.id}`, ["complaint"], request.requestedAtMs, "approvals", true);
        result.at(-1).closedComplaint = {
          requestId: request.id, sessionId: session.id, tableLabel: session.tableLabel ?? "",
          kind: request.kind, note: request.note, remakeRequested: request.remakeRequested === true,
          remakeDeclined: request.remakeDeclined === true, managerStatus: "PENDING",
        };
      }
      continue;
    }
    const valid = (row) => sameBranch(row, scope) && row.tableSessionId === session.id;
    const pickups = new Map();
    const latePreparation = new Map();
    for (const task of tasks.filter(valid)) {
      if (active(task) && task.primaryComponent === true && task.approvalPending === true) {
        const kinds = [["allergyFlag", "allergy"], ["alcoholApproval", "alcohol"], ["quantityApproval", "quantity"]]
          .filter(([field]) => task[field] === true).map(([, kind]) => kind);
        add(session, `approval:${task.id}`, kinds.length ? kinds : ["other"], task.createdAt, "approvals", true);
      }
      if (task.remake === true && task.primaryComponent === true && !task.remakeCharge && task.status !== "CANCELLED") {
        add(session, `remake:${task.remakeId || task.id}`, ["remake"], task.createdAt, "approvals", true);
      }
      if (["PENDING", "IN_PROGRESS"].includes(task.status) && !task.approvalPending && !task.approvalRejected) {
        const eligible = millis(task.eligibleAt);
        const bar = isBarWork(task);
        if (eligible && nowMs - eligible >= (bar ? barLateMs : kitchenLateMs)) {
          const group = `${bar ? "bar" : "kitchen"}:${task.orderId || task.id}`;
          const current = latePreparation.get(group);
          if (!current || eligible < current.eligible) latePreparation.set(group, { eligible, bar });
        }
      }
      if (task.status === "READY" && isLate(task.readyAt)) {
        const key = task.readyBatchId || task.id;
        const existing = pickups.get(key);
        if (!existing || millis(task.readyAt) < millis(existing.readyAt)) pickups.set(key, task);
      }
    }
    for (const [key, row] of latePreparation) add(session, `prep:${session.id}:${key}`, ["late", row.bar ? "barLate" : "kitchenLate"], row.eligible, "floor");
    for (const [key, task] of pickups) add(session, `pickup:${session.id}:${key}`, ["late"], task.readyAt, "runners");
    // Requests are loaded from this exact session subcollection; reject any contradictory scope fields.
    for (const request of requests) {
      if ((request.restaurantId && request.restaurantId !== scope.restaurantId)
        || (request.branchId && request.branchId !== scope.branchId)
        || (request.tableSessionId && request.tableSessionId !== session.id)) continue;
      if (request.complaint === true && (request.managerStatus === "PENDING" || (!request.managerStatus && request.status === "PENDING")) && String(request.note ?? "").trim()) {
        add(session, `complaint:${session.id}:${request.id}`, ["complaint"], request.requestedAtMs, "approvals", true);
      }
      if (request.status === "PENDING" && isLate(request.requestedAtMs)) {
        const destination = !request.targetStation || request.targetStation === "RUNNERS" ? "runners" : "floor";
        add(session, `service:${session.id}:${request.id}`, ["late"], request.requestedAtMs, destination);
      }
    }
    for (const intent of intents.filter(valid)) {
      if (intent.status === "OPEN") add(session, `cash:${intent.id}`, isLate(intent.createdAt) ? ["cash", "late"] : ["cash"], intent.createdAt, "runners");
    }
    for (const failure of failures.filter(valid)) {
      if (failure.status === "OPEN") {
        add(session, `payment:${failure.id}`, ["payment"], failure.createdAt, "floor", false, {
          guestName: String(failure.guestName ?? ""),
          amountMinor: Number(failure.billAmountMinor ?? 0),
          pendingVerification: failure.reason === "PAYPLUS_RECONCILIATION",
        });
      }
    }
  }
  for (const { table, session } of clearing) {
    if (!sameBranch(table, scope) || !session || !sameBranch(session, scope) || session.status !== "CLOSED"
      || session.tableId !== table.id || table.clearingSessionId !== session.id || table.activeTableSessionId
      || table.seatingStatus !== "NEEDS_CLEARING" || !isLate(session.closedAt)) continue;
    add(session, `clearing:${table.id}:${session.id}`, ["late"], session.closedAt, "runners");
  }
  const incidents = [...new Map(result.map((incident) => [incident.id, incident])).values()]
    .sort((a, b) => Number(b.reminderDue) - Number(a.reminderDue) || b.ageMs - a.ageMs || a.id.localeCompare(b.id));
  return { incidents, approvalCount: incidents.filter((incident) => incident.approval).length };
}

const dataOf = (doc) => ({ ...doc.data(), id: doc.id });
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

/** Exported for trusted scheduled notifications as well as the scoped manager callable. */
export async function loadBranchIncidents(db, scope, nowMs = Date.now()) {
  const scoped = (name) => db.collection(name).where("restaurantId", "==", scope.restaurantId).where("branchId", "==", scope.branchId);
  const [restaurant, sessions, tables, pending] = await Promise.all([
    db.collection("restaurants").doc(scope.restaurantId).get(),
    scoped("tableSessions").where("status", "==", "OPEN").get(),
    scoped("tables").get(),
    db.collectionGroup("serviceRequests").where("restaurantId", "==", scope.restaurantId)
      .where("branchId", "==", scope.branchId).where("managerStatus", "==", "PENDING").get(),
  ]);
  const rows = await Promise.all(sessions.docs.map(async (session) => {
    const [tasks, requests, intents, failures] = await Promise.all([
      db.collection("preparationTasks").where("tableSessionId", "==", session.id).get(),
      session.ref.collection("serviceRequests").get(),
      db.collection("paymentIntents").where("tableSessionId", "==", session.id).get(),
      db.collection("paymentFailureIncidents").where("tableSessionId", "==", session.id).get(),
    ]);
    return { session: dataOf(session), tasks: tasks.docs.map(dataOf), requests: requests.docs.map(dataOf),
      intents: intents.docs.map(dataOf), failures: failures.docs.map(dataOf) };
  }));
  const openIds = new Set(sessions.docs.map(doc => doc.id));
  const closed = new Map();
  for (const doc of pending.docs) {
    const parent = doc.ref.parent.parent;
    if (!parent || parent.parent.id !== "tableSessions" || openIds.has(parent.id)) continue;
    if (!closed.has(parent.id)) closed.set(parent.id, []);
    closed.get(parent.id).push(dataOf(doc));
  }
  await Promise.all([...closed].map(async ([id, requests]) => {
    const session = await db.collection("tableSessions").doc(id).get();
    if (session.exists && session.data().status === "CLOSED") rows.push({ session: dataOf(session), requests });
  }));
  const clearing = await Promise.all(tables.docs.map(dataOf)
    .filter((table) => table.seatingStatus === "NEEDS_CLEARING" && !table.activeTableSessionId && table.clearingSessionId)
    .map(async (table) => {
      const session = await db.collection("tableSessions").doc(table.clearingSessionId).get();
      return { table, session: session.exists ? dataOf(session) : null };
    }));
  return collectBranchIncidents({ scope, rows, clearing, settings: restaurant.data() ?? {}, nowMs });
}

export async function readBranchIncidents(db, uid, input) {
  if (!uid) fail("unauthenticated", "Staff authentication is required.");
  const scope = { restaurantId: String(input?.restaurantId ?? "").trim(), branchId: String(input?.branchId ?? "").trim() };
  if (Object.values(scope).some((id) => !id || id === "." || id === ".." || id.includes("/"))) fail("invalid-argument", "Restaurant and branch are required.");
  const profile = staffProfileFor((await db.collection("users").doc(uid).get()).data(), scope.restaurantId);
  if (!profile?.active || !(profile.role === "PLATFORM_ADMIN"
    || (profile.role === "RESTAURANT_OWNER" && Array.isArray(profile.restaurantIds) && profile.restaurantIds.includes(scope.restaurantId))
    || (profile.role === "SHIFT_MANAGER" && sameBranch(profile, scope)))) fail("permission-denied", "Caller cannot view these incidents.");
  const branch = (await db.collection("branches").doc(scope.branchId).get()).data();
  if (!branch || branch.restaurantId !== scope.restaurantId) fail("permission-denied", "Branch is outside this restaurant.");
  return loadBranchIncidents(db, scope);
}
