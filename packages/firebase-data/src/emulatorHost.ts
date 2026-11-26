/** Ports already used by the local Firebase emulator suite. */
export const firebaseEmulatorPorts = {
  auth: 9099,
  firestore: 8080,
  functions: 5001,
} as const;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function stripHost(value: string): string {
  let host = value.trim();
  if (!host) return "";
  if (host.includes("://")) {
    try {
      host = new URL(host).hostname;
    } catch {
      return "";
    }
  }
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end > 1 ? host.slice(1, end) : "";
  }
  if ((host.match(/:/g) ?? []).length === 1) return host.slice(0, host.indexOf(":"));
  return host;
}

export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(stripHost(hostname).toLowerCase());
}

/** Private and link-local addresses a phone on the same Wi-Fi can reach. */
export function isPrivateLanHostname(hostname: string): boolean {
  const host = stripHost(hostname).toLowerCase();
  if (!host || isLoopbackHostname(host)) return false;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const octets = ipv4.slice(1).map(Number);
    if (octets.some((octet) => octet > 255)) return false;
    const [first, second] = octets;
    if (first === 10) return true;
    if (first === 172 && second >= 16 && second <= 31) return true;
    if (first === 192 && second === 168) return true;
    if (first === 169 && second === 254) return true;
    return false;
  }
  if (host.endsWith(".local")) return true;
  return host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:");
}

/**
 * Host the browser should use for the local emulators.
 * A page opened by LAN address uses that address. Loopback pages stay on loopback.
 * `VITE_FIREBASE_EMULATOR_HOST` can select another private host only for a loopback page.
 * A loopback setting never overrides a LAN page, and public hosts are ignored.
 */
export function resolveFirebaseEmulatorHost(options: {
  pageHostname?: string | null;
  configuredHost?: string | null;
}): string {
  const page = stripHost(options.pageHostname ?? "");
  if (isPrivateLanHostname(page)) return page;
  const configured = stripHost(options.configuredHost ?? "");
  if (isPrivateLanHostname(configured)) return configured;
  return "127.0.0.1";
}

export function firebaseEmulatorAuthUrl(host: string): string {
  const formatted = host.includes(":") ? `[${host}]` : host;
  return `http://${formatted}:${firebaseEmulatorPorts.auth}`;
}

/**
 * Phone pages must be HTTPS so the browser allows the microphone.
 * Auth and Functions then stay on that same secure origin, and the local
 * HTTPS proxy forwards them to the HTTP emulators.
 */
export function securePageEmulatorEndpoints(pageOrigin: string): { authUrl: string; functionsOrigin: string } | null {
  let url: URL;
  try {
    url = new URL(pageOrigin);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (!isPrivateLanHostname(url.hostname) && !isLoopbackHostname(url.hostname)) return null;
  return {
    authUrl: url.origin,
    functionsOrigin: `${url.origin}/__/functions`,
  };
}
