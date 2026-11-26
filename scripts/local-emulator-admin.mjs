/**
 * Shared guard for local Admin SDK scripts.
 * Live Firebase writes are refused. The only accepted target is the demo emulator project.
 */
export const LOCAL_EMULATOR_PROJECT_ID = "demo-voice-iot-waiter";

export function forceLocalEmulatorProject() {
  process.env.VITE_FIREBASE_PROJECT_ID = LOCAL_EMULATOR_PROJECT_ID;
  process.env.GCLOUD_PROJECT = LOCAL_EMULATOR_PROJECT_ID;
  process.env.GOOGLE_CLOUD_PROJECT = LOCAL_EMULATOR_PROJECT_ID;
  process.env.FIREBASE_PROJECT = LOCAL_EMULATOR_PROJECT_ID;
}

export function isLoopbackEmulatorEndpoint(value) {
  const match = String(value ?? "").trim().match(/^(?:\[([^\]]+)\]|([^:\]]+)):(\d+)$/);
  if (!match) return false;
  const host = (match[1] || match[2] || "").toLowerCase();
  const port = Number(match[3]);
  return (host === "127.0.0.1" || host === "localhost" || host === "::1")
    && Number.isInteger(port)
    && port >= 1
    && port <= 65535;
}

export function assertLocalEmulatorAdmin({ firestoreHost, authHost }) {
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID
    || process.env.GCLOUD_PROJECT
    || process.env.GOOGLE_CLOUD_PROJECT
    || "";
  if (projectId !== LOCAL_EMULATOR_PROJECT_ID) {
    throw new Error(
      `Refusing Firebase Admin access for "${projectId || "(unset)"}". Local scripts only use ${LOCAL_EMULATOR_PROJECT_ID}.`,
    );
  }
  if (!isLoopbackEmulatorEndpoint(firestoreHost) || !isLoopbackEmulatorEndpoint(authHost)) {
    throw new Error(
      "Refusing Firebase Admin access. Set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST to loopback emulator endpoints. Live Firebase writes are disabled.",
    );
  }
}
