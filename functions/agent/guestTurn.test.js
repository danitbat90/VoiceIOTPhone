import assert from "node:assert/strict";
import test from "node:test";
import { claimedGuestIdentityMatches, guestRunClaimDecision, isGuestRunAlreadyClaimed, prepareGuestTurn } from "./guestTurn.js";

test("active leases and terminal guest runs are treated as already claimed", () => {
  assert.equal(isGuestRunAlreadyClaimed({ status: "PROCESSING", attemptCount: 1, leaseExpiresAt: 2_000 }, 1_000), true);
  assert.equal(isGuestRunAlreadyClaimed({ status: "COMPLETED" }), true);
  assert.equal(isGuestRunAlreadyClaimed({ status: "SUPERSEDED" }), true);
  assert.equal(isGuestRunAlreadyClaimed({ status: "FAILED" }), false);
  assert.equal(isGuestRunAlreadyClaimed(null), false);
});

test("expired leases are reclaimable only up to the bounded attempt limit", () => {
  assert.deepEqual(
    guestRunClaimDecision({ status: "PROCESSING", attemptCount: 1, leaseExpiresAt: 999 }, 1_000),
    { claim: true, attempt: 2, reason: "LEASE_EXPIRED" },
  );
  assert.deepEqual(
    guestRunClaimDecision({ status: "PROCESSING", attemptCount: 3, leaseExpiresAt: 999 }, 1_000),
    { claim: false, attempt: 3, reason: "ATTEMPTS_EXHAUSTED" },
  );
});

test("claimed guest identity accepts the device captured by the claim transaction", () => {
  assert.equal(claimedGuestIdentityMatches({ actorId: "device-1" }, { expectedDeviceId: "device-1" }), true);
});

test("claimed guest identity rejects a different device", () => {
  assert.equal(claimedGuestIdentityMatches({ actorId: "device-attacker" }, { expectedDeviceId: "device-1" }), false);
});

test("claimed guest identity fails closed when either identity is missing", () => {
  assert.equal(claimedGuestIdentityMatches({}, { expectedDeviceId: "device-1" }), false);
  assert.equal(claimedGuestIdentityMatches({ actorId: "device-1" }, {}), false);
  assert.equal(claimedGuestIdentityMatches(null, null), false);
});

test("guest preparation persists localization before claiming", async () => {
  const started = [];
  let releaseLocalization;
  const localizationGate = new Promise((resolve) => { releaseLocalization = resolve; });
  const latencyTracker = { measure: async (_name, operation) => operation() };

  const pending = prepareGuestTurn({
    sessionId: "session-1",
    messageId: "message-1",
    message: { actorId: "device-1" },
    latencyTracker,
    localize: async () => { started.push("localize"); await localizationGate; return { actorId: "device-1", localized: true }; },
    claim: async () => { started.push("claim"); return { runId: "message-1", expectedDeviceId: "device-1" }; },
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(started, ["localize"]);
  releaseLocalization();
  const prepared = await pending;
  assert.deepEqual(started, ["localize", "claim"]);
  assert.equal(prepared.message.localized, true);
  assert.equal(prepared.run.runId, "message-1");
});

test("guest preparation propagates a localization failure", async () => {
  const latencyTracker = { measure: async (_name, operation) => operation() };
  await assert.rejects(
    prepareGuestTurn({
      sessionId: "session-1",
      messageId: "message-1",
      message: {},
      latencyTracker,
      localize: async () => { throw new Error("localization failed"); },
      claim: async () => ({ runId: "message-1" }),
    }),
    /localization failed/,
  );
});
