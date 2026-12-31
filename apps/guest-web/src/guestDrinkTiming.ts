import { spokenDrinkTiming } from "../../../functions/drinkTiming.js";
import type { GuestCartLine, GuestDrinkTiming, GuestMenuItem, GuestTableBill } from "./entryFlow";

type FoodCourse = "starter" | "main";
const TIMING_COURSES: Array<[GuestDrinkTiming, FoodCourse]> = [["WITH_STARTERS", "starter"], ["WITH_MAINS", "main"]];

export function availableDrinkTimings(
  cart: GuestCartLine[],
  items: Array<GuestMenuItem | undefined>,
  activeCourses: readonly string[] = [],
): GuestDrinkTiming[] {
  if (!cart.some((_, index) => items[index]?.isDrink)) return [];
  const current = new Set(items.filter(item => !item?.isDrink).map(item => item?.course));
  return ["NOW", ...TIMING_COURSES.filter(([, course]) => activeCourses.includes(course)
    || current.has(course)).map(([timing]) => timing)];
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

export function matchDrinkTiming(
  text: string,
  choices: ReadonlyArray<readonly [GuestDrinkTiming, string]>,
): GuestDrinkTiming | undefined {
  if (/[?؟]/u.test(text)) return;
  const input = normalized(text);
  const exact = choices.find(([, label]) => normalized(label) === input);
  if (exact) return exact[0];
  const timing = spokenDrinkTiming(text);
  if (!timing || !choices.some(([value]) => value === timing)) return;
  // Only a timing answer may update the cart. A menu question can contain “now”.
  const bare = input.replace(/^(?:please|bring it|serve it|por favor|בבקשה) /u, "")
    .replace(/ (?:please|thanks|thank you|por favor|s il vous plait|בבקשה|תודה|пожалуйста|من فضلك)$/u, "");
  const phrase = choices.find(([value]) => value === timing)?.[1];
  if (bare === normalized(phrase ?? "") || /^(?:right now|with (?:the )?(?:starters|mains|appetizers|main courses)|עם הראשונה|עם העיקרית)$/u.test(bare)) return timing;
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
