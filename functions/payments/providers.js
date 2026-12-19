import { randomBytes } from "node:crypto";
import { TableSessionError } from "../tableSession.js";

/** Restaurant-selectable checkout providers. Add a real clearer here later; keep secrets out of Firestore. */
export const PAYMENT_PROVIDERS = {
  none: { id: "none", checkout: "none" },
  demo: { id: "demo", checkout: "demo_card" },
};

const CARD_SECRET_KEYS = new Set([
  "cardNumber",
  "pan",
  "cvv",
  "cvc",
  "securityCode",
  "card",
  "track",
]);

export function demoCheckoutEnabled(env = process.env) {
  if (env.FUNCTIONS_EMULATOR === "true") return true;
  const projectId = env.GCLOUD_PROJECT || env.GOOGLE_CLOUD_PROJECT || "";
  const demoEnvironment = projectId.startsWith("demo-") || ["demo", "test"].includes(env.GAIA_ENVIRONMENT);
  return env.GAIA_DEMO_CHECKOUT === "true" && demoEnvironment;
}

export function resolvePaymentProvider(id, env = process.env) {
  if (id === "demo" && demoCheckoutEnabled(env)) return PAYMENT_PROVIDERS.demo;
  return PAYMENT_PROVIDERS.none;
}

export function assertNoCardSecrets(data) {
  if (!data || typeof data !== "object") return;
  for (const key of Object.keys(data)) {
    if (!CARD_SECRET_KEYS.has(key)) continue;
    if (data[key] != null && String(data[key]).trim() !== "") {
      throw new TableSessionError("invalid-argument", "Card details stay on this device and are not accepted by the server.");
    }
  }
}

export function approveDemoCharge({ last4, amountMinor }) {
  if (last4 !== "4242") {
    throw new TableSessionError("invalid-argument", "Simulated payment declined. Retry with the demo ending 4242.");
  }
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new TableSessionError("invalid-argument", "A demo charge needs a positive amount.");
  }
  return {
    providerId: "demo",
    providerReference: `demo-${randomBytes(6).toString("hex")}`,
    last4: String(last4),
    status: "APPROVED",
  };
}
