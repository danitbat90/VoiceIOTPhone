import assert from "node:assert/strict";
import test from "node:test";
import { nextPaymentFailure, paymentFailureIncidentId, paymentFailureView } from "./paymentFailureAlerts.js";

test("repeated failures update one incident instead of creating alert spam", () => {
  const id = paymentFailureIncidentId("session", "guest");
  assert.equal(id, "session__guest");
  const opened = nextPaymentFailure(null, {
    restaurantId: "r", branchId: "b", tableSessionId: "session", tableLabel: "4",
    participantAuthUid: "guest", guestName: "Noa", accountId: "acc", billAmountMinor: 1500, outstandingMinor: 1500,
  });
  const repeated = nextPaymentFailure(opened, {
    restaurantId: "r", branchId: "b", tableSessionId: "session", tableLabel: "4",
    participantAuthUid: "guest", guestName: "Noa", accountId: "acc", billAmountMinor: 1500, outstandingMinor: 1500,
  });
  assert.equal(opened.failureCount, 1);
  assert.equal(repeated.failureCount, 2);
  assert.equal(paymentFailureView({ ...repeated, id }).guestName, "Noa");
  assert.equal(paymentFailureView({ ...repeated, id, status: "RESOLVED" }), null);
});
