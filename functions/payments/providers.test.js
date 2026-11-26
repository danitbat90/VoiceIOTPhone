import assert from "node:assert/strict";
import test from "node:test";
import { TableSessionError } from "../tableSession.js";
import { approveDemoCharge, assertNoCardSecrets, resolvePaymentProvider } from "./providers.js";

test("a missing provider uses the demo checkout and an unknown id stays closed", () => {
  assert.equal(resolvePaymentProvider(undefined).id, "demo");
  assert.equal(resolvePaymentProvider("").checkout, "demo_card");
  assert.equal(resolvePaymentProvider("demo").checkout, "demo_card");
  assert.equal(resolvePaymentProvider("none").checkout, "none");
  assert.equal(resolvePaymentProvider("tranzila").checkout, "none");
});

test("card numbers and codes are rejected before a charge exists", () => {
  assert.throws(
    () => assertNoCardSecrets({ cardNumber: "4242424242424242", last4: "4242" }),
    (error) => error instanceof TableSessionError,
  );
  assert.throws(
    () => assertNoCardSecrets({ cvv: "123" }),
    (error) => error instanceof TableSessionError,
  );
  assert.doesNotThrow(() => assertNoCardSecrets({ last4: "4242", billAmountMinor: 1800 }));
});

test("a demo charge approves the amount without a provider reference from the card", () => {
  const charge = approveDemoCharge({ last4: "4242", amountMinor: 1800 });
  assert.equal(charge.status, "APPROVED");
  assert.equal(charge.providerId, "demo");
  assert.equal(charge.last4, "4242");
  assert.match(charge.providerReference, /^demo-[a-f0-9]{12}$/);
});
