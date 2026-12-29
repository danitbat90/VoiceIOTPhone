import { courseForDrinkTiming, drinkHeldForCourse } from "./drinkTiming.js";
import { sharesFor } from "./payments/allocations.js";

const MAX_ORDERS = 100;
const MAX_TASKS = 800;
const MAX_ITEMS = 80;
const IN_CHUNK = 30;
const ORDER_STATUSES = new Set(["SUBMITTED", "SERVED", "CANCELLED"]);
const REMAKE_BILLING = { ONCE: "FREE_REMAKE", TWICE: "CHARGED_AGAIN", NONE: "NOT_CHARGED" };

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function docId(value) {
  const id = text(value);
  if (!id || id.length > 200 || id.includes("/") || id === "." || id === "..") throw new Error("Invalid order status scope.");
  return id;
}

function rows(snapshot, max) {
  if (!snapshot || !Array.isArray(snapshot.docs)) throw new Error("Order status query returned no result.");
  if (snapshot.docs.length > max) throw new Error("Order status query is too large.");
  return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
}

/** Throws unless a repeated query returned the same documents at the same Firestore versions. */
function assertUnchanged(before, after) {
  if (!after || !Array.isArray(after.docs) || after.docs.length !== before.docs.length) {
    throw new Error("Order status changed during the lookup.");
  }
  const versions = new Map(after.docs.map((doc) => [doc.id, doc.updateTime]));
  for (const doc of before.docs) {
    const version = versions.get(doc.id);
    if (!version || typeof doc.updateTime?.isEqual !== "function" || !doc.updateTime.isEqual(version)) {
      throw new Error("Order status changed during the lookup.");
    }
  }
}

function millis(value) {
  return typeof value?.toMillis === "function" ? value.toMillis() : 0;
}

function isRemakeTask(task) {
  return task.remake === true || task.remakeFlag === true || task.isRemake === true
    || String(task.orderComponentId ?? "").includes(":remake:");
}

function remakeIdOf(task) {
  const component = String(task.orderComponentId ?? "");
  const at = component.lastIndexOf(":remake:");
  return text(task.remakeId) || (at >= 0 ? component.slice(at + 8) : "");
}

function units(value) {
  const quantity = Number(value);
  return Number.isInteger(quantity) && quantity > 0 ? quantity : 0;
}

function optionNames(components) {
  return components.filter((entry) => entry.status !== "CANCELLED")
    .map((entry) => text(entry.nameSnapshot))
    .filter(Boolean);
}

/** Guest-facing state of one dish from its own primary preparation task. */
function dishState(task, components) {
  if (!task) return { kind: "UNVERIFIED" };
  if (task.courseCancelled === true) return { kind: "CANCELLED" };
  if (task.approvalRejected === true) return { kind: "REJECTED" };
  if (task.status === "CANCELLED") return { kind: "CANCELLED" };
  const live = [task, ...components.filter((component) => component.status !== "CANCELLED")];
  if (live.some((component) => component.approvalPending === true)) {
    return task.status === "HELD" ? { kind: "STATUS", status: "WAITING_FOR_APPROVAL" } : { kind: "UNVERIFIED" };
  }
  switch (task.status) {
    case "HELD":
      return drinkHeldForCourse(task)
        ? { kind: "STATUS", status: "SENT", withCourse: courseForDrinkTiming(text(task.releaseAt)) }
        : { kind: "UNVERIFIED" };
    case "PENDING":
    case "IN_PROGRESS":
      return { kind: "STATUS", status: "SENT" };
    case "READY":
      return { kind: "STATUS", status: "READY" };
    case "SERVED":
      return { kind: "STATUS", status: "SERVED" };
    default:
      return { kind: "UNVERIFIED" };
  }
}

function remakeBilling(order, remakeId, task) {
  if (task.remakeCharge == null || task.remakeCharge === "") return { billing: "UNDECIDED", line: null };
  const billing = REMAKE_BILLING[task.remakeCharge];
  if (!billing) return { billing: null, line: null };
  if (task.remakeCharge !== "TWICE") return { billing, line: null };
  const extraId = `remake-${remakeId}`.slice(0, 80);
  const line = asArray(order.lines).find((entry) => entry.lineId === extraId && entry.remakeOf) ?? null;
  return { billing: line ? billing : null, line };
}

function projectOrder(order, tasks, visible, out) {
  const ordinary = tasks.filter((task) => !isRemakeTask(task));
  const remakes = tasks.filter(isRemakeTask);
  const seen = new Set();
  for (const line of asArray(order.lines)) {
    // A priced remake's billing line has no preparation of its own; the remake task reports it.
    if (line.remakeOf) continue;
    const lineId = text(line.lineId);
    if (!lineId || seen.has(lineId)) throw new Error("Order line identity is invalid.");
    seen.add(lineId);
    const name = text(line.nameSnapshot);
    if (!name) throw new Error("Order line name is missing.");
    const base = { menuItemId: text(line.menuItemId), name, shared: order.shared === true };
    const primaries = ordinary.filter((task) => task.orderComponentId === lineId && task.primaryComponent === true);
    const task = primaries.length === 1 ? primaries[0] : null;
    const components = ordinary.filter((entry) => String(entry.orderComponentId ?? "").startsWith(`${lineId}:`));
    const quantity = units(task?.quantity) || units(line.quantity);
    if (visible(line)) {
      let state = dishState(task, components);
      if (!primaries.length && text(line.rejectedReason) && Number(line.quantityCancelled ?? 0) >= Number(line.quantity ?? 0)) {
        state = { kind: line.rejectedReason === "Linked course cancelled" ? "CANCELLED" : "REJECTED" };
      }
      if (order.status === "CANCELLED" && state.kind === "STATUS") state = { kind: "UNVERIFIED" };
      pushDish(out, { ...base, options: optionNames(components), quantity }, state);
    }

    const remakeGroups = new Map();
    for (const entry of remakes) {
      const component = String(entry.orderComponentId ?? "");
      if (!component.startsWith(`${lineId}:`)) continue;
      const remakeId = remakeIdOf(entry);
      if (!remakeId) throw new Error("Remake identity is missing.");
      if (!remakeGroups.has(remakeId)) remakeGroups.set(remakeId, []);
      remakeGroups.get(remakeId).push(entry);
    }
    const ordered = [...remakeGroups.entries()].sort(([, a], [, b]) => millis(a[0].createdAt) - millis(b[0].createdAt));
    for (const [remakeId, group] of ordered) {
      const heads = group.filter((entry) => entry.primaryComponent === true);
      const head = heads.length === 1 ? heads[0] : null;
      const charge = head ? remakeBilling(order, remakeId, head) : { billing: null, line: null };
      if (!visible(charge.line ?? line)) continue;
      const parts = group.filter((entry) => entry.primaryComponent !== true);
      let remakeState = dishState(head, parts);
      if (order.status === "CANCELLED" && remakeState.kind === "STATUS") remakeState = { kind: "UNVERIFIED" };
      pushDish(out, {
        ...base,
        options: optionNames(parts),
        quantity: units(head?.quantity) || quantity,
        remake: true,
        ...(charge.billing ? { remakeBilling: charge.billing } : {}),
      }, remakeState);
    }
  }
}

function pushDish(out, dish, state) {
  if (!dish.quantity) throw new Error("Order line quantity is invalid.");
  if (state.kind === "STATUS") {
    out.items.push({ ...dish, status: state.status, ...(state.withCourse ? { withCourse: state.withCourse } : {}) });
  } else if (state.kind === "REJECTED") out.rejected.push(dish);
  else if (state.kind === "CANCELLED") out.cancelled.push(dish);
  else out.unverified.push(dish);
}

/**
 * Reads the submitted dishes of one seated guest on the current visit.
 * Throws when the visit or its records cannot be verified.
 */
export async function loadGuestOrderStatus(db, scope) {
  const sessionId = docId(scope?.tableSessionId);
  const participantId = docId(scope?.participantId);
  const restaurantId = docId(scope?.restaurantId);
  const branchId = docId(scope?.branchId);
  const tableId = docId(scope?.tableId);
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const [sessionSnap, participantSnap, tableSnap] = await Promise.all([
    sessionRef.get(),
    sessionRef.collection("participants").doc(participantId).get(),
    db.collection("tables").doc(tableId).get(),
  ]);
  const session = sessionSnap.exists ? sessionSnap.data() : null;
  const participant = participantSnap.exists ? participantSnap.data() : null;
  const table = tableSnap.exists ? tableSnap.data() : null;
  if (!session || session.status !== "OPEN" || session.restaurantId !== restaurantId
    || session.branchId !== branchId || session.tableId !== tableId) {
    throw new Error("The visit is not active.");
  }
  if (!participant || participant.authUid !== participantId || participant.source === "STAFF_ENTRY"
    || (participant.tableSessionId && participant.tableSessionId !== sessionId)
    || (participant.restaurantId && participant.restaurantId !== restaurantId)
    || (participant.branchId && participant.branchId !== branchId)
    || (participant.tableId && participant.tableId !== tableId)) {
    throw new Error("This guest is not seated at this visit.");
  }
  if (!table || table.restaurantId !== restaurantId || table.branchId !== branchId
    || (table.activeTableSessionId && table.activeTableSessionId !== sessionId)) {
    throw new Error("The visit is not active.");
  }

  const sameVisit = (row) => row.restaurantId === restaurantId && row.branchId === branchId && row.tableSessionId === sessionId;
  const visitOrders = db.collection("orders").where("tableSessionId", "==", sessionId);
  const orderQueries = [
    visitOrders.where("participantAuthUid", "==", participantId).limit(MAX_ORDERS + 1),
    visitOrders.where("beneficiaryParticipantId", "==", participantId).limit(MAX_ORDERS + 1),
    visitOrders.where("shared", "==", true).limit(MAX_ORDERS + 1),
  ];
  const orderSnaps = await Promise.all(orderQueries.map((query) => query.get()));
  const byId = new Map();
  for (const snap of orderSnaps) {
    for (const order of rows(snap, MAX_ORDERS)) {
      if (sameVisit(order)) byId.set(order.id, order);
    }
  }
  const candidates = [...byId.values()]
    .filter((order) => order.status !== "DRAFT")
    .filter((order) => order.shared === true
      || (text(order.beneficiaryParticipantId) || text(order.participantAuthUid)) === participantId)
    .sort((a, b) => millis(a.submittedAt) - millis(b.submittedAt) || a.id.localeCompare(b.id));
  if (candidates.length > MAX_ORDERS) throw new Error("Order status query is too large.");

  let roster = [];
  if (candidates.some((order) => order.shared === true)) {
    const members = await sessionRef.collection("participants").get();
    roster = rows(members, 500).map((member) => member.id);
  }
  const visibility = (order) => (line) => order.shared !== true
    || sharesFor(order, line, roster).some((share) => share.participantId === participantId);
  const orders = candidates.filter((order) => asArray(order.lines).some(visibility(order)));
  if (orders.some((order) => !ORDER_STATUSES.has(order.status))) throw new Error("Unknown order state.");

  const chunks = [];
  for (let index = 0; index < orders.length; index += IN_CHUNK) {
    chunks.push(orders.slice(index, index + IN_CHUNK).map((order) => order.id));
  }
  const tasksByOrder = new Map(orders.map((order) => [order.id, []]));
  const taskReads = [];
  let taskCount = 0;
  for (const ids of chunks) {
    const remaining = MAX_TASKS - taskCount;
    const query = db.collection("preparationTasks")
      .where("tableSessionId", "==", sessionId)
      .where("orderId", "in", ids)
      .limit(remaining + 1);
    const snap = await query.get();
    const tasks = rows(snap, remaining);
    taskCount += tasks.length;
    taskReads.push({ query, snap });
    for (const task of tasks) {
      if (sameVisit(task)) tasksByOrder.get(task.orderId)?.push(task);
    }
  }

  // Every earlier read must still hold after the last task batch, so all snapshots describe one moment.
  const earlier = [
    ...orderQueries.map((query, index) => ({ query, snap: orderSnaps[index] })),
    ...taskReads.slice(0, -1),
  ];
  const again = await Promise.all(earlier.map(({ query }) => query.get()));
  earlier.forEach(({ snap }, index) => assertUnchanged(snap, again[index]));

  const out = { items: [], rejected: [], cancelled: [], unverified: [] };
  for (const order of orders) projectOrder(order, tasksByOrder.get(order.id), visibility(order), out);
  const total = out.items.length + out.rejected.length + out.cancelled.length + out.unverified.length;
  if (total > MAX_ITEMS) throw new Error("Too many order items.");
  return out;
}
