import { describe, expect, it } from "vitest";
import { matchNamedDrinkTiming } from "./guestDrinkTiming";

const drinks = [{ lineId: "lemon", names: ["Lemonade", "לימונדה"] }, { lineId: "tea", names: ["Tea", "תה"] }];
const timings = [["NOW", "Now"], ["WITH_MAINS", "With mains"]] as const;

describe("typed drink timing choice", () => {
  it("matches a unique named drink and label without altering another line", () => {
    expect(matchNamedDrinkTiming("Lemonade now", drinks, timings)).toEqual({ lineId: "lemon", timing: "NOW" });
    expect(matchNamedDrinkTiming("With mains, tea", drinks, timings)).toEqual({ lineId: "tea", timing: "WITH_MAINS" });
    expect(matchNamedDrinkTiming("תה עכשיו", drinks, [["NOW", "עכשיו"]])).toEqual({ lineId: "tea", timing: "NOW" });
  });
  it("rejects bare, ambiguous and uncertain text", () => {
    expect(matchNamedDrinkTiming("now", drinks, timings)).toBeUndefined();
    expect(matchNamedDrinkTiming("Tea now?", drinks, timings)).toBeUndefined();
    expect(matchNamedDrinkTiming("Tea now", [...drinks, { lineId: "tea2", names: ["Tea"] }], timings)).toBeUndefined();
    expect(matchNamedDrinkTiming("Tea with starters", drinks, timings)).toBeUndefined();
  });
});
