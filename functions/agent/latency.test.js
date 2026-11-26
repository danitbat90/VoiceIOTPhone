import assert from "node:assert/strict";
import test from "node:test";
import { createTurnLatencyTracker } from "./latency.js";

function fakeClock(...values) {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}

test("latency tracker records measured stages and total turn time", async () => {
  const tracker = createTurnLatencyTracker(fakeClock(1000, 1010, 1040, 1050));
  const result = await tracker.measure("contextLoadMs", async () => "ok");
  assert.equal(result, "ok");
  assert.deepEqual(tracker.snapshot(), {
    localizationMs: 0,
    claimMs: 0,
    contextLoadMs: 30,
    prefetchMs: 0,
    providerMs: 0,
    applyMs: 0,
    totalTurnMs: 50,
    otherMs: 20,
  });
});

test("latency tracker records elapsed time when a stage throws", async () => {
  const tracker = createTurnLatencyTracker(fakeClock(2000, 2010, 2075, 2080));
  await assert.rejects(
    tracker.measure("providerMs", async () => { throw new Error("provider failed"); }),
    /provider failed/,
  );
  const metrics = tracker.snapshot();
  assert.equal(metrics.providerMs, 65);
  assert.equal(metrics.totalTurnMs, 80);
  assert.equal(metrics.otherMs, 15);
});

test("latency tracker clamps negative/non-monotonic clock deltas to zero", async () => {
  const tracker = createTurnLatencyTracker(fakeClock(3000, 2990, 2980, 2970));
  await tracker.measure("claimMs", async () => null);
  const metrics = tracker.snapshot();
  assert.equal(metrics.claimMs, 0);
  assert.equal(metrics.totalTurnMs, 0);
  assert.equal(metrics.otherMs, 0);
});


test("latency tracker accumulates repeated work in the same stage", async () => {
  const tracker = createTurnLatencyTracker(fakeClock(4000, 4010, 4030, 4040, 4075, 4080));
  await tracker.measure("applyMs", async () => null);
  await tracker.measure("applyMs", async () => null);
  const metrics = tracker.snapshot();
  assert.equal(metrics.applyMs, 55);
  assert.equal(metrics.totalTurnMs, 80);
  assert.equal(metrics.otherMs, 25);
});
