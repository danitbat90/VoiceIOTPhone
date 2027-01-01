import { FieldValue } from "firebase-admin/firestore";
import { TableSessionError } from "./tableSession.js";
import { courseOf, DRINK_TIMINGS, drinkHeldForCourse, isDrink } from "./drinkTiming.js";
import { effectiveStationType, STATION_TYPES, storedStationType } from "./stationType.js";

const stale = () => {
  throw new TableSessionError("failed-precondition", "The card changed. Refresh the station and try again.");
};

function heading(task) {
  const drink = task.isDrink ?? (isDrink(task) || /(?:^|\s)(bar|בר)(?:\s|$)/i.test(task.preparationStationNameSnapshot));
  if (drink) return ["WITH_MAINS", "WITH_STARTERS"].includes(task.serviceTiming || task.releaseAt)
    ? task.serviceTiming || task.releaseAt : "NOW";
  const course = courseOf(task.course);
  return course === "starter" ? course : ["dessert", "desserts"].includes(course) ? "dessert" : "main";
}

/** Must match `ticketHeading` in `apps/manager-console/src/stationTickets.ts`. */
function stationHeading(task, type) {
  if (type === "BAR") {
    for (const value of [task.originalTiming, task.serviceTiming, task.releaseAt]) {
      const timing = String(value ?? "").trim();
      if (DRINK_TIMINGS.includes(timing)) return timing;
    }
    return "NOW";
  }
  const course = courseOf(task.course);
  return course === "starter" ? course : ["dessert", "desserts"].includes(course) ? "dessert" : "main";
}

/** A legacy untyped station keeps the mode its tablet was paired with. */
function boardType(task, device, station) {
  return storedStationType(station?.stationType)
    ?? (device ? device.mode : effectiveStationType(station ?? { name: task.preparationStationNameSnapshot }));
}

/** Identifies the remake a task belongs to. Each remake is its own card; ordinary work has no key. */
function remakeKey(task) {
  const flagged = task.remake === true || task.remakeFlag === true || task.isRemake === true
    || (typeof task.remakeReason === "string" && task.remakeReason.trim() !== "");
  if (!flagged) return "";
  const component = String(task.orderComponentId ?? "");
  const at = component.lastIndexOf(":remake:");
  const id = (typeof task.remakeId === "string" && task.remakeId) || (at >= 0 ? component.slice(at + 8) : "");
  return id ? `remake:${id}` : `remake:${task.orderId ?? ""}/${component.split(":")[0]}`;
}

export function parseCard(data) {
  const { action, tasks, sessionId, batchId = "" } = data;
  if (!["READY", "SERVED", "UNDO_READY", "UNDO_SERVED"].includes(action)
    || typeof sessionId !== "string" || !sessionId || sessionId.includes("/")
    || typeof batchId !== "string" || !Array.isArray(tasks) || !tasks.length || tasks.length > 400
    || tasks.some((row) => typeof row?.taskId !== "string" || !row.taskId || row.taskId.includes("/")
      || !Number.isSafeInteger(row.version) || row.version < 0)
    || new Set(tasks.map((row) => row.taskId)).size !== tasks.length) {
    throw new TableSessionError("invalid-argument", "An action, visit and unique versioned tasks are required.");
  }
  return { action, sessionId, batchId, tasks, runner: action === "SERVED" || action === "UNDO_SERVED" };
}

// Validate the entire visible card against the same snapshot that will be written.
// Version checks distinguish a retry from an old tap after a recall/re-dispatch.
export function resolveCard(visit, card, device, station = null) {
  const { action, tasks, batchId, runner } = card;
  const byId = new Map(visit.tasks.map((task) => [task.id, task]));
  const rows = tasks.map(({ taskId }) => byId.get(taskId));
  if (rows.some((row) => !row || row.approvalPending || row.approvalRejected
    || !visit.orders.some((order) => order.id === row.orderId && order.status !== "CANCELLED"))) stale();
  const first = rows[0];
  if (device && (runner ? device.mode !== "RUNNERS" :
    !STATION_TYPES.includes(device.mode)
    || !device.stationId || rows.some((row) => row.preparationStationId !== device.stationId))) {
    throw new TableSessionError("permission-denied", "This device cannot update that card.");
  }
  // Preparation cards follow the station board; Runner pickups keep their own grouping.
  const routed = !runner && Boolean(first.preparationStationId);
  const type = routed ? boardType(first, device, station) : null;
  const groupOf = routed ? (task) => stationHeading(task, type) : heading;
  const group = groupOf(first);
  const replay = rows.every((row, index) => row.preparationVersion === tasks[index].version + 1
    && row.lastCardAction === action && row.lastCardId === first.lastCardId
    && row.lastCardSize === rows.length && row.lastCardSource === batchId);
  if (replay) return { rows, replay: true };
  // Both server timestamps come from the same transaction only when this pickup
  // settled the visit. A later payment or another pickup cannot authorize undo.
  const session = visit.session;
  const reopening = action === "UNDO_SERVED" && Boolean(batchId)
    && session.status === "CLOSED" && session.autoSettled === true && session.closureType === "NORMAL"
    && session.paidMinor > 0 && session.outstandingMinor === 0 && session.reservedMinor === 0
    && rows.every(row => row.lastCardAction === "SERVED" && row.lastCardId === batchId
      && session.closedAt?.isEqual?.(row.servedAt) === true);
  if ((!reopening && session.status !== "OPEN") || rows.some((row, index) =>
    (row.preparationVersion ?? 0) !== tasks[index].version)) stale();
  const expected = visit.tasks.filter((task) => {
    if (task.approvalPending || task.approvalRejected || groupOf(task) !== group) return false;
    // A batch formed before remakes were split stays whole so it can still be served or undone.
    if (!batchId && remakeKey(task) !== remakeKey(first)) return false;
    if (action === "READY") return !batchId && task.preparationStationId === first.preparationStationId
      && ["PENDING", "IN_PROGRESS"].includes(task.status) && !drinkHeldForCourse(task);
    if (task.status !== (action === "UNDO_SERVED" ? "SERVED" : "READY")) return false;
    const source = action === "UNDO_SERVED" ? task.servedBatchId : task.readyBatchId;
    return batchId ? source === batchId : !source && task.orderId === first.orderId
      && task.preparationStationId === first.preparationStationId;
  });
  const ids = new Set(expected.map((task) => task.id));
  if (rows.length !== ids.size || rows.some((task) => !ids.has(task.id))) stale();
  return { rows, replay: false, reopening };
}

export function applyCard(tx, rows, card, id, now) {
  for (const task of rows) {
    let patch;
    switch (card.action) {
      case "READY":
        patch = { status: "READY", priorStatus: task.status, readyAt: now, readyBatchId: id };
        break;
      case "SERVED":
        patch = { status: "SERVED", servedAt: now, servedBatchId: id };
        break;
      case "UNDO_READY":
        patch = { status: task.priorStatus === "IN_PROGRESS" ? "IN_PROGRESS" : "PENDING",
          readyAt: FieldValue.delete(), readyBatchId: FieldValue.delete(), priorStatus: FieldValue.delete() };
        break;
      case "UNDO_SERVED":
        patch = { status: "READY", servedAt: FieldValue.delete(), servedBatchId: FieldValue.delete() };
        break;
    }
    task.status = patch.status;
    tx.update(task.ref, { ...patch, updatedAt: now, preparationVersion: (task.preparationVersion ?? 0) + 1,
      lastCardId: id, lastCardSize: rows.length, lastCardAction: card.action, lastCardSource: card.batchId });
  }
}
