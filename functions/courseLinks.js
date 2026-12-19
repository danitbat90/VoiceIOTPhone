import { courseOf, isDrink } from "./drinkTiming.js";
import { TableSessionError } from "./tableSession.js";

const diner = (order) => order.beneficiaryParticipantId || order.participantAuthUid;
const submittedAt = (order) => order.submittedAt?.toMillis?.() ?? 0;

// A partial Ready tap (e.g. just the steak, not its side) isn't a ready course.
function courseState(tasks, orderId, course) {
  const live = tasks.filter((task) => task.orderId === orderId && courseOf(task.course) === course
    && !task.isDrink && !task.serviceOrderId && task.status !== "CANCELLED");
  return {
    active: live.some((task) => task.primaryComponent && task.status !== "SERVED"),
    ready: live.some((task) => task.primaryComponent)
      && live.every((task) => task.status === "READY" || task.status === "SERVED"),
  };
}

export function linkDrink(timing, participantId, newOrderId, lines, orders, tasks, requestedOrderId) {
  if (timing === "NOW") return { serviceTiming: timing, releaseAt: "NOW" };
  const course = timing === "WITH_STARTERS" ? "starter" : "main";
  const current = lines.some((line) => !isDrink(line) && line.course === course);
  const prior = orders.filter((order) => !order.shared && diner(order) === participantId
    && (!requestedOrderId || requestedOrderId === order.id)
    && courseState(tasks, order.id, course).active)
    .sort((a, b) => submittedAt(b) - submittedAt(a) || b.id.localeCompare(a.id));
  const serviceOrderId = current && !requestedOrderId ? newOrderId : prior[0]?.id;
  if (!serviceOrderId) throw new TableSessionError("failed-precondition", "That course is unavailable. Review drink timing.");
  return {
    serviceTiming: timing,
    serviceOrderId,
    serviceCourse: course,
    serviceParticipantId: participantId,
    releaseAt: courseState(tasks, serviceOrderId, course).ready ? "NOW" : timing,
  };
}

export function releaseReadyDrinks(tx, visit, foodTask, timestamp) {
  const course = courseOf(foodTask.course);
  if (foodTask.isDrink || !["starter", "main"].includes(course)) return;
  const food = visit.orders.find((order) => order.id === foodTask.orderId);
  if (!food || !courseState(visit.tasks, food.id, course).ready) return;
  for (const task of visit.tasks) {
    if (task.status !== "HELD" || task.releaseAt === "NOW" || task.serviceOrderId !== food.id
      || task.serviceCourse !== course || task.serviceParticipantId !== diner(food)) continue;
    const drink = visit.orders.find((order) => order.id === task.orderId);
    if (!drink || diner(drink) !== diner(food)) continue;
    task.releaseAt = "NOW";
    task.status = task.approvalPending ? "HELD" : "PENDING";
    tx.update(task.ref, {
      status: task.status, releaseAt: "NOW", updatedAt: timestamp,
      ...(!task.approvalPending ? { eligibleAt: timestamp } : {}),
    });
  }
}
