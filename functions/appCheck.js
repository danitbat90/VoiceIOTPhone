function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

// Hosted callables always require App Check.
// The Functions emulator sets FUNCTIONS_EMULATOR=true. Current firebase-tools
// also sets K_SERVICE to the function name, which used to look like Cloud Run.
// A real Cloud Run service does not point Auth or Firestore at the local
// emulators, so those hosts are the local signal. Setting FUNCTIONS_EMULATOR
// on Cloud Run, where K_SERVICE exists and those hosts do not, still enforces.
// ENFORCE_APP_CHECK is intentionally ignored.
export function shouldEnforceAppCheck(env = process.env) {
  const emulator = env.FUNCTIONS_EMULATOR === "true";
  if (!emulator) return true;
  const hosted = hasText(env.K_SERVICE);
  if (!hosted) return false;
  const localDataPlane = hasText(env.FIRESTORE_EMULATOR_HOST) || hasText(env.FIREBASE_AUTH_EMULATOR_HOST);
  return !localDataPlane;
}
