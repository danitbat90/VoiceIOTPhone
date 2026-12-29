import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { App } from "./App";

type Account = Record<string, unknown>;
type Snapshot = {
  exists: () => boolean;
  data: () => Account | null;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
};

const auth = vi.hoisted(() => ({
  currentUser: { uid: "staff" },
  signOut: vi.fn(async () => undefined),
  revoke: vi.fn(async (_input: { subscriptionId: string }) => ({ data: { ok: true } })),
}));
const db = vi.hoisted(() => ({
  account: {} as Account,
  listeners: [] as Array<{ apply: (snapshot: Snapshot) => void; fail: (error: Error) => void; stop: () => void }>,
}));

vi.mock("./firebase", () => ({
  initFirebase: vi.fn(), getFirebaseAuth: () => auth, getDb: () => db, getFirebaseFunctions: vi.fn(), sendResetEmail: vi.fn(),
}));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, callback: (user: { uid: string }) => void) => {
    callback(auth.currentUser);
    return () => undefined;
  },
  signOut: auth.signOut,
  signInWithEmailAndPassword: vi.fn(),
}));
vi.mock("firebase/functions", () => ({ httpsCallable: () => auth.revoke }));
vi.mock("firebase/firestore", async importOriginal => ({
  ...await importOriginal<typeof import("firebase/firestore")>(),
  doc: (_db: unknown, collection: string, id: string) => ({ collection, id }),
  getDoc: async () => ({ exists: () => true, data: () => db.account }),
  onSnapshot: (_ref: unknown, options: { includeMetadataChanges: boolean }, apply: (snapshot: Snapshot) => void, fail: (error: Error) => void) => {
    expect(options.includeMetadataChanges).toBe(true);
    const stop = vi.fn();
    db.listeners.push({ apply, fail, stop });
    return stop;
  },
}));
vi.mock("./ControlDashboard", () => ({ ControlDashboard: () => <div data-screen="owner" /> }));
vi.mock("./ManagerQueue", () => ({
  ManagerQueue: ({ restaurantId, branchId }: { restaurantId: string; branchId: string }) =>
    <div data-screen="manager">{restaurantId}/{branchId}</div>,
}));
vi.mock("./ManagerPushSettings", () => ({ ManagerPushSettings: () => null }));
vi.mock("./KitchenBoard", () => ({ KitchenBoard: () => null }));
vi.mock("./StationConsole", () => ({ StationConsole: () => null }));
vi.mock("./InviteAccept", () => ({ InviteAccept: () => null, inviteTokenFromHash: () => null }));

const owner = { role: "RESTAURANT_OWNER", restaurantIds: ["a"], active: true };
const manager = { role: "SHIFT_MANAGER", restaurantId: "a", branchId: "one", active: true };
const marker = "gaia-manager-push-registration";
const subscriptionId = "a".repeat(64);

function snapshot(account: Account | null, fromCache = false, hasPendingWrites = false): Snapshot {
  return { exists: () => account !== null, data: () => account, metadata: { fromCache, hasPendingWrites } };
}

describe("IMP-05 live staff access", () => {
  let host: HTMLDivElement;
  let root: Root;
  const listener = () => db.listeners.at(-1)!;
  const screen = () => host.querySelector<HTMLElement>("[data-screen]");
  const change = (account: Account | null) => act(async () => listener().apply(snapshot(account)));
  async function mount(account: Account, confirm = true) {
    db.account = account;
    await act(async () => root.render(<I18nProvider><ThemeProvider><App /></ThemeProvider></I18nProvider>));
    if (confirm) await change(account);
  }

  beforeEach(() => {
    localStorage.setItem("voice-iot-locale", "en");
    db.listeners.length = 0;
    auth.currentUser = { uid: "staff" };
    vi.clearAllMocks();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.removeItem(marker);
    localStorage.removeItem("voice-iot-locale");
    vi.useRealTimers();
  });

  it("hides a deactivated manager immediately and revokes push before signing out", async () => {
    localStorage.setItem(marker, JSON.stringify({
      uid: "staff", restaurantId: "a", branchId: "one", subscriptionId, leaseId: "b".repeat(64), expiresAtMs: Date.now() + 60000,
    }));
    await mount(manager);
    expect(screen()?.textContent).toBe("a/one");
    await change({ ...manager, active: false });
    expect(screen()).toBeNull();
    expect(localStorage.getItem(marker)).toBeNull();
    expect(auth.revoke).toHaveBeenCalledWith({ subscriptionId });
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(auth.revoke.mock.invocationCallOrder[0]).toBeLessThan(auth.signOut.mock.invocationCallOrder[0]);
    expect(listener().stop).toHaveBeenCalled();
    await change(manager);
    expect(screen()).toBeNull();
  });

  it("changes role and branch without reloading, ignoring cached and pending updates", async () => {
    await mount(owner);
    expect(screen()?.dataset.screen).toBe("owner");
    await act(async () => listener().apply(snapshot(manager, true)));
    await act(async () => listener().apply(snapshot(manager, false, true)));
    expect(screen()?.dataset.screen).toBe("owner");
    await change(manager);
    expect(screen()?.textContent).toBe("a/one");
    await change({ ...manager, branchId: "two" });
    expect(screen()?.textContent).toBe("a/two");
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("revokes the old branch notification registration when a manager moves branches", async () => {
    localStorage.setItem(marker, JSON.stringify({
      uid: "staff", restaurantId: "a", branchId: "one", subscriptionId, leaseId: "b".repeat(64), expiresAtMs: Date.now() + 60000,
    }));
    await mount(manager);
    expect(auth.revoke).not.toHaveBeenCalled();
    await change({ ...manager, branchId: "two" });
    expect(screen()?.textContent).toBe("a/two");
    expect(auth.revoke).toHaveBeenCalledExactlyOnceWith({ subscriptionId });
    expect(localStorage.getItem(marker)).toBeNull();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("does not sign out a different account when the old profile callback runs late", async () => {
    await mount(manager);
    auth.currentUser = { uid: "other" };
    await change({ ...manager, active: false });
    expect(screen()).toBeNull();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("moves to the remaining membership and signs out when the last one is removed", async () => {
    const account = { ...owner, memberships: { a: owner, b: { ...manager, branchId: "two" } } };
    await mount(account);
    await change({ ...account, memberships: { b: account.memberships.b } });
    expect(screen()?.textContent).toBe("b/two");
    expect(auth.signOut).not.toHaveBeenCalled();
    await change({ ...account, memberships: {} });
    expect(screen()).toBeNull();
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it("hides stale screens on failure and waits for a confirmed profile on manual retry", async () => {
    await mount(owner);
    const old = listener();
    await act(async () => old.fail(new Error("unavailable")));
    expect(screen()).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("paused");
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Try again")!.click());
    expect(db.listeners).toHaveLength(2);
    await act(async () => old.apply(snapshot(owner)));
    await act(async () => listener().apply(snapshot(owner, true)));
    expect(screen()).toBeNull();
    await change(manager);
    expect(screen()?.textContent).toBe("a/one");
  });

  it("retries on reconnect, then signs out if the profile was deleted", async () => {
    await mount(manager);
    await act(async () => listener().fail(new Error("offline")));
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(db.listeners).toHaveLength(2);
    expect(screen()).toBeNull();
    await change(null);
    expect(auth.signOut).toHaveBeenCalledOnce();
  });

  it("offers retry when the server does not confirm the initial profile", async () => {
    vi.useFakeTimers();
    await mount(owner, false);
    await act(async () => { vi.advanceTimersByTime(15_000); });
    expect(screen()).toBeNull();
    expect(host.textContent).toContain("Try again");
    await act(async () => { vi.advanceTimersByTime(2_000); });
    expect(db.listeners).toHaveLength(2);
    await change(owner);
    expect(screen()?.dataset.screen).toBe("owner");
  });

  it("does not expose the console before the initial server confirmation", async () => {
    await mount(owner, false);
    await act(async () => listener().apply(snapshot(owner, true)));
    expect(screen()).toBeNull();
    await change(manager);
    expect(screen()?.textContent).toBe("a/one");
  });
});
