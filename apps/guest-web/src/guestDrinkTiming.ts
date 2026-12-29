import type { GuestCartLine, GuestDrinkTiming, GuestMenuItem, GuestTableBill } from "./entryFlow";

type FoodCourse = "starter" | "main";
const TIMING_COURSES: Array<[GuestDrinkTiming, FoodCourse]> = [["WITH_STARTERS", "starter"], ["WITH_MAINS", "main"]];

// Mirrors functions/drinkTiming.js so the cart offers only choices submission accepts.
function submitGroupKey(line: GuestCartLine): string {
  if (line.shared !== true) return "personal";
  const mode = line.allocationMode === "ALL" || line.allocationMode === "SUBSET" ? line.allocationMode : "";
  const ids = mode === "SUBSET"
    ? [...new Set((line.allocationParticipantIds ?? []).map((id) => String(id ?? "").trim()).filter(Boolean))].sort() : [];
  return `shared:${mode}:${ids.join(",")}`;
}

export function availableDrinkTimings(
  cart: GuestCartLine[],
  items: Array<GuestMenuItem | undefined>,
  activeCourses: readonly string[] = [],
): GuestDrinkTiming[] {
  const groups = new Set(cart.filter((_, index) => items[index]?.isDrink === true).map(submitGroupKey));
  if (!groups.size) return [];
  const current = new Set(cart.flatMap((line, index) => {
    const item = items[index];
    return item && item.isDrink !== true && item.course ? [`${submitGroupKey(line)}|${item.course}`] : [];
  }));
  return ["NOW", ...TIMING_COURSES.filter(([, course]) => activeCourses.includes(course)
    || [...groups].every((group) => current.has(`${group}|${course}`))).map(([timing]) => timing)];
}

export function staleCourseTarget(line: GuestCartLine, targets: GuestTableBill["activeCourseTargets"]): boolean {
  if (!line.serviceOrderId || !targets || !line.drinkTiming || line.drinkTiming === "NOW") return false;
  const course = line.drinkTiming === "WITH_STARTERS" ? "starter" : "main";
  return !targets.some((target) => target.orderId === line.serviceOrderId && target.course === course);
}

export function drinkCourseUnavailable(error: unknown): boolean {
  return error instanceof Error && error.message.includes("That course is unavailable. Review drink timing.");
}

function normalized(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Only a unique exact name and available label form a typed per-line choice. */
export function matchNamedDrinkTiming(
  text: string,
  drinks: Array<{ lineId: string; names: string[] }>,
  choices: ReadonlyArray<readonly [GuestDrinkTiming, string]>,
): { lineId: string; timing: GuestDrinkTiming } | undefined {
  if (/[?؟]/u.test(text)) return undefined;
  const input = normalized(text);
  const matches = drinks.flatMap(({ lineId, names }) => choices
    .filter(([, label]) => names.some((name) => {
      const item = normalized(name);
      const timing = normalized(label);
      return Boolean(item && timing) && (input === item + " " + timing || input === timing + " " + item);
    }))
    .map(([timing]) => ({ lineId, timing })));
  return matches.length === 1 ? matches[0] : undefined;
}
