import { httpsCallable } from "firebase/functions";
import { getMessaging, getToken, isSupported } from "firebase/messaging";
import { getFirebaseFunctions, initFirebase } from "./firebase";

const CACHE = "gaia-manager-push-optin-v1";
const LOCAL = "gaia-manager-push-registration";
const markerUrl = () => new URL("/manager/.gaia-manager-push-marker", window.location.origin).href;
type Scope = { uid: string; restaurantId: string; branchId: string; language: string };
type Marker = Scope & { subscriptionId: string; leaseId: string; expiresAtMs: number };
const vapid = () => String(import.meta.env.VITE_FIREBASE_WEB_PUSH_VAPID_KEY ?? "").trim();
let operationVersion = 0;
let enabling = false;

export function managerPushConfigured(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator
    && "Notification" in window && "caches" in window && Boolean(vapid())
    && import.meta.env.BASE_URL === "/manager/"
    && !(import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true");
}

function readMarker(): Marker | null {
  try {
    const value = JSON.parse(localStorage.getItem(LOCAL) || "null") as Marker | null;
    return value && /^[a-f0-9]{64}$/.test(value.subscriptionId) && /^[a-f0-9]{64}$/.test(value.leaseId) && typeof value.expiresAtMs === "number" ? value : null;
  } catch { return null; }
}

export function managerPushLocalEnabled(scope?: Pick<Scope, "uid" | "restaurantId" | "branchId">): boolean {
  const value = readMarker();
  return !!value && value.expiresAtMs > Date.now() && typeof Notification !== "undefined" && Notification.permission === "granted"
    && (!scope || (scope.uid === value.uid && scope.restaurantId === value.restaurantId && scope.branchId === value.branchId));
}

/** An expired or switched account must never leave a previous device marker active. */
export async function reconcileManagerPushScope(scope?: Pick<Scope, "uid" | "restaurantId" | "branchId">): Promise<void> {
  const old = readMarker();
  if (!old) { operationVersion++; return; }
  if (!scope || old.uid !== scope.uid || old.restaurantId !== scope.restaurantId || old.branchId !== scope.branchId || old.expiresAtMs <= Date.now()) {
    await disableManagerPush();
  }
}

export function managerPushInitialTab(search: string): "floor" | "approvals" | "runners" | "stations" | undefined {
  const requested = new URLSearchParams(search).get("alert");
  return requested === "floor" || requested === "approvals" || requested === "runners" || requested === "stations" ? requested : undefined;
}

export function managerPushInitialSession(search: string): string | undefined {
  const session = new URLSearchParams(search).get("session") ?? "";
  return /^[A-Za-z0-9_-]{1,180}$/.test(session) ? session : undefined;
}

export async function managerPushServerEnabled(scope: Scope): Promise<boolean> {
  if (!managerPushConfigured() || !await isSupported()) return false;
  const call = httpsCallable<{ restaurantId: string; branchId: string }, { enabled: boolean }>(
    getFirebaseFunctions(), "getManagerPushStatus", { timeout: 10_000 },
  );
  return (await call({ restaurantId: scope.restaurantId, branchId: scope.branchId })).data.enabled === true;
}

async function writeMarker(marker: Marker) {
  const cache = await caches.open(CACHE);
  await cache.put(markerUrl(), new Response(JSON.stringify({ subscriptionId: marker.subscriptionId, leaseId: marker.leaseId, expiresAtMs: marker.expiresAtMs })));
  localStorage.setItem(LOCAL, JSON.stringify(marker));
}

async function revokeServer(subscriptionId: string) {
  const disable = httpsCallable<{ subscriptionId: string }, { ok: boolean }>(
    getFirebaseFunctions(), "disableManagerPush", { timeout: 5_000 },
  );
  await disable({ subscriptionId });
}

/** Must be initiated by a user gesture on first setup. Renewals only use prior explicit opt-in. */
export async function enableManagerPush(scope: Scope, renewal = false): Promise<void> {
  if (!managerPushConfigured()) throw new Error("Background alerts are unavailable.");
  if (renewal && !managerPushLocalEnabled(scope)) return;
  if (enabling) return;
  enabling = true;
  const version = ++operationVersion;
  try {
  if (!renewal && await Notification.requestPermission() !== "granted") throw new Error("Notification permission was not granted.");
  if (!await managerPushServerEnabled(scope)) throw new Error("Background alerts are not configured.");
  const old = readMarker();
  const registration = await navigator.serviceWorker.register("/manager/manager-push-sw.js", { scope: "/manager/", updateViaCache: "none" });
  const active = registration.active ? registration : await navigator.serviceWorker.ready;
  if (!active.scope.endsWith("/manager/")) throw new Error("Manager notification worker is not active.");
  const token = await getToken(getMessaging(initFirebase()), { vapidKey: vapid(), serviceWorkerRegistration: active });
  if (!token) throw new Error("This device could not register.");
  const send = httpsCallable<Scope & { token: string }, { subscriptionId: string; leaseId: string; expiresAtMs: number }>(
    getFirebaseFunctions(), "enableManagerPush", { timeout: 10_000 },
  );
  const { data } = await send({ ...scope, token });
  if (version !== operationVersion) {
    await revokeServer(data.subscriptionId).catch(() => undefined);
    return;
  }
  try {
    await writeMarker({ ...scope, ...data });
    if (version !== operationVersion) { await disableManagerPush(); return; }
  } catch (error) {
    await revokeServer(data.subscriptionId).catch(() => undefined);
    throw error;
  }
  if (old && old.subscriptionId !== data.subscriptionId) await revokeServer(old.subscriptionId).catch(() => undefined);
  } finally { enabling = false; }
}

/** Stop local notifications even if the server is temporarily unreachable. */
export async function disableManagerPush(): Promise<boolean> {
  operationVersion++;
  const old = readMarker();
  try { localStorage.removeItem(LOCAL); } catch { /* worker marker is separately cleared */ }
  try {
    if ("caches" in window) {
      const cache = await caches.open(CACHE);
      await cache.delete(markerUrl());
    }
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.getRegistration("/manager/");
      for (const notice of await registration?.getNotifications().catch(() => []) ?? []) {
        if (notice.tag.startsWith("gaia-manager-")) notice.close();
      }
    }
  } catch {
    // A short server lease limits stale subscriptions; server revocation is still attempted.
  }
  if (!old) return true;
  let revoked = true;
  try { await revokeServer(old.subscriptionId); } catch { revoked = false; }
  return revoked;
}
