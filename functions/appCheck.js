// Hosted callables always require App Check.
// The Functions emulator sets FUNCTIONS_EMULATOR=true and does not set K_SERVICE.
// Production Cloud Functions (Cloud Run) set K_SERVICE. If both are present,
// enforcement stays on, so a production environment variable cannot turn it off.
// ENFORCE_APP_CHECK is intentionally ignored.
export function shouldEnforceAppCheck(env = process.env) {
  const emulator = env.FUNCTIONS_EMULATOR === "true";
  const hosted = typeof env.K_SERVICE === "string" && env.K_SERVICE.length > 0;
  return !(emulator && !hosted);
}
