import assert from "node:assert/strict";
import test from "node:test";
import { claimShares, sharesFor } from "./allocations.js";

const roster = ["ada", "ben", "eli"];
const order = { id: "order", shared: true, allocationMode: "ALL" };
const dish = (patch = {}) => ({
  lineId: "bread", nameSnapshot: "Bread", unitPriceMinor: 1000, quantity: 2, quantityCancelled: 1,
  quantityReserved: 0, quantityPaid: 0, modifiers: [], ...patch,
});
const total = (shares) => shares.reduce((sum, share) => sum + share.amountMinor, 0);

test("IMP-44 shares of a partially voided dish cover only the remaining units and sum exactly", () => {
  const line = dish({ modifiers: [{ optionId: "dip", unitPriceMinor: 1, quantity: 2, quantityCancelled: 1 }] });
  const shares = sharesFor(order, line, roster);
  assert.deepEqual(shares.map((share) => share.amountMinor), [334, 334, 333]);
  assert.equal(total(shares), 1001);
});

test("IMP-44 an all-open split is recomputed after a void", () => {
  const line = dish({ shares: roster.map((participantId) => ({ participantId, status: "OPEN", amountMinor: 700 })) });
  assert.equal(total(sharesFor(order, line, roster)), 1000);
});

test("IMP-44 a guest can claim one share of the remaining unit", () => {
  const line = dish();
  const [claimed] = claimShares(order, line, roster, { shareParticipantId: "ben", quantity: 1 }, "PAID");
  assert.equal(claimed.unitPriceMinor, 333);
  assert.deepEqual(line.shares.map((share) => share.status), ["OPEN", "PAID", "OPEN"]);
  assert.throws(() => claimShares(order, line, roster, { shareParticipantId: "ben", quantity: 1 }, "PAID"), { code: "failed-precondition" });
});

test("IMP-44 a whole-line claim must use the remaining quantity", () => {
  assert.throws(() => claimShares(order, dish(), roster, { quantity: 2 }, "PAID"), { code: "failed-precondition" });
  const line = dish();
  assert.equal(claimShares(order, line, roster, { quantity: 1 }, "PAID").length, 3);
  assert.equal(line.quantityPaid, 1);
  assert.throws(() => claimShares(order, dish({ quantityCancelled: 2 }), roster, { shareParticipantId: "ada", quantity: 1 }, "PAID"), { code: "failed-precondition" });
});

for (const status of ["PAID", "RESERVED", "WRITTEN_OFF"]) {
  test(`IMP-44 a ${status} share stays unchanged when another share is claimed`, () => {
    const frozen = { participantId: "ada", status, amountMinor: 334 };
    const line = dish({ shares: [{ ...frozen }, { participantId: "ben", status: "OPEN", amountMinor: 333 }, { participantId: "eli", status: "OPEN", amountMinor: 333 }] });
    assert.throws(() => claimShares(order, line, roster, { shareParticipantId: "ada", quantity: 1 }, "PAID"), { code: "failed-precondition" });
    claimShares(order, line, roster, { shareParticipantId: "ben", quantity: 1 }, "RESERVED");
    assert.deepEqual(line.shares[0], frozen);
  });
}

test("IMP-44 a frozen split that does not match the remaining amount is rejected", () => {
  const line = dish({ shares: [{ participantId: "ada", status: "PAID", amountMinor: 1000 }, { participantId: "ben", status: "OPEN", amountMinor: 1000 }] });
  assert.throws(() => claimShares(order, line, roster, { shareParticipantId: "ben", quantity: 1 }, "PAID"), /split changed/);
  assert.equal(line.shares[1].status, "OPEN");
});

test("IMP-65 closed seats excluded from a new shared order get no share", () => {
  const shares = sharesFor({ ...order, excludedParticipantIds: ["ben"] }, dish(), roster);
  assert.deepEqual(shares.map((share) => share.participantId), ["ada", "eli"]);
  assert.equal(total(shares), 1000);
});
