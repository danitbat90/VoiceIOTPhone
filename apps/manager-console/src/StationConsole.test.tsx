import { offlineStationGroups } from "./StationPairing";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { StationConsole } from "./StationConsole";

const h = vi.hoisted(() => {
  const anonymous = { uid: "station-a", isAnonymous: true };
  return {
    auth: { currentUser: null as typeof anonymous | null }, anonymous,
    authChanged: null as ((value: typeof anonymous | null) => void) | null,
    deviceChanged: null as ((snapshot: { data: () => unknown; metadata?: { fromCache: boolean } }) => void) | null,
    redeemed: vi.fn(),
    refresh: vi.fn(),
    locale: "en",
  };
});
vi.mock("./firebase", () => ({
  getDb: () => ({}), getFirebaseAuth: () => h.auth, getFirebaseFunctions: () => ({}), initFirebase: vi.fn(),
}));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, callback: typeof h.authChanged) => {
    h.authChanged = callback;
    callback?.(h.auth.currentUser);
    return () => { h.authChanged = null; };
  },
  signInAnonymously: async () => {
    h.auth.currentUser = h.anonymous;
    h.authChanged?.(h.anonymous);
  },
}));
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, name: string, id: string) => ({ name, id }),
  onSnapshot: (ref: { name: string; id: string }, options: unknown, callback: typeof h.deviceChanged) => {
    expect(ref).toEqual({ name: "stationDevices", id: "station-a" });
    expect(options).toEqual({ includeMetadataChanges: true });
    h.deviceChanged = (snapshot) => callback?.({ metadata: { fromCache: false }, ...snapshot });
    h.deviceChanged({ data: () => undefined });
    return () => { h.deviceChanged = null; };
  },
  getDocFromServer: async () => h.refresh() ?? ({
    data: () => ({ active: true, mode: "BAR", restaurantId: "r1", branchId: "b1" }),
  }),
}));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async (payload: unknown) => {
    if (name === "redeemStationInvite") {
      h.redeemed(payload);
      h.deviceChanged?.({ data: () => ({ active: true, mode: "BAR", restaurantId: "r1", branchId: "b1" }) });
    }
    return { data: { themeId: null, stationTimers: null } };
  },
}));
vi.mock("@voice-iot-waiter/i18n", () => ({
  useI18n: () => ({ locale: h.locale, dir: h.locale === "he" ? "rtl" : "ltr" }), LanguageSwitcher: () => null,
}));
vi.mock("./useRestaurantTheme", () => ({ useRestaurantThemeId: vi.fn() }));
vi.mock("./KitchenBoard", () => ({
  KitchenBoard: ({ mode, restaurantId, branchId, locale }: { mode: string; restaurantId: string; branchId: string; locale: string }) =>
    <p>Station {mode} {restaurantId} {branchId} {locale}</p>,
}));
vi.mock("./RunnersBoard", () => ({ RunnersBoard: ({ locale }: { locale: string }) => <p>Runner station {locale}</p> }));
vi.mock("./SeatingBoard", () => ({ SeatingBoard: () => <p>Hostess station</p> }));

it("redeems the invitation for this tablet, removes the token from its URL and locks the screen on revocation", async () => {
  history.replaceState(null, "", "#station=test-token");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<StationConsole />); });
    expect(host.textContent).toContain("Connect this tablet");
    await act(async () => { host.querySelector("button")?.click(); });
    expect(h.redeemed).toHaveBeenCalledWith({ secret: "test-token" });
    expect(location.hash).toBe("#station");
    expect(host.textContent).toContain("Station bar r1 b1");
    const board = Array.from(host.querySelectorAll("p")).find((node) => node.textContent?.startsWith("Station bar r1 b1"));
    await act(async () => { window.dispatchEvent(new Event("offline")); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("התחנה מנותקת");
    expect(board?.parentElement?.inert).toBe(true);
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(board?.isConnected).toBe(false);
    expect(host.textContent).toContain("Station bar r1 b1");
    await act(async () => { h.deviceChanged?.({ metadata: { fromCache: true }, data: () => ({ active: true, mode: "KITCHEN" }) }); });
    expect(host.textContent).toContain("התחנה מנותקת");
    expect(host.textContent).not.toContain("Station kitchen");
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain("Station bar r1 b1");
    let resolve!: (snapshot: unknown) => void;
    h.refresh.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await act(async () => { h.deviceChanged?.({ data: () => ({ active: false }) }); });
    await act(async () => { resolve({ data: () => ({ active: true, mode: "BAR", restaurantId: "r1", branchId: "b1" }) }); });
    expect(host.textContent).toContain("Open a new station link from your manager");
    expect(host.textContent).not.toContain("Station bar r1 b1");
  } finally {
    act(() => root.unmount());
    host.remove();
    history.replaceState(null, "", "/");
  }
});

it("recovers a revoked tablet from a new station hash and retries a lost connection", async () => {
  history.replaceState(null, "", "#station");
  h.auth.currentUser = h.anonymous;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<StationConsole />); });
    await act(async () => { h.deviceChanged?.({ data: () => ({ active: true, mode: "BAR", restaurantId: "r1", branchId: "b1" }) }); });
    expect(host.textContent).toContain("Station bar r1 b1");
    await act(async () => { window.dispatchEvent(new Event("offline")); });
    expect(host.textContent).toContain("נסו להתחבר שוב");
    const retry = [...host.querySelectorAll("button")].find((button) => button.textContent === "נסו להתחבר שוב");
    await act(async () => { retry?.click(); });
    await act(async () => { h.deviceChanged?.({ data: () => ({ active: false }) }); });
    expect(host.textContent).toContain("Open a new station link from your manager");
    history.replaceState(null, "", "#station=fresh-token");
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(host.textContent).toContain("Connect this tablet");
  } finally {
    act(() => root.unmount());
    host.remove();
    history.replaceState(null, "", "/");
    h.auth.currentUser = null;
  }
});

it("uses the independent Hebrew station default after pairing", async () => {
  localStorage.removeItem("gaia-station-locale");
  h.locale = "he";
  history.replaceState(null, "", "#station=test-token");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<StationConsole />); });
    expect(host.textContent).toContain("חבר טאבלט לתחנה");
    h.locale = "en";
    await act(async () => { root.render(<StationConsole />); });
    expect(host.textContent).toContain("Connect this tablet");
    await act(async () => { host.querySelector("button")?.click(); });
    expect(host.textContent).toContain("Station bar r1 b1 he");
  } finally {
    act(() => root.unmount());
    host.remove();
    history.replaceState(null, "", "/");
    h.locale = "en";
    h.auth.currentUser = null;
    localStorage.removeItem("gaia-station-locale");
  }
});

it("alerts for a multi-tablet station only when all its tablets are offline", () => {
  const active = { id: "one", mode: "RUNNERS" as const, online: true, stationId: null, lastSeenMs: 50 };
  const offline = { ...active, id: "two", online: false, lastSeenMs: 10 };
  expect(offlineStationGroups([active, offline])).toEqual([]);
  expect(offlineStationGroups([{ ...active, online: false }, offline]).map(([key, state]) => [key, state.lastSeenMs]))
    .toEqual([["RUNNERS:", 50]]);
});

it("switches a runner station independently to Arabic and retains its scope", async () => {
  history.replaceState(null, "", "#station");
  localStorage.removeItem("gaia-station-locale");
  h.auth.currentUser = h.anonymous;
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<StationConsole />));
    await act(async () => h.deviceChanged?.({ data: () => ({ active: true, mode: "RUNNERS", restaurantId: "r1", branchId: "b1" }) }));
    expect(host.textContent).toContain("Runner station he");
    await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "العربية")?.click());
    expect(host.textContent).toContain("Runner station ar");
    expect(host.querySelector(".station-kiosk")?.getAttribute("dir")).toBe("rtl");
    expect(localStorage.getItem("gaia-station-locale:r1:b1:RUNNERS:")).toBe("ar");
  } finally {
    act(() => root.unmount());
    h.auth.currentUser = null;
    localStorage.removeItem("gaia-station-locale");
    history.replaceState(null, "", "/");
  }
});
