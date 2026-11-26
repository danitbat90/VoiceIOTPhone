import test from "node:test";
import assert from "node:assert/strict";
import { isAgentRunCurrent, isTurnAnchorCurrent } from "./turnOwnership.js";

function session(overrides = {}) {
  return {
    status: "ACTIVE",
    controlMode: "AI_ACTIVE",
    controlRevision: 7,
    activeAgentRunId: "run-7",
    lastMessageId: "staff-7",
    lastMessageRole: "STAFF",
    ...overrides,
  };
}

function run(overrides = {}) {
  return {
    runId: "run-7",
    triggerType: "MANAGER_RESUME",
    controlRevision: 7,
    anchorMessageId: "staff-7",
    ...overrides,
  };
}

test("manager resume may continue from a staff reply", () => {
  assert.equal(isAgentRunCurrent(session(), run()), true);
});

test("manager resume may also continue from a guest message", () => {
  assert.equal(isAgentRunCurrent(
    session({ lastMessageId: "guest-7", lastMessageRole: "GUEST" }),
    run({ anchorMessageId: "guest-7" }),
  ), true);
});

test("manager resume may continue from lastGuestMessageId after a newer staff reply", () => {
  assert.equal(isAgentRunCurrent(
    session({ lastMessageId: "staff-9", lastMessageRole: "STAFF", lastGuestMessageId: "guest-7" }),
    run({ anchorMessageId: "guest-7" }),
  ), true);
});

test("ordinary guest-triggered runs cannot be anchored to staff", () => {
  assert.equal(isTurnAnchorCurrent(session(), run({ triggerType: "GUEST_MESSAGE" })), false);
});

test("a newer public message supersedes an older run", () => {
  assert.equal(isAgentRunCurrent(session({ lastMessageId: "newer" }), run()), false);
});

test("takeover, revision change, or ownership change supersedes a run", () => {
  assert.equal(isAgentRunCurrent(session({ controlMode: "HUMAN_ACTIVE" }), run()), false);
  assert.equal(isAgentRunCurrent(session({ controlRevision: 8 }), run()), false);
  assert.equal(isAgentRunCurrent(session({ activeAgentRunId: "run-8" }), run()), false);
});
