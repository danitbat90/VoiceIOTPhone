import { FieldValue } from "firebase-admin/firestore";
import {
  courseForDrinkTiming,
  courseOf,
  drinkHeldForCourse,
  isDrink,
  recordedDrinkTiming,
} from "./drinkTiming.js";
import { TableSessionError } from "./tableSession.js";

const diner = (order) => order?.beneficiaryParticipantId || order?.participantAuthUid;
const submittedAt = (order) => order?.submittedAt?.toMillis?.() ?? 0;

function foodCourseTasks(tasks, orderId, course) {
  return tasks.filter((task) => task.orderId === orderId && courseOf(task.course) === course
    && task.isDrink !== true && !isDrink(task) && !task.serviceOrderId && task.status !== "CANCELLED");
}

export function courseState(tasks, orderId, course) {
  const live = foodCourseTasks(tasks, orderId, course);
  return {
    exists: live.some((task) => task.primaryComponent),
    active: live.some((task) => task.primaryComponent && task.status !== "SERVED"),
    ready: live.some((task) => task.primaryComponent)
      && live.every((task) => task.status === "READY" || task.status === "SERVED"),
  };
}

function guestOwnsOrder(order, participantId) {
  return Boolean(order) && order.shared !== true && order.status !== "CANCELLED" && diner(order) === participantId;
}

function storedTiming(timing) {
  return {
    originalTiming: timing,
    serviceTiming: timing,
  };
}

export function linkDrink(timing, participantId, newOrderId, lines, orders, tasks, requestedOrderId, round = {}) {
  if (!["NOW", "WITH_STARTERS", "WITH_MAINS"].includes(timing)) {
    throw new TableSessionError("failed-precondition", "Choose an available drink timing before sending.");
  }
  if (timing === "NOW") return { ...storedTiming(timing), releaseAt: "NOW" };

  const course = courseForDrinkTiming(timing);
  const roundLines = round.lines ?? lines;
  const groupHasCourse = lines.some((line) => !isDrink(line) && courseOf(line.course) === course);
  const roundHasCourse = roundLines.some((line) => !isDrink(line) && courseOf(line.course) === course);
  const prior = orders.filter((order) => guestOwnsOrder(order, participantId)
    && (!requestedOrderId || requestedOrderId === order.id)
    && courseState(tasks, order.id, course).active)
    .sort((a, b) => submittedAt(b) - submittedAt(a) || String(b.id).localeCompare(String(a.id)));

  let serviceOrderId = "";
  if (requestedOrderId) {
    const requested = orders.find((order) => order.id === requestedOrderId);
    if (!guestOwnsOrder(requested, participantId) || !courseState(tasks, requestedOrderId, course).active) {
      throw new TableSessionError("failed-precondition", "That course is unavailable. Review drink timing.");
    }
    serviceOrderId = requestedOrderId;
  } else if (groupHasCourse) {
    serviceOrderId = newOrderId;
  } else if (roundHasCourse && round.foodOrderId) {
    serviceOrderId = round.foodOrderId;
  } else {
    serviceOrderId = prior[0]?.id ?? "";
  }

  if (!serviceOrderId) {
    throw new TableSessionError("failed-precondition", "That course is unavailable. Review drink timing.");
  }

  const readyNow = serviceOrderId !== newOrderId && courseState(tasks, serviceOrderId, course).ready;
  return {
    ...storedTiming(timing),
    serviceOrderId,
    serviceCourse: course,
    serviceParticipantId: participantId,
    releaseAt: readyNow ? "NOW" : timing,
  };
}

function drinkMatchesFood(task, food, course) {
  if (task.status === "CANCELLED" || recordedDrinkTiming(task) === "NOW") return false;
  if (task.serviceOrderId !== food.id || courseOf(task.serviceCourse) !== course) return false;
  if (task.serviceParticipantId && task.serviceParticipantId !== diner(food)) return false;
  const expected = course === "starter" ? "WITH_STARTERS" : "WITH_MAINS";
  return recordedDrinkTiming(task) === expected;
}

export function releaseReadyDrinks(tx, visit, foodTask, timestamp) {
  const course = courseOf(foodTask.course);
  if (foodTask.isDrink || isDrink(foodTask) || !["starter", "main"].includes(course)) return [];
  const food = visit.orders.find((order) => order.id === foodTask.orderId);
  if (!food || food.status === "CANCELLED" || !courseState(visit.tasks, food.id, course).ready) return [];
  const released = [];
  for (const task of visit.tasks) {
    if (task.status !== "HELD" || !drinkHeldForCourse(task) || !drinkMatchesFood(task, food, course)) continue;
    const drink = visit.orders.find((order) => order.id === task.orderId);
    if (!drink || diner(drink) !== diner(food)) continue;
    const timing = recordedDrinkTiming(task);
    task.originalTiming = timing;
    task.serviceTiming = timing;
    task.releaseAt = "NOW";
    task.status = task.approvalPending ? "HELD" : "PENDING";
    tx.update(task.ref, {
      status: task.status,
      releaseAt: "NOW",
      originalTiming: timing,
      serviceTiming: timing,
      updatedAt: timestamp,
      preparationVersion: FieldValue.increment(1),
      ...(!task.approvalPending ? { eligibleAt: timestamp } : {}),
    });
    released.push(task.id);
  }
  return released;
}

export function reconcileLinkedDrinks(tx, visit, foodTask, cancelling) {
  const course = courseOf(foodTask.course);
  if (foodTask.isDrink || isDrink(foodTask) || !["starter", "main"].includes(course)) {
    return { changed: [], affected: [] };
  }
  const food = visit.orders.find((order) => order.id === foodTask.orderId);
  if (!food) return { changed: [], affected: [] };
  const state = courseState(visit.tasks, food.id, course);
  if (state.ready || (cancelling && state.exists)) return { changed: [], affected: [] };
  const affected = new Set();
  const changed = [];
  const now = FieldValue.serverTimestamp();
  for (const task of visit.tasks) {
    if (task.status === "CANCELLED" || !drinkMatchesFood(task, food, course)) continue;
    if (!cancelling && task.releaseAt !== "NOW") continue;
    const order = visit.orders.find((entry) => entry.id === task.orderId);
    if (!order || diner(order) !== diner(food)) continue;
    const line = order.lines.find((entry) => entry.lineId === String(task.orderComponentId ?? "").split(":")[0]);
    if (!line || !["PENDING", "HELD"].includes(task.status) || line.shares?.length
      || [line, ...(line.modifiers ?? [])].some((entry) => entry.quantityReserved || entry.quantityPaid)) {
      throw new TableSessionError("failed-precondition", "The linked drink has already been claimed or prepared.");
    }
    const timing = recordedDrinkTiming(task);
    task.status = cancelling ? "CANCELLED" : "HELD";
    task.releaseAt = timing;
    task.originalTiming = timing;
    task.serviceTiming = timing;
    const reason = "Linked course cancelled";
    if (cancelling) {
      for (const item of [line, ...(line.modifiers ?? [])]) item.quantityCancelled = item.quantity;
      line.rejectedReason = reason;
      task.approvalPending = false;
      if (task.hasAllergyDisclosure) tx.delete(visit.sessionRef.firestore.collection("allergyDisclosures").doc(task.id));
      affected.add(order);
    }
    tx.update(task.ref, {
      status: task.status,
      releaseAt: timing,
      originalTiming: timing,
      serviceTiming: timing,
      updatedAt: now,
      preparationVersion: FieldValue.increment(1),
      eligibleAt: FieldValue.delete(),
      ...(cancelling ? { approvalPending: false, cancelledAt: now, rejectedReason: reason, courseCancelled: true } : {}),
    });
    changed.push(task.id);
  }
  return { changed, affected };
}
