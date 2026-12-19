import assert from "node:assert/strict";
import test from "node:test";
import { TableSessionError } from "../tableSession.js";
import { approveDemoCharge, assertNoCardSecrets, resolvePaymentProvider } from "./providers.js";

test("only an explicit demo provider opens demo checkout", () => {
  assert.equal(resolvePaymentProvider(undefined).id, "none");
  assert.equal(resolvePaymentProvider(undefined).checkout, "none");
  assert.equal(resolvePaymentProvider(null).id, "none");
  assert.equal(resolvePaymentProvider("").checkout, "none");
  assert.equal(resolvePaymentProvider("demo", {}).id, "none");
  assert.equal(resolvePaymentProvider("demo", {}).checkout, "none");
  assert.equal(resolvePaymentProvider("demo", { NODE_ENV: "test" }).checkout, "none");
  assert.equal(resolvePaymentProvider("demo", { GAIA_DEMO_CHECKOUT: "true" }).checkout, "none");
  assert.equal(resolvePaymentProvider("demo", { GAIA_DEMO_CHECKOUT: "true", GCLOUD_PROJECT: "demo-example" }).checkout, "demo_card");
  assert.equal(resolvePaymentProvider("demo", { GAIA_DEMO_CHECKOUT: "true", GAIA_ENVIRONMENT: "test" }).checkout, "demo_card");
  assert.equal(resolvePaymentProvider("demo", { GAIA_DEMO_CHECKOUT: "true", GAIA_ENVIRONMENT: "production" }).checkout, "none");
  assert.equal(resolvePaymentProvider("demo", { FUNCTIONS_EMULATOR: "true" }).checkout, "demo_card");
  assert.equal(resolvePaymentProvider("none", { FUNCTIONS_EMULATOR: "true" }).checkout, "none");
  assert.equal(resolvePaymentProvider("none").id, "none");
  assert.equal(resolvePaymentProvider("none").checkout, "none");
  assert.equal(resolvePaymentProvider("bit").id, "none");
  assert.equal(resolvePaymentProvider("bit").checkout, "none");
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
  assert.throws(() => approveDemoCharge({ last4: "0000", amountMinor: 1800 }), /declined/);
  const charge = approveDemoCharge({ last4: "4242", amountMinor: 1800 });
  assert.equal(charge.status, "APPROVED");
  assert.equal(charge.providerId, "demo");
  assert.equal(charge.last4, "4242");
  assert.match(charge.providerReference, /^demo-[a-f0-9]{12}$/);
});
