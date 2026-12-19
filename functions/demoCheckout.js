import { TableSessionError } from "./tableSession.js";
import { resolvePaymentProvider } from "./payments/providers.js";

function fail(code, message) {
  throw new TableSessionError(code, message);
}

export function productionDemoDenied(env = process.env) {
  return String(env.GAIA_ENVIRONMENT ?? "").trim().toLowerCase() === "production";
}

export function demoCheckoutAllowed(env = process.env) {
  if (productionDemoDenied(env)) return false;
  return resolvePaymentProvider("demo", env).checkout === "demo_card";
}

export function assertDemoCheckoutAllowed(env = process.env) {
  if (!demoCheckoutAllowed(env)) {
    fail("failed-precondition", "Demo Card is available only in a demo or test environment.");
  }
}

function optionalLast4(data) {
  const last4 = String(data?.last4 ?? "").trim();
  if (!last4) return null;
  if (!/^\d{4}$/.test(last4)) fail("invalid-argument", "A session, key, and card ending are required.");
  return last4;
}

export function parseDemoAttempt(data) {
  const last4 = optionalLast4(data);
  const declined = data?.simulateFailure === true || (last4 != null && last4 !== "4242");
  return { declined, last4 };
}
