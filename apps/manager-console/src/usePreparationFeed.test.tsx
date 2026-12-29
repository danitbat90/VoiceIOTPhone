import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KitchenBoard } from "./KitchenBoard";
import { RunnersBoard } from "./RunnersBoard";
import { usePreparationFeed } from "./usePreparationFeed";
import { LIVE_PREPARATION_STATUSES, SERVED_HISTORY_REFRESH_SECONDS, SERVED_HISTORY_SECONDS } from "./preparationTasks";

type Row = Record<string, unknown> & { id: string };
interface Constraint { field: string; op: string; value: unknown }
interface FakeQuery { path: string; constraints: Constraint[] }
interface Listener {
  query: FakeQuery;
  active: boolean;
  receive: (snapshot: unknown) => void;
}

const api = vi.hoisted(() => ({
  listeners: [] as unknown[],
  stations: [] as Array<{ id: string; name: string; stationType?: string | null }>,
  advance: vi.fn(),
  profileStops: [] as Array<ReturnType<typeof vi.fn>>,
}));

vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}), getDb: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => {
    if (name === "listKitchenStations") return async () => ({ data: { stations: api.stations } });
    if (name === "getBranchFloor") return async () => ({ data: {} });
    if (name === "advancePreparationTask") return api.advance;
    throw new Error(name);
  },
}));
vi.mock("@voice-iot-waiter/firebase-data", () => ({
  DEFAULT_STATION_TIMERS: { kitchenOrange: 10, kitchenRed: 15, barOrange: 4, barRed: 7, runnersOrange: 2, runnersRed: 5 },
  subscribeRestaurantProfile: () => {
    const stop = vi.fn();
    api.profileStops.push(stop);
    return stop;
  },
  getSeatingBoard: async () => ({ tables: [] }),
  clearTable: vi.fn(),
}));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, path: string) => ({ path }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  query: (ref: { path: string }, ...constraints: unknown[]) => ({ path: ref.path, constraints }),
  onSnapshot: (query: unknown, _options: unknown, receive: (snapshot: unknown) => void) => {
    const listener = { query, receive, active: true };
    api.listeners.push(listener);
    return () => { listener.active = false; };
  },
}));

const all = () => api.listeners as Listener[];
const active = () => all().filter((listener) => listener.active);
const value = (listener: Listener, field: string) => listener.query.constraints.find((c) => c.field === field)?.value;
const isServed = (listener: Listener) => value(listener, "status") === "SERVED";
const liveOf = (station = "k") => active().find((l) => value(l, "preparationStationId") === station && !isServed(l))!;
const servedOf = (station = "k") => active().filter((l) => value(l, "preparationStationId") === station && isServed(l));

function millis(raw: unknown): number {
  if (raw instanceof Date) return raw.getTime();
  const stamp = raw as { seconds?: number } | null | undefined;
  return typeof stamp?.seconds === "number" ? stamp.seconds * 1000 : Number.NaN;
}

function matches(row: Row, { field, op, value: expected }: Constraint): boolean {
  const actual = row[field];
  if (op === "==") return actual === expected;
  if (op === "in") return (expected as unknown[]).includes(actual);
  if (op === ">=") return millis(actual) >= millis(expected);
  throw new Error(op);
}

const snapshot = (rows: Row[], fromCache = false) => ({
  metadata: { fromCache },
  docs: rows.map(({ id, ...data }) => ({ id, data: () => data })),
});

/** Deliver what this listener's query would return from the given store. */
function deliver(listener: Listener, store: Row[], fromCache = false) {
  listener.receive(snapshot(store.filter((row) => listener.query.constraints.every((c) => matches(row, c))), fromCache));
}

async function emit(listener: Listener, store: Row[], fromCache = false) {
  await act(async () => deliver(listener, store, fromCache));
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

function task(id: string, patch: Record<string, unknown> = {}): Row {
  return {
    id, restaurantId: "r", branchId: "b", preparationStationId: "k", status: "READY", preparationVersion: 1,
    tableSessionId: "s1", tableLabel: "7", orderId: "o1", orderComponentId: id, nameSnapshot: `Dish ${id}`,
    quantity: 1, course: "main", isDrink: false, readyBatchId: "ready-1",
    createdAt: { seconds: nowSeconds() - 60 }, readyAt: { seconds: nowSeconds() - 30 }, ...patch,
  };
}
const served = (row: Row, version = Number(row.preparationVersion) + 1, ago = 0): Row => ({
  ...row, status: "SERVED", preparationVersion: version, servedBatchId: "served-1", servedAt: { seconds: nowSeconds() - ago },
});
const undone = (row: Row, version = Number(row.preparationVersion) + 1): Row => {
  const { servedAt: _at, servedBatchId: _batch, ...rest } = row;
  return { ...rest, status: "READY", preparationVersion: version };
};

let host: HTMLDivElement;
let root: Root;
let feed: ReturnType<typeof usePreparationFeed>;

function Probe({ restaurantId = "r", branchId = "b", history = true }: { restaurantId?: string; branchId?: string; history?: boolean }) {
  feed = usePreparationFeed(restaurantId, branchId, undefined, history);
  return null;
}

async function mount(element: ReactElement) {
  await act(async () => root.render(element));
}

const view = () => feed.tasks.map((row) => `${row.id}:${row.status}:v${row.preparationVersion}`);

beforeEach(() => {
  api.listeners.length = 0;
  api.profileStops.length = 0;
  api.stations = [{ id: "k", name: "Kitchen", stationType: "KITCHEN" }];
  api.advance.mockReset();
  api.advance.mockResolvedValue({ data: {} });
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("IMP-56 Ready to Served", () => {
  it("moves a served task from the live query to served history once both listeners settle", async () => {
    await mount(<Probe />);
    const ready = task("a");
    await emit(liveOf(), [ready]);
    await emit(servedOf()[0], [ready]);
    expect(feed.state).toBe("live");
    expect(view()).toEqual(["a:READY:v1"]);
    const done = served(ready);
    await act(async () => { deliver(liveOf(), [done]); deliver(servedOf()[0], [done]); });
    expect(view()).toEqual(["a:SERVED:v2"]);
  });

  it("keeps the newer served version while the live listener still holds the ready snapshot", async () => {
    await mount(<Probe />);
    const ready = task("a");
    await emit(liveOf(), [ready]);
    await emit(servedOf()[0], [ready]);
    const done = served(ready);
    await emit(servedOf()[0], [done]);
    expect(view()).toEqual(["a:SERVED:v2"]);
    await emit(liveOf(), [ready]);
    expect(view()).toEqual(["a:SERVED:v2"]);
    await emit(liveOf(), [done]);
    expect(view()).toEqual(["a:SERVED:v2"]);
  });

  // Firestore dispatches each listener in its own timer, so this intermediate state can be rendered.
  it("keeps the task visible when the live removal arrives before served history", async () => {
    await mount(<Probe />);
    const ready = task("a");
    await emit(liveOf(), [ready]);
    await emit(servedOf()[0], [ready]);
    const done = served(ready);
    await emit(liveOf(), [done]);
    expect(feed.tasks.map((row) => row.id)).toEqual(["a"]);
  });

  it("expires a cancelled task that never appears in served history", async () => {
    vi.useFakeTimers();
    await mount(<Probe />);
    await emit(liveOf(), [task("a")]);
    await emit(servedOf()[0], []);
    await emit(liveOf(), [task("a", { status: "CANCELLED" })]);
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(view()).toEqual([]);
  });

  it("does not let an older overlapping snapshot overwrite newer state in either arrival order", async () => {
    await mount(<Probe />);
    const ready = task("a", { preparationVersion: 3 });
    const stale = served(task("a"), 2);
    await emit(servedOf()[0], [stale]);
    await emit(liveOf(), [ready]);
    expect(view()).toEqual(["a:READY:v3"]);
    await emit(servedOf()[0], [stale]);
    expect(view()).toEqual(["a:READY:v3"]);
  });

  it("does not restore an older served version after the newer live version has left", async () => {
    await mount(<Probe />);
    const first = served(task("a"), 2);
    const back = undone(first, 3);
    await emit(servedOf()[0], [first]);
    await emit(liveOf(), [back]);
    expect(view()).toEqual(["a:READY:v3"]);
    // Served again at v4. The live listener drops it while history still holds v2.
    await emit(liveOf(), [served(back, 4)]);
    expect(view()).toEqual(["a:READY:v3"]);
    await emit(servedOf()[0], [served(back, 4)]);
    expect(view()).toEqual(["a:SERVED:v4"]);
  });

  it("does not revive stale history after the handoff expires", async () => {
    vi.useFakeTimers();
    await mount(<Probe />);
    const old = served(task("a"));
    const newer = undone(old);
    await emit(servedOf()[0], [old]);
    await emit(liveOf(), [newer]);
    await emit(liveOf(), [served(newer)]);
    await act(async () => { vi.advanceTimersByTime(1000); });
    await emit(servedOf()[0], [old]);
    expect(view()).toEqual([]);
    await emit(servedOf()[0], [served(newer)]);
    expect(view()).toEqual(["a:SERVED:v4"]);
  });

  it("renders the served task in the Runner Done window and never duplicates the card", async () => {
    await mount(<RunnersBoard restaurantId="r" branchId="b" he={false} />);
    const ready = task("a");
    await emit(liveOf(), [ready]);
    await emit(servedOf()[0], [ready]);
    const cards = () => host.querySelectorAll<HTMLButtonElement>(".station-job");
    const done = () => host.querySelectorAll<HTMLButtonElement>(".station-done button");
    expect(cards()).toHaveLength(1);
    await act(async () => cards()[0].click());
    expect(api.advance).toHaveBeenCalledExactlyOnceWith({ action: "SERVED", sessionId: "s1", batchId: "ready-1", tasks: [{ taskId: "a", version: 1 }] });
    const next = served(ready);
    await emit(servedOf()[0], [next]);
    expect(cards()).toHaveLength(0);
    expect(done()).toHaveLength(1);
    await emit(liveOf(), [next]);
    expect(cards()).toHaveLength(0);
    expect(done()).toHaveLength(1);
    expect(done()[0].textContent).toContain("7");
    expect(done()[0].textContent).toContain("Dish a");
  });
});

describe("IMP-56 Undo Serve", () => {
  it.each(["live-first", "served-first"] as const)("returns an undone task to the live feed (%s)", async (order) => {
    await mount(<Probe />);
    const done = served(task("a"));
    await emit(liveOf(), [done]);
    await emit(servedOf()[0], [done]);
    expect(view()).toEqual(["a:SERVED:v2"]);
    const back = undone(done);
    if (order === "live-first") {
      await emit(liveOf(), [back]);
      expect(view()).toEqual(["a:READY:v3"]);
      await emit(servedOf()[0], [done]);
      expect(view()).toEqual(["a:READY:v3"]);
      await emit(servedOf()[0], [back]);
    } else {
      await emit(servedOf()[0], [back]);
      expect(feed.tasks.length).toBeLessThanOrEqual(1);
      await emit(liveOf(), [back]);
    }
    expect(view()).toEqual(["a:READY:v3"]);
    await emit(servedOf()[0], [done]);
    expect(view()).toEqual(["a:READY:v3"]);
  });

  it("keeps the task visible when served history drops it before the live listener adds it", async () => {
    await mount(<Probe />);
    const done = served(task("a"));
    await emit(liveOf(), [done]);
    await emit(servedOf()[0], [done]);
    await emit(servedOf()[0], [undone(done)]);
    expect(feed.tasks.map((row) => row.id)).toEqual(["a"]);
  });

  it("moves the Runner card back from Done with its station and grouping intact", async () => {
    api.stations = [{ id: "k", name: "Kitchen", stationType: "KITCHEN" }, { id: "bar", name: "Coffee", stationType: "BAR" }];
    await mount(<RunnersBoard restaurantId="r" branchId="b" he={false} />);
    const food = [task("a"), task("b")];
    const drink = task("c", { preparationStationId: "bar", isDrink: true, course: "drink", readyBatchId: "ready-2", serviceTiming: "NOW" });
    const doneFood = food.map((row) => served(row));
    await emit(liveOf("k"), [...doneFood, drink]);
    await emit(servedOf("k")[0], [...doneFood, drink]);
    await emit(liveOf("bar"), [...doneFood, drink]);
    await emit(servedOf("bar")[0], [...doneFood, drink]);
    const cards = () => [...host.querySelectorAll<HTMLButtonElement>(".station-job")];
    const done = () => [...host.querySelectorAll<HTMLButtonElement>(".station-done button")];
    expect(cards()).toHaveLength(1);
    expect(done()).toHaveLength(1);
    await act(async () => done()[0].click());
    expect(api.advance).toHaveBeenLastCalledWith({ action: "UNDO_SERVED", sessionId: "s1", batchId: "served-1",
      tasks: [{ taskId: "a", version: 2 }, { taskId: "b", version: 2 }] });
    const back = doneFood.map((row) => undone(row));
    await emit(liveOf("k"), [...back, drink]);
    expect(cards()).toHaveLength(2);
    expect(done()).toHaveLength(0);
    await emit(servedOf("k")[0], [...doneFood, drink]);
    expect(cards()).toHaveLength(2);
    expect(done()).toHaveLength(0);
    await emit(servedOf("k")[0], [...back, drink]);
    expect(cards()).toHaveLength(2);
    expect(done()).toHaveLength(0);
    const kitchen = cards().find((card) => card.textContent?.includes("Dish a"))!;
    expect(kitchen.textContent).toContain("Dish b");
    expect(kitchen.textContent).toContain("Kitchen pickup");
    expect(cards().find((card) => card.textContent?.includes("Dish c"))?.textContent).toContain("Drinks pickup");
    await act(async () => kitchen.click());
    expect(api.advance).toHaveBeenLastCalledWith({ action: "SERVED", sessionId: "s1", batchId: "ready-1",
      tasks: [{ taskId: "a", version: 3 }, { taskId: "b", version: 3 }] });
  });
});

describe("IMP-56 listener scope and lifecycle", () => {
  it.each(["kitchen", "bar"] as const)("opens only live listeners on the %s board", async (mode) => {
    api.stations = [{ id: "k", name: "Kitchen", stationType: "KITCHEN" }, { id: "bar", name: "Bar", stationType: "BAR" }];
    await mount(<KitchenBoard restaurantId="r" branchId="b" locale="en" mode={mode} canCook />);
    expect(active()).toHaveLength(2);
    for (const listener of active()) {
      expect(listener.query.path).toBe("preparationTasks");
      expect(listener.query.constraints.map((c) => [c.field, c.op])).toEqual([
        ["restaurantId", "=="], ["branchId", "=="], ["preparationStationId", "=="], ["status", "in"],
      ]);
      expect(value(listener, "status")).toEqual(LIVE_PREPARATION_STATUSES);
    }
  });

  it("opens one live and one 15-minute served listener per station on the Runner board", async () => {
    api.stations = [{ id: "k", name: "Kitchen" }, { id: "bar", name: "Bar" }, { id: "k", name: "Kitchen" }];
    const before = Date.now();
    await mount(<RunnersBoard restaurantId="r" branchId="b" he={false} />);
    expect(active()).toHaveLength(4);
    for (const station of ["k", "bar"]) {
      expect(liveOf(station)).toBeDefined();
      const [history] = servedOf(station);
      const cutoff = history.query.constraints.find((c) => c.field === "servedAt")!;
      expect(cutoff.op).toBe(">=");
      expect(Math.abs((cutoff.value as Date).getTime() - (before - SERVED_HISTORY_SECONDS * 1000))).toBeLessThan(2000);
    }
  });

  it("loads only live work and recent served history out of thousands of completed tasks", async () => {
    await mount(<Probe />);
    const old = Array.from({ length: 2000 }, (_, i) => i % 2
      ? served(task(`old-${i}`), 2, SERVED_HISTORY_SECONDS + 60)
      : task(`old-${i}`, { status: "CANCELLED" }));
    const store = [...old, task("live"), task("held", { status: "HELD" }), served(task("recent"), 2, 60)];
    await emit(liveOf(), store);
    await emit(servedOf()[0], store);
    expect(feed.tasks.map((row) => row.id).sort()).toEqual(["held", "live", "recent"]);
  });

  it("replaces served history only after the new listener is confirmed by the server", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    await mount(<Probe />);
    const done = served(task("a"));
    const [first] = servedOf();
    await emit(liveOf(), [done]);
    await emit(first, [done]);
    await act(async () => { vi.advanceTimersByTime(SERVED_HISTORY_REFRESH_SECONDS * 1000); });
    const [previous, next] = servedOf();
    expect(previous).toBe(first);
    expect((value(next, "servedAt") as Date).getTime() - (value(first, "servedAt") as Date).getTime())
      .toBe(SERVED_HISTORY_REFRESH_SECONDS * 1000);
    await emit(next, [], true);
    expect(first.active).toBe(true);
    expect(feed.state).toBe("live");
    expect(view()).toEqual(["a:SERVED:v2"]);
    await act(async () => { vi.advanceTimersByTime(SERVED_HISTORY_REFRESH_SECONDS * 1000); });
    expect(servedOf()).toHaveLength(2);
    await emit(next, [done]);
    expect(first.active).toBe(false);
    expect(servedOf()).toEqual([next]);
    expect(view()).toEqual(["a:SERVED:v2"]);
    await act(async () => { vi.advanceTimersByTime(SERVED_HISTORY_REFRESH_SECONDS * 1000); });
    const third = servedOf()[1];
    await emit(third, [done]);
    expect(servedOf()).toEqual([third]);
  });

  it.each([["restaurant", { restaurantId: "r2" }], ["branch", { branchId: "b2" }]] as const)(
    "removes the previous listeners when the %s changes", async (_label, change) => {
      await mount(<Probe />);
      const before = active();
      await emit(liveOf(), [task("a")]);
      await emit(servedOf()[0], []);
      await mount(<Probe {...change} />);
      expect(before.every((listener) => !listener.active)).toBe(true);
      expect(feed.tasks).toEqual([]);
      await emit(before[0], [task("a")]);
      expect(feed.tasks).toEqual([]);
      expect(active()).toHaveLength(2);
      for (const listener of active()) {
        expect(value(listener, "restaurantId")).toBe("restaurantId" in change ? "r2" : "r");
        expect(value(listener, "branchId")).toBe("branchId" in change ? "b2" : "b");
      }
    });

  it("removes every listener, including a pending history replacement, on unmount", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    await mount(<Probe />);
    await emit(liveOf(), []);
    await emit(servedOf()[0], []);
    await act(async () => { vi.advanceTimersByTime(SERVED_HISTORY_REFRESH_SECONDS * 1000); });
    expect(active()).toHaveLength(3);
    await mount(<span />);
    expect(active()).toHaveLength(0);
    expect(api.profileStops.every((stop) => stop.mock.calls.length === 1)).toBe(true);
    const count = all().length;
    await act(async () => { vi.advanceTimersByTime(SERVED_HISTORY_REFRESH_SECONDS * 2000); });
    expect(all()).toHaveLength(count);
  });

  it("opens no listener when unmounted before the station list returns", async () => {
    act(() => root.render(<Probe />));
    act(() => root.render(<span />));
    await act(async () => undefined);
    expect(all()).toHaveLength(0);
  });

  it("never shows tasks from another restaurant, branch or station", async () => {
    await mount(<Probe />);
    const store = [task("own"), task("r2", { restaurantId: "r2" }), task("b2", { branchId: "b2" }), task("k2", { preparationStationId: "k2" })];
    await emit(liveOf(), store);
    await emit(servedOf()[0], store.map((row) => served(row)).filter((row) => row.id !== "own"));
    expect(view()).toEqual(["own:READY:v1"]);
    await act(async () => liveOf().receive(snapshot([task("own"), task("k2", { preparationStationId: "k2" })])));
    expect(view()).toEqual(["own:READY:v1"]);
  });

  it("keeps IMP-55 routing by stored stationType on the bounded feed", async () => {
    api.stations = [{ id: "coffee", name: "Coffee", stationType: "BAR" }, { id: "grill", name: "Bar Grill", stationType: "KITCHEN" }];
    const store = [
      task("latte", { preparationStationId: "coffee", status: "PENDING", isDrink: true, course: "drink", serviceTiming: "NOW", releaseAt: "NOW" }),
      task("soda", { preparationStationId: "grill", status: "PENDING", isDrink: true, course: "drink", tableSessionId: "s2" }),
    ];
    const show = async (element: ReactElement) => {
      await mount(element);
      for (const listener of active()) await emit(listener, store);
      return host.textContent ?? "";
    };
    const bar = await show(<KitchenBoard restaurantId="r" branchId="b" locale="en" mode="bar" canCook />);
    expect(bar).toContain("Dish latte");
    expect(bar).not.toContain("Dish soda");
    const kitchen = await show(<KitchenBoard restaurantId="r" branchId="b" locale="en" mode="kitchen" canCook />);
    expect(kitchen).toContain("Dish soda");
    expect(kitchen).not.toContain("Dish latte");
    const tablet = await show(<KitchenBoard restaurantId="r" branchId="b" locale="en" mode="kitchen" canCook stationId="coffee" />);
    expect(tablet).toContain("Dish latte");
    expect(tablet).not.toContain("Dish soda");
    expect(host.querySelector("h2")?.textContent).toBe("Bar");
  });
});
