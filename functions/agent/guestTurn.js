const TERMINAL_GUEST_RUN_STATES = new Set(["COMPLETED", "SUPERSEDED"]);
export const MAX_GUEST_RUN_ATTEMPTS = 3;
export const GUEST_RUN_LEASE_MS = 150_000;

function millis(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * A second caller (callable + Firestore trigger) must not start another provider loop
 * once this guest message already has an in-flight or terminal run.
 * FAILED remains reclaimable so the device can retry the same message id.
 */
export function guestRunClaimDecision(run, nowMs = Date.now(), maxAttempts = MAX_GUEST_RUN_ATTEMPTS) {
  if (!run || typeof run !== "object") return { claim: true, attempt: 1, reason: "NEW" };
  const status = String(run.status ?? "");
  const attempts = Math.max(0, Number(run.attemptCount ?? 0));
  if (TERMINAL_GUEST_RUN_STATES.has(status)) return { claim: false, attempt: attempts, reason: "TERMINAL" };
  if (status === "PROCESSING" && millis(run.leaseExpiresAt) > nowMs) {
    return { claim: false, attempt: attempts, reason: "LEASE_ACTIVE" };
  }
  if (attempts >= maxAttempts) return { claim: false, attempt: attempts, reason: "ATTEMPTS_EXHAUSTED" };
  return { claim: true, attempt: attempts + 1, reason: status === "PROCESSING" ? "LEASE_EXPIRED" : "RETRY" };
}

export function isGuestRunAlreadyClaimed(run, nowMs = Date.now()) {
  return !guestRunClaimDecision(run, nowMs).claim;
}

/**
 * Validate a device-authored guest message against the authoritative device id captured
 * by the claim transaction. Keeping this pure prevents a second Firestore session read.
 */
export function claimedGuestIdentityMatches(message, run) {
  const actorId = typeof message?.actorId === "string" ? message.actorId.trim() : "";
  const expectedDeviceId = typeof run?.expectedDeviceId === "string" ? run.expectedDeviceId.trim() : "";
  return actorId.length > 0 && expectedDeviceId.length > 0 && actorId === expectedDeviceId;
}

/**
 * Persist localization before claiming the run. The provider must observe the same
 * authoritative language fields that were written for this guest message.
 */
export async function prepareGuestTurn({ sessionId, messageId, message, latencyTracker, localize, claim }) {
  const localizedMessage = await latencyTracker.measure("localizationMs", () => localize(sessionId, messageId, message));
  const run = await latencyTracker.measure("claimMs", () => claim(sessionId, messageId));
  return { message: localizedMessage, run };
}
