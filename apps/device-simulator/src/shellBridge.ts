/**
 * Optional local-shell notifications from the hosted Gaia UI.
 * The Pi Chromium shell may expose a loopback endpoint (no credentials).
 * Pass ?shellEvents=http://127.0.0.1:17321/event or set VITE_GAIA_SHELL_EVENT_URL.
 */

export type GaiaShellEventType =
  | "HOSTED_UI_READY"
  | "NETWORK_OFFLINE"
  | "NETWORK_ONLINE"
  | "TABLE_REASSIGNED"
  | "DEVICE_REVOKED"
  | "DEVICE_DISABLED"
  | "CONVERSATION_ACTIVE"
  | "CONVERSATION_IDLE";

export interface GaiaShellEvent {
  type: GaiaShellEventType;
  deviceId?: string | null;
  tableId?: string | null;
  tableLabel?: string | null;
  configVersion?: number | null;
  at: string;
}

function shellEventUrlFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  const fromQuery = new URLSearchParams(window.location.search).get("shellEvents");
  if (fromQuery) return fromQuery;
  const fromEnv = String(import.meta.env.VITE_GAIA_SHELL_EVENT_URL ?? "").trim();
  return fromEnv || null;
}

export function notifyGaiaShell(event: Omit<GaiaShellEvent, "at">): void {
  const endpoint = shellEventUrlFromLocation();
  if (!endpoint) return;
  const body: GaiaShellEvent = { ...event, at: new Date().toISOString() };
  void fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    mode: "no-cors",
    keepalive: true,
  }).catch(() => undefined);
}

export function clearHandoffFromLocation(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("handoff")) return;
  url.searchParams.delete("handoff");
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

export function shellOwnsHeartbeat(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("heartbeat") === "shell";
}
