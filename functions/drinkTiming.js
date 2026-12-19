export const DRINK_TIMINGS = ["NOW", "WITH_STARTERS", "WITH_MAINS"];

export function courseOf(value) {
  const course = String(value ?? "").trim().toLowerCase();
  if (course === "starters") return "starter";
  if (course === "mains") return "main";
  return course;
}

export function isDrink(line) {
  return line.alcohol === true || ["drink", "drinks", "beverage"].includes(courseOf(line.course));
}

export function guestCourseTasks(orders, tasks, uid) {
  const ids = new Set(orders.filter((order) =>
    order.shared !== true && order.status !== "CANCELLED"
    && (order.beneficiaryParticipantId || order.participantAuthUid) === uid
  ).map((order) => order.id));
  return tasks.filter((task) => ids.has(task.orderId) && task.primaryComponent
    && ["starter", "main"].includes(courseOf(task.course)));
}

export function activeFoodCourses(tasks) {
  return [...new Set(tasks.filter((task) => !["SERVED", "CANCELLED"].includes(task.status))
    .map((task) => courseOf(task.course)))];
}

export function drinkTimingOptions(lines, activeCourses) {
  if (!lines.some(isDrink)) return [];
  if (lines.some((line) => !isDrink(line))) return [...DRINK_TIMINGS];
  return DRINK_TIMINGS.filter((timing) => timing === "NOW"
    || activeCourses.includes(timing === "WITH_STARTERS" ? "starter" : "main"));
}

export function courseForDrinkTiming(timing) {
  if (timing === "WITH_STARTERS") return "starter";
  if (timing === "WITH_MAINS") return "main";
  return null;
}

export function recordedDrinkTiming(task) {
  for (const value of [task?.originalTiming, task?.serviceTiming, task?.drinkTiming, task?.releaseAt]) {
    const timing = String(value ?? "").trim();
    if (DRINK_TIMINGS.includes(timing)) return timing;
  }
  return "NOW";
}

export function isCourseTimedDrink(task) {
  return recordedDrinkTiming(task) !== "NOW";
}

export function drinkHeldForCourse(task) {
  const releaseAt = String(task?.releaseAt ?? "").trim();
  return releaseAt === "WITH_STARTERS" || releaseAt === "WITH_MAINS";
}
