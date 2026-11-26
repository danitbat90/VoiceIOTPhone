/** Firebase Auth persistence is per named app. Isolate each virtual table. */
export function deviceFirebaseAppName(deviceId: string | null | undefined): string {
  const id = String(deviceId ?? "").trim();
  return id ? `voice-iot-device-${id}` : "voice-iot-device";
}

/**
 * Token refresh re-fires onAuthStateChanged with the same uid. Tearing down
 * live listeners on that event disconnects every open table at once.
 */
export function shouldRestartDeviceSession(
  previousUid: string | null | undefined,
  nextUid: string | null,
): boolean {
  if (previousUid === undefined) return true;
  return previousUid !== nextUid;
}
