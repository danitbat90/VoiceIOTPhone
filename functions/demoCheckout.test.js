import assert from "node:assert/strict";
import test from "node:test";
import { TableSessionError } from "./tableSession.js";
import { assertDemoCheckoutAllowed, demoCheckoutAllowed, parseDemoAttempt } from "./demoCheckout.js";

test("demo checkout requires an explicit demo flag or emulator and denies production", () => {
  assert.equal(demoCheckoutAllowed({}), false);
  assert.equal(demoCheckoutAllowed({ GAIA_DEMO_CHECKOUT: "true" }), false);
  assert.equal(demoCheckoutAllowed({ FUNCTIONS_EMULATOR: "true" }), true);
  assert.equal(demoCheckoutAllowed({ GAIA_DEMO_CHECKOUT: "true", GAIA_ENVIRONMENT: "demo" }), true);
  assert.equal(demoCheckoutAllowed({ GAIA_DEMO_CHECKOUT: "true", GAIA_ENVIRONMENT: "production" }), false);
  assert.throws(() => assertDemoCheckoutAllowed({ GAIA_ENVIRONMENT: "production", FUNCTIONS_EMULATOR: "true" }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition");
});

test("simulated failure does not require card fields", () => {
  assert.deepEqual(parseDemoAttempt({ simulateFailure: true }), { declined: true, last4: null });
  assert.deepEqual(parseDemoAttempt({}), { declined: false, last4: null });
});
