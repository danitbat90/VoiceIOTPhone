import { courseOf, DRINK_COURSE_UNAVAILABLE, isDrink } from "./drinkTiming.js";
import { TableSessionError } from "./tableSession.js";
import { FieldValue } from "firebase-admin/firestore";

const diner = (order) => order.beneficiaryParticipantId || order.participantAuthUid;
const submittedAt = (order) => order.submittedAt?.toMillis?.() ?? 0;

// A partial Ready tap (e.g. just the steak, not its side) isn't a ready course.
export function courseState(tasks, orderId, course) {
  const live = tasks.filter((task) => task.orderId === orderId && courseOf(task.course) === course
    && !task.isDrink && !task.serviceOrderId && task.status !== "CANCELLED");
  return {
    exists: live.some((task) => task.primaryComponent),
    active: live.some((task) => task.primaryComponent && task.status !== "SERVED"),
    ready: live.some((task) => task.primaryComponent)
      && live.every((task) => task.status === "READY" || task.status === "SERVED"),
  };
}

export function linkDrink(timing, participantId, newOrderId, lines, orders, tasks, requestedOrderId, round = {}) {
  if (timing === "NOW") return { originalTiming: timing, serviceTiming: timing, releaseAt: "NOW" };
  if (!["WITH_STARTERS", "WITH_MAINS"].includes(timing)) {
    throw new TableSessionError("failed-precondition", DRINK_COURSE_UNAVAILABLE);
  }
  const course = timing === "WITH_STARTERS" ? "starter" : "main";
  const current = lines.some((line) => !isDrink(line) && courseOf(line.course) === course);
  const prior = orders.filter((order) => !order.shared && diner(order) === participantId
    && (!requestedOrderId || requestedOrderId === order.id)
    && courseState(tasks, order.id, course).active)
    .sort((a, b) => submittedAt(b) - submittedAt(a) || b.id.localeCompare(a.id));
  const roundHasCourse = round.lines?.some(line => !isDrink(line) && courseOf(line.course) === course);
  const currentId = current ? newOrderId : roundHasCourse ? round.foodOrderId : null;
  const serviceOrderId = requestedOrderId ? prior[0]?.id : currentId ?? prior[0]?.id;
  if (!serviceOrderId) throw new TableSessionError("failed-precondition", DRINK_COURSE_UNAVAILABLE);
  return {
    originalTiming: timing,
    serviceTiming: timing,
    serviceOrderId,
    serviceCourse: course,
    serviceParticipantId: participantId,
    releaseAt: courseState(tasks, serviceOrderId, course).ready ? "NOW" : timing,
  };
}

export function releaseReadyDrinks(tx, visit, foodTask, timestamp) {
  const course = courseOf(foodTask.course);
  if (foodTask.isDrink || !["starter", "main"].includes(course)) return [];
  const food = visit.orders.find((order) => order.id === foodTask.orderId);
  if (!food || !courseState(visit.tasks, food.id, course).ready) return [];
  const released = [];
  for (const task of visit.tasks) {
    if (task.status !== "HELD" || task.releaseAt === "NOW" || task.serviceOrderId !== food.id
      || task.serviceCourse !== course || task.serviceParticipantId !== diner(food)) continue;
    const drink = visit.orders.find((order) => order.id === task.orderId);
    if (!drink || diner(drink) !== diner(food)) continue;
    released.push(task.id);
    task.releaseAt = "NOW";
    task.status = task.approvalPending ? "HELD" : "PENDING";
    tx.update(task.ref, {
      status: task.status, releaseAt: "NOW", serviceTiming: task.serviceTiming, updatedAt: timestamp,
      preparationVersion: FieldValue.increment(1),
      ...(!task.approvalPending ? { eligibleAt: timestamp } : {}),
    });
  }
  return released;
}

// A cancelled course is not a Ready event. Never silently retarget its drinks
// to a later round. Reverse only work that has not started or been paid for.
export function reconcileLinkedDrinks(tx, visit, foodTask, cancelling) {
  const course = courseOf(foodTask.course);
  if (foodTask.isDrink || !["starter", "main"].includes(course)) return { changed: [], affected: [] };
  const food = visit.orders.find((order) => order.id === foodTask.orderId);
  if (!food) return { changed: [], affected: [] };
  const state = courseState(visit.tasks, food.id, course);
  if (state.ready || (cancelling && state.exists)) return { changed: [], affected: [] };
  const affected = new Set();
  const changed = [];
  const now = FieldValue.serverTimestamp();
  for (const task of visit.tasks) {
    if (task.status === "CANCELLED" || task.serviceOrderId !== food.id || task.serviceCourse !== course
      || task.serviceParticipantId !== diner(food) || (!cancelling && task.releaseAt !== "NOW")) continue;
    const order = visit.orders.find((entry) => entry.id === task.orderId);
    if (!order || diner(order) !== diner(food)) continue;
    const line = order.lines.find((entry) => entry.lineId === task.orderComponentId.split(":")[0]);
    if (!line) throw new TableSessionError("failed-precondition", "The linked drink is missing its order line.");
    const claimed = !["PENDING", "HELD"].includes(task.status)
      || line.shares?.some(share => share.status !== "OPEN")
      || [line, ...(line.modifiers ?? [])].some(entry => entry.quantityReserved || entry.quantityPaid);
    // Undoing a food pickup must not roll back work or money on an independent drink.
    if (claimed && !cancelling) continue;
    if (claimed || (cancelling && line.shares?.length)) {
      throw new TableSessionError("failed-precondition", "The linked drink has already been claimed or prepared.");
    }
    task.status = cancelling ? "CANCELLED" : "HELD";
    task.releaseAt = task.serviceTiming;
    const reason = "Linked course cancelled";
    if (cancelling) {
      for (const item of [line, ...(line.modifiers ?? [])]) item.quantityCancelled = item.quantity;
      line.rejectedReason = reason;
      task.approvalPending = false;
      if (task.hasAllergyDisclosure) tx.delete(visit.sessionRef.firestore.collection("allergyDisclosures").doc(task.id));
      affected.add(order);
    }
    tx.update(task.ref, { status: task.status, releaseAt: task.releaseAt, updatedAt: now,
      preparationVersion: FieldValue.increment(1), eligibleAt: FieldValue.delete(),
      ...(cancelling ? { approvalPending: false, cancelledAt: now, rejectedReason: reason, courseCancelled: true } : {}) });
    changed.push(task.id);
  }
  return { changed, affected };
}
