import { test } from "@playwright/test";

const cases = [
  ["P01", "Create PayPlus sandbox payment link"],
  ["P02", "Successful sandbox payment and approval number"],
  ["P03", "Signed webhook and duplicate delivery"],
  ["P04", "Browser closure still settles once"],
  ["P05", "Decline, cancellation, and expiry"],
  ["P06", "Reconciliation releases reservation after authoritative no-charge"],
  ["P07", "Guest can switch to cash and close the table after no-charge"],
] as const;

function sandboxReady() {
  return process.env.PAYPLUS_MODE === "sandbox"
    && process.env.GAIA_ENVIRONMENT === "test"
    && process.env.PAYPLUS_ALLOW_LIVE !== "true"
    && Boolean(process.env.PAYPLUS_SANDBOX_CONFIRMED === "true");
}

for (const [id, title] of cases) {
  test(`${id} ${title}`, async () => {
    test.skip(!sandboxReady(), "BLOCKED: verified PayPlus sandbox merchant and sandbox endpoint are not configured. Live charges are forbidden.");
    throw new Error("PayPlus sandbox execution requires a verified sandbox merchant.");
  });
}
