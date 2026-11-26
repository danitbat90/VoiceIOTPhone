import { describe, expect, it } from "vitest";
import { deviceFirebaseAppName, shouldRestartDeviceSession } from "./deviceAuth";

describe("device auth isolation", () => {
  it("gives each deviceId its own Firebase app name", () => {
    expect(deviceFirebaseAppName("table-4")).toBe("voice-iot-device-table-4");
    expect(deviceFirebaseAppName("table-7")).toBe("voice-iot-device-table-7");
    expect(deviceFirebaseAppName(null)).toBe("voice-iot-device");
    expect(deviceFirebaseAppName("")).toBe("voice-iot-device");
  });

  it("restarts only when the bound identity actually changes", () => {
    expect(shouldRestartDeviceSession(undefined, null)).toBe(true);
    expect(shouldRestartDeviceSession(null, "uid-a")).toBe(true);
    expect(shouldRestartDeviceSession("uid-a", "uid-a")).toBe(false);
    expect(shouldRestartDeviceSession("uid-a", "uid-b")).toBe(true);
    expect(shouldRestartDeviceSession("uid-a", null)).toBe(true);
  });
});
