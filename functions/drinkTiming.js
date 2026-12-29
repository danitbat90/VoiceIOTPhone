export const DRINK_TIMINGS = ["NOW", "WITH_STARTERS", "WITH_MAINS"];
export const DRINK_COURSE_UNAVAILABLE = "That course is unavailable. Review drink timing.";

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
    && !task.isDrink && !task.serviceOrderId && foodCourse(task.course));
}

/** Only starters and mains can anchor a course-timed drink. */
export function foodCourse(value) {
  const course = courseOf(value);
  return course === "starter" || course === "main" ? course : null;
}

// Mirrors groupSubmitLines: a drink can only link to food in its own submitted order.
function submitGroupKey(line) {
  if (line.shared !== true) return "personal";
  const mode = line.allocationMode === "ALL" || line.allocationMode === "SUBSET" ? line.allocationMode : "";
  const ids = mode === "SUBSET" && Array.isArray(line.allocationParticipantIds)
    ? [...new Set(line.allocationParticipantIds.map((id) => String(id ?? "").trim()).filter(Boolean))].sort() : [];
  return `shared:${mode}:${ids.join(",")}`;
}

export function activeFoodCourses(tasks) {
  return [...new Set(tasks.filter((task) => !["SERVED", "CANCELLED"].includes(task.status))
    .map((task) => courseOf(task.course)))];
}

export function drinkTimingOptions(lines, activeCourses) {
  const drinks = lines.filter(isDrink);
  if (!drinks.length) return [];
  const groups = new Set(drinks.map(submitGroupKey));
  const current = new Set(lines.filter((line) => !isDrink(line) && foodCourse(line.course))
    .map((line) => `${submitGroupKey(line)}|${foodCourse(line.course)}`));
  return DRINK_TIMINGS.filter((timing) => {
    const course = courseForDrinkTiming(timing);
    return !course || activeCourses.includes(course)
      || [...groups].every((group) => current.has(`${group}|${course}`));
  });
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

// The voice agent must quote a clear timing choice rather than infer one from a
// generic confirmation. Normalization supports the six guest UI languages.
const SPOKEN_TIMING_LABELS = {
  NOW: ["now", "right now", "עכשיו", "כעת", "сейчас", "الآن", "الان", "ahora", "maintenant"],
  WITH_STARTERS: ["with starters", "with the starters", "with appetizers", "עם המנות הראשונות", "עם הראשונות", "с закусками", "مع المقبلات", "con los entrantes", "avec les entrées"],
  WITH_MAINS: ["with mains", "with the mains", "with main courses", "עם המנות העיקריות", "עם העיקריות", "с основными блюдами", "مع الأطباق الرئيسية", "con los principales", "avec les plats"],
};

function normalizedSpokenWords(value) {
  return String(value ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function containsSpokenPhrase(text, phrase) {
  return (" " + text + " ").includes(" " + normalizedSpokenWords(phrase) + " ");
}

export function spokenDrinkTiming(utterance) {
  const text = normalizedSpokenWords(utterance);
  if (!text || text.length > 500 || /[?؟]/u.test(utterance)
    || /(?:^|\s)(?:not|never|no|maybe|or|לא|אולי|או|не|или|нет|لا|أو|pas|peut etre|ou|quizas|sin)(?:$|\s)/u.test(text)) return null;
  const choices = Object.entries(SPOKEN_TIMING_LABELS)
    .filter(([, labels]) => labels.some((label) => containsSpokenPhrase(text, label)));
  return choices.length === 1 ? choices[0][0] : null;
}

export function applyExplicitDrinkTiming(lines, described, options, choice) {
  const { lineId, drinkTiming, guestUtterance, guestConfirmed } = choice ?? {};
  if (guestConfirmed !== true || typeof guestUtterance !== "string" || spokenDrinkTiming(guestUtterance) !== drinkTiming || !options.includes(drinkTiming)) {
    throw new Error("Ask the guest to explicitly choose one available drink timing.");
  }
  const drinks = described.filter(isDrink);
  const target = drinks.find((line) => line.lineId === lineId);
  if (!target) throw new Error("Choose a drink line from the current cart.");
  const text = normalizedSpokenWords(guestUtterance);
  const named = drinks.filter((line) => [line.name, ...(line.timingNames ?? [])].filter(Boolean)
    .some((name) => containsSpokenPhrase(text, name)));
  const unresolved = drinks.filter((line) => !options.includes(line.drinkTiming));
  // A bare option is safe only for one remaining drink, or a one-drink cart.
  // Distinct lines of the same drink must be selected explicitly in the UI.
  if ((named.length && (named.length !== 1 || named[0].lineId !== lineId))
    || (!named.length && drinks.length > 1 && (unresolved.length !== 1 || unresolved[0].lineId !== lineId))) {
    throw new Error("Ask which exact drink should use that timing, or choose it in the cart.");
  }
  return lines.map((line) => {
    if (line.lineId !== lineId) return line;
    const next = { ...line, drinkTiming };
    delete next.serviceOrderId;
    return next;
  });
}

/** A single submit-level option is not authorization for several unresolved drinks. */
export function resolveSubmittedDrinkTiming(drinks, options, requested) {
  // A stale explicit choice must be reviewed, never replaced by Now.
  const stale = Boolean(requested) && !options.includes(requested);
  const fallback = stale ? requested : options.length === 1 ? options[0] : drinks.length === 1 ? requested : null;
  return {
    fallback,
    unresolved: drinks.filter((line) => !options.includes(line.drinkTiming ?? fallback)),
  };
}
