import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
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
