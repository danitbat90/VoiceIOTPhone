import { describe, expect, it } from "vitest";
import {
  firebaseEmulatorAuthUrl,
  firebaseEmulatorPorts,
  resolveFirebaseEmulatorHost,
  securePageEmulatorEndpoints,
} from "./emulatorHost";

describe("resolveFirebaseEmulatorHost", () => {
  it("keeps a loopback page on the local emulator", () => {
    expect(resolveFirebaseEmulatorHost({ pageHostname: "localhost" })).toBe("127.0.0.1");
    expect(resolveFirebaseEmulatorHost({ pageHostname: "127.0.0.1" })).toBe("127.0.0.1");
    expect(resolveFirebaseEmulatorHost({ pageHostname: "::1" })).toBe("127.0.0.1");
    expect(resolveFirebaseEmulatorHost({ pageHostname: "" })).toBe("127.0.0.1");
  });

  it("uses the page LAN address for phone and PC LAN access", () => {
    expect(resolveFirebaseEmulatorHost({ pageHostname: "192.168.1.20" })).toBe("192.168.1.20");
    expect(resolveFirebaseEmulatorHost({ pageHostname: "10.0.0.8" })).toBe("10.0.0.8");
    expect(resolveFirebaseEmulatorHost({ pageHostname: "172.16.4.4" })).toBe("172.16.4.4");
    expect(resolveFirebaseEmulatorHost({
      pageHostname: "192.168.1.20",
      configuredHost: "127.0.0.1",
    })).toBe("192.168.1.20");
  });

  it("ignores public hosts and lets a private configured host apply only on loopback pages", () => {
    expect(resolveFirebaseEmulatorHost({ pageHostname: "8.8.8.8" })).toBe("127.0.0.1");
    expect(resolveFirebaseEmulatorHost({
      pageHostname: "voiceiotwaiter.web.app",
      configuredHost: "203.0.113.10",
    })).toBe("127.0.0.1");
    expect(resolveFirebaseEmulatorHost({
      pageHostname: "localhost",
      configuredHost: "192.168.0.15",
    })).toBe("192.168.0.15");
  });

  it("builds the Auth emulator URL from the selected host and the existing port", () => {
    expect(firebaseEmulatorPorts).toEqual({ auth: 9099, firestore: 8080, functions: 5001 });
    expect(firebaseEmulatorAuthUrl("192.168.1.20")).toBe("http://192.168.1.20:9099");
    expect(firebaseEmulatorAuthUrl("127.0.0.1")).toBe("http://127.0.0.1:9099");
  });

  it("keeps a secure phone page on its own origin for auth and functions", () => {
    expect(securePageEmulatorEndpoints("https://192.168.1.20:8443")).toEqual({
      authUrl: "https://192.168.1.20:8443",
      functionsOrigin: "https://192.168.1.20:8443/__/functions",
    });
    expect(securePageEmulatorEndpoints("https://127.0.0.1:8443/g/token")).toEqual({
      authUrl: "https://127.0.0.1:8443",
      functionsOrigin: "https://127.0.0.1:8443/__/functions",
    });
    expect(securePageEmulatorEndpoints("http://192.168.1.20:5174")).toBeNull();
    expect(securePageEmulatorEndpoints("https://voiceiotwaiter.web.app")).toBeNull();
  });
});
