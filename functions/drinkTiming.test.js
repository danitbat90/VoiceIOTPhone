import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyExplicitDrinkTiming,
  resolveSubmittedDrinkTiming,
  spokenDrinkTiming,
  courseForDrinkTiming,
  drinkHeldForCourse,
  drinkTimingOptions,
  isCourseTimedDrink,
  recordedDrinkTiming,
} from "./drinkTiming.js";

describe("drink timing helpers", () => {
  it("maps course-timed drinks to starters or mains", () => {
    assert.equal(courseForDrinkTiming("WITH_STARTERS"), "starter");
    assert.equal(courseForDrinkTiming("WITH_MAINS"), "main");
    assert.equal(courseForDrinkTiming("NOW"), null);
  });

  it("keeps the original recorded timing after release", () => {
    assert.equal(recordedDrinkTiming({
      originalTiming: "WITH_MAINS", serviceTiming: "WITH_MAINS", releaseAt: "NOW",
    }), "WITH_MAINS");
    assert.equal(recordedDrinkTiming({ serviceTiming: "WITH_STARTERS", releaseAt: "NOW" }), "WITH_STARTERS");
    assert.equal(recordedDrinkTiming({ releaseAt: "WITH_MAINS" }), "WITH_MAINS");
    assert.equal(recordedDrinkTiming({ releaseAt: "NOW" }), "NOW");
    assert.equal(isCourseTimedDrink({ serviceTiming: "WITH_MAINS", releaseAt: "NOW" }), true);
    assert.equal(drinkHeldForCourse({ releaseAt: "WITH_MAINS", status: "HELD" }), true);
    assert.equal(drinkHeldForCourse({ releaseAt: "NOW", serviceTiming: "WITH_MAINS" }), false);
  });

  it("does not offer a completed or unrelated course", () => {
    assert.deepEqual(drinkTimingOptions([{ course: "drink" }], []), ["NOW"]);
    assert.deepEqual(drinkTimingOptions([{ course: "drink" }], ["main"]), ["NOW", "WITH_MAINS"]);
    assert.deepEqual(drinkTimingOptions([{ course: "main" }, { course: "drink" }], []), ["NOW", "WITH_STARTERS", "WITH_MAINS"]);
  });
});

describe("explicit drink timing over Live Voice", () => {
  const options = ["NOW", "WITH_STARTERS", "WITH_MAINS"];
  const lines = [
    { lineId: "lemon", name: "Lemonade", course: "drink", drinkTiming: "WITH_MAINS", serviceOrderId: "old" },
    { lineId: "tea", name: "Tea", course: "drink" },
    { lineId: "soup", name: "Soup", course: "starter" },
  ];
  const select = (lineId, drinkTiming, guestUtterance, base = lines) => applyExplicitDrinkTiming(base, base, options, {
    lineId, drinkTiming, guestUtterance, guestConfirmed: true,
  });
  it("changes exactly the named drink and clears obsolete course linkage", () => {
    const next = select("lemon", "NOW", "Lemonade now.");
    assert.equal(next[0].drinkTiming, "NOW");
    assert.equal(next[0].serviceOrderId, undefined);
    assert.deepEqual(next.slice(1), lines.slice(1));
    const final = select("tea", "WITH_MAINS", "Tea with mains", next);
    assert.deepEqual(final.map((line) => line.drinkTiming), ["NOW", "WITH_MAINS", undefined]);
    assert.equal(resolveSubmittedDrinkTiming(final.slice(0, 2), options, "NOW").unresolved.length, 0);
  });
  it("does not infer line selection from a blanket timing", () => {
    const fresh = lines.map(({ drinkTiming, serviceOrderId, ...line }) => line);
    assert.throws(() => select("lemon", "NOW", "Now", fresh), /which exact drink/);
    assert.throws(() => select("lemon", "NOW", "Tea now", fresh), /which exact drink/);
    assert.throws(() => select("soup", "NOW", "Soup now", fresh), /drink line/);
    assert.equal(resolveSubmittedDrinkTiming(fresh.slice(0, 2), options, "NOW").unresolved.length, 2);
    assert.equal(resolveSubmittedDrinkTiming(fresh.slice(0, 2), ["NOW"], undefined).unresolved.length, 0);
    assert.equal(resolveSubmittedDrinkTiming(fresh.slice(0, 1), options, "NOW").unresolved.length, 0);
  });
  it("rejects uncertain, unsupported and mismatched choices", () => {
    for (const value of ["Maybe now", "not now", "With mains or now", "Now?", "yes"]) assert.equal(spokenDrinkTiming(value), null);
    assert.throws(() => select("lemon", "NOW", "Lemonade with mains"), /explicitly choose/);
    assert.throws(() => applyExplicitDrinkTiming(lines, lines, ["NOW"], {
      lineId: "tea", drinkTiming: "WITH_MAINS", guestUtterance: "Tea with mains", guestConfirmed: true,
    }), /explicitly choose/);
  });
  it("recognizes all six supported timing label languages", () => {
    for (const value of ["Now", "עכשיו", "Сейчас", "الآن", "Ahora", "Maintenant"]) assert.equal(spokenDrinkTiming(value), "NOW", value);
    assert.equal(spokenDrinkTiming("עם המנות הראשונות"), "WITH_STARTERS");
    assert.equal(spokenDrinkTiming("Con los principales"), "WITH_MAINS");
    assert.equal(spokenDrinkTiming("Avec les entrées"), "WITH_STARTERS");
  });
});
