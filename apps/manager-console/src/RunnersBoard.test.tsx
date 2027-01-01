import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RunnersBoard } from "./RunnersBoard";
import { KitchenBoard } from "./KitchenBoard";

const api = vi.hoisted(() => ({ floor: vi.fn(), payment: vi.fn(), seating: vi.fn(), clear: vi.fn(), advance: vi.fn(),
  snapshot: vi.fn(), stations: vi.fn() }));
vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}), getDb: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => {
    if (name === "getBranchFloor") return api.floor;
    if (name === "recordStaffPayment") return api.payment;
    if (name === "advancePreparationTask") return api.advance;
    if (name === "listKitchenStations") return async () => ({ data: { stations: api.stations() ?? [] } });
    throw new Error(name);
  },
}));
vi.mock("@voice-iot-waiter/firebase-data", () => ({
  DEFAULT_STATION_TIMERS: { runnersOrange: 2, runnersRed: 5 },
  subscribeRestaurantProfile: () => () => undefined,
  getSeatingBoard: async () => ({ tables: api.seating() ?? [] }),
  clearTable: api.clear,
}));
vi.mock("firebase/firestore", () => {
  type Constraint = { field: string; op: string; value: unknown };
  type Doc = { id: string; data: () => { status?: string } };
  let store: { metadata: unknown; docs: Doc[] } | undefined;
  return {
    query: (_ref: unknown, ...constraints: Constraint[]) => constraints,
    collection: vi.fn(),
    where: (field: string, op: string, value: unknown) => ({ field, op, value }),
    onSnapshot: (constraints: Constraint[], _options: unknown, receive: (data: unknown) => void) => {
      const status = constraints.find((constraint) => constraint.field === "status");
      // The live listener opens first and takes the queued snapshot; served history reads the same store.
      if (status?.op === "in") store = api.snapshot();
      const allowed = status?.op === "in" ? status.value as string[] : [status?.value];
      receive({ metadata: store?.metadata, docs: (store?.docs ?? []).filter((doc) => allowed.includes(doc.data().status)) });
      return () => undefined;
    },
  };
});

it("uses only server-confirmed cash corrections and reloads the replacement intent", async () => {
  const cash = { sessionId: "s", tableLabel: "3", billAmountMinor: 5050, intentId: "original" };
  api.floor.mockResolvedValueOnce({ data: { cashRequests: [cash] } })
    .mockResolvedValueOnce({ data: { doneCashRequests: [{ ...cash, paymentId: "payment", completedAtMs: Date.now() }] } })
    .mockResolvedValueOnce({ data: { cashRequests: [{ ...cash, intentId: "replacement" }] } })
    .mockResolvedValue({ data: {} });
  api.payment.mockResolvedValue({ data: {} });
  const host = document.createElement("div");
  const root = createRoot(host);
  const click = async (selector: string) => {
    const button = host.querySelector<HTMLButtonElement>(selector);
    expect(button?.disabled).toBe(false);
    await act(async () => button?.click());
  };
  try {
    await act(async () => root.render(<RunnersBoard restaurantId="r" branchId="b" he={false} />));
    expect(host.querySelector(".station-job")?.textContent).toContain("₪50.50");
    await click(".station-job");
    expect(api.payment.mock.calls[0][0]).toMatchObject({ method: "CASH", intentId: "original", billAmountMinor: 5050 });
    await click(".station-done button");
    expect(api.payment.mock.calls[1][0]).toEqual({ action: "UNDO_CASH", paymentId: "payment", sessionId: "s" });
    expect(host.querySelector(".station-done button")).toBeNull();
    await click(".station-job");
    expect(api.payment.mock.calls[2][0]).toMatchObject({ intentId: "replacement", idempotencyKey: "runner-cash-replacement" });
  } finally {
    act(() => root.unmount());
  }
});

it("blocks unpaid clearing and does not reverse the same cash payment twice", async () => {
  api.clear.mockClear();
  api.payment.mockClear();
  api.floor.mockResolvedValue({ data: { doneCashRequests: [{ sessionId: "s", paymentId: "payment", tableLabel: "3", billAmountMinor: 5050, completedAtMs: Date.now() }] } });
  api.seating.mockReturnValue([{ id: "t", label: "7", seatingStatus: "NEEDS_CLEARING", clearingSessionId: "closed", clearingOutstandingMinor: 1800 }]);
  api.payment.mockResolvedValue({ data: { alreadyReversed: true } });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<RunnersBoard restaurantId="r" branchId="b" he={false} />));
    const clearing = host.querySelector<HTMLButtonElement>(".station-job");
    expect(clearing?.disabled).toBe(true);
    expect(clearing?.textContent).toContain("₪18.00");
    await act(async () => clearing?.click());
    expect(api.clear).not.toHaveBeenCalled();
    const undo = host.querySelector<HTMLButtonElement>(".station-done button");
    expect(undo?.textContent).toContain("₪50.50");
    await act(async () => undo?.click());
    expect(api.payment).toHaveBeenCalledExactlyOnceWith({ action: "UNDO_CASH", paymentId: "payment", sessionId: "s" });
    await act(async () => host.querySelector<HTMLButtonElement>(".station-done button")?.click());
    expect(api.payment).toHaveBeenCalledTimes(1);
    api.seating.mockReturnValue([]);
  } finally {
    act(() => root.unmount());
  }
});

it("IMP-61 refreshes the clearing list immediately after undoing the closing pickup", async () => {
  api.floor.mockResolvedValue({ data: {} });
  api.advance.mockResolvedValue({ data: { unchanged: false } });
  api.stations.mockReturnValueOnce([{ id: "k", name: "Kitchen" }]);
  api.seating.mockReturnValueOnce([{
    id: "t", label: "12", seatingStatus: "NEEDS_CLEARING", clearingSessionId: "s", clearingOutstandingMinor: 0,
  }]).mockReturnValue([]);
  api.snapshot.mockReturnValueOnce({ metadata: { fromCache: false }, docs: [{
    id: "dish", data: () => ({
      status: "SERVED", tableSessionId: "s", tableLabel: "12", orderId: "order", course: "main",
      nameSnapshot: "Fish", quantity: 1, preparationVersion: 2, servedBatchId: "served",
      servedAt: { seconds: Math.floor(Date.now() / 1000) },
    }),
  }] });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<RunnersBoard restaurantId="r" branchId="b" he={false} />));
    expect(host.querySelector(".station-job")?.textContent).toContain("Needs clearing");
    await act(async () => host.querySelector<HTMLButtonElement>(".station-done button")!.click());
    expect(api.advance).toHaveBeenCalledWith({
      sessionId: "s", action: "UNDO_SERVED", batchId: "served", tasks: [{ taskId: "dish", version: 2 }],
    });
    expect(host.querySelector(".station-job")).toBeNull();
  } finally {
    act(() => root.unmount());
    api.seating.mockReset();
    api.advance.mockClear();
  }
});

it("never clears a table by ID alone and forwards the exact settled visit", async () => {
  const row = { id: "t", label: "7", seatingStatus: "NEEDS_CLEARING", clearingOutstandingMinor: 0 };
  api.floor.mockResolvedValue({ data: {} });
  api.seating.mockReturnValueOnce([row, { ...row, id: "other", clearingSessionId: "closed" }]);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<RunnersBoard restaurantId="r" branchId="b" he={false} />));
    const cards = host.querySelectorAll<HTMLButtonElement>(".station-job");
    expect(cards[0].disabled).toBe(true);
    await act(async () => cards[1].click());
    expect(api.clear).toHaveBeenCalledExactlyOnceWith({}, { tableId: "other", clearingSessionId: "closed" });
  } finally {
    act(() => root.unmount());
  }
});

it.each([
  ["PENDING", "READY", "", false],
  ["READY", "UNDO_READY", "ready", false],
  ["READY", "SERVED", "ready", true],
  ["SERVED", "UNDO_SERVED", "served", true],
] as const)("sends one versioned card from %s to %s on a fresh tablet", async (status, action, batchId, runner) => {
  api.advance.mockClear();
  api.floor.mockResolvedValue({ data: {} });
  api.stations.mockReturnValueOnce([{ id: "k", name: "Kitchen" }]);
  api.snapshot.mockReturnValueOnce({ metadata: { fromCache: false }, docs: ["a", "b"].map((id, i) => ({
    id, data: () => ({
      status, tableSessionId: "s", tableLabel: "1", nameSnapshot: "Dish", quantity: 1, course: "main",
      preparationStationId: "k", orderId: `round-${i}`, preparationVersion: i + 1,
      readyBatchId: "ready", servedBatchId: "served", servedAt: { seconds: Math.floor(Date.now() / 1000) },
    }),
  })) });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(runner ? <RunnersBoard restaurantId="r" branchId="b" he={false} />
      : <KitchenBoard restaurantId="r" branchId="b" locale="en" mode="kitchen" canCook />));
    const cards = host.querySelectorAll<HTMLButtonElement>(action.startsWith("UNDO") ? ".station-done button" : ".station-job");
    expect(cards).toHaveLength(1);
    await act(async () => cards[0].click());
    expect(api.advance).toHaveBeenCalledExactlyOnceWith({ sessionId: "s", action, batchId,
      tasks: [{ taskId: "a", version: 1 }, { taskId: "b", version: 2 }] });
  } finally {
    act(() => root.unmount());
  }
});

it("shows moved-from badges, remake priority and locale direction on kitchen tickets", async () => {
  api.stations.mockReturnValueOnce([{ id: "k", name: "Kitchen" }]);
  api.snapshot.mockReturnValueOnce({ metadata: { fromCache: false }, docs: [
    { id: "late", data: () => ({
      status: "PENDING", tableSessionId: "s1", tableLabel: "7", nameSnapshot: "Steak", quantity: 1, course: "main",
      preparationStationId: "k", createdAt: { seconds: Math.floor(Date.now() / 1000) - 40 },
    }) },
    { id: "moved", data: () => ({
      status: "PENDING", tableSessionId: "s2", tableLabel: "12", nameSnapshot: "Soup", quantity: 1, course: "starter",
      preparationStationId: "k", createdAt: { seconds: Math.floor(Date.now() / 1000) - 20 },
      movedFromTableId: "t4", movedFromTableLabel: "4", allergyFlag: true, guestDisplayName: "Dana",
      guestAllergens: ["egg"], approvedByName: "Noa",
    }) },
    { id: "again", data: () => ({
      status: "PENDING", tableSessionId: "s3", tableLabel: "3", nameSnapshot: "Fish", quantity: 1, course: "main",
      preparationStationId: "k", createdAt: { seconds: Math.floor(Date.now() / 1000) - 5 },
      remakeFlag: true, remakeReason: "cold",
    }) },
  ] });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<KitchenBoard restaurantId="r" branchId="b" locale="he" mode="kitchen" canCook />));
    const board = host.querySelector(".station-board");
    expect(board?.getAttribute("dir")).toBe("rtl");
    expect(board?.getAttribute("lang")).toBe("he");
    const cards = [...host.querySelectorAll(".station-job")];
    expect(cards[0]?.textContent).toContain("הכנה חוזרת");
    expect(cards[0]?.textContent).toContain("cold");
    expect(host.textContent).toContain("הועבר מ");
    expect(host.textContent).toContain("4");
    expect(host.textContent).toContain("Dana");
    expect(host.textContent).toContain("Noa");
    expect(host.querySelector(".station-job-meta")?.textContent).toMatch(/\d/);
  } finally {
    act(() => root.unmount());
  }
});

it("IMP-38 renders and serves a separate remake pickup on the runner board", async () => {
  const base = { status: "READY", tableSessionId: "s1", tableLabel: "7", orderId: "o1", quantity: 1, course: "main", isDrink: false,
    preparationStationId: "k", readyAt: { seconds: Math.floor(Date.now() / 1000) - 20 } };
  const remake = { ...base, remake: true, remakeId: "Rk7mQ2xP", remakeReason: "cold", readyAt: { seconds: Math.floor(Date.now() / 1000) - 5 } };
  api.advance.mockReset();
  api.floor.mockResolvedValue({ data: {} });
  api.seating.mockReturnValue([]);
  api.stations.mockReturnValueOnce([{ id: "k", name: "Kitchen" }]);
  api.snapshot.mockReturnValueOnce({ metadata: { fromCache: false }, docs: [
    { id: "orig", data: () => ({ ...base, orderComponentId: "l1", nameSnapshot: "Dish" }) },
    { id: "re-opt", data: () => ({ ...remake, orderComponentId: "l1:opt:remake:Rk7mQ2xP", nameSnapshot: "Extra", parentNameSnapshot: "Dish" }) },
    { id: "re", data: () => ({ ...remake, orderComponentId: "l1:remake:Rk7mQ2xP", nameSnapshot: "Dish" }) },
  ] });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<RunnersBoard restaurantId="r" branchId="b" he={false} />));
    const cards = [...host.querySelectorAll<HTMLButtonElement>(".station-job")];
    expect(cards.map((card) => card.classList.contains("is-remake"))).toEqual([true, false]);
    expect(cards[0].querySelector(".station-remake-icon")).not.toBeNull();
    expect(cards[0].textContent).toContain("cold");
    expect([...cards[0].querySelectorAll(".station-line")].map((line) => line.classList.contains("is-nested"))).toEqual([false, true]);
    await act(async () => cards[0].click());
    expect(api.advance).toHaveBeenCalledExactlyOnceWith({ action: "SERVED", sessionId: "s1", batchId: "",
      tasks: [{ taskId: "re", version: 0 }, { taskId: "re-opt", version: 0 }] });
  } finally {
    act(() => root.unmount());
  }
});

it.each([["en", "ltr", "Moved from 4"], ["he", "rtl", "הועבר מ 4"]] as const)(
  "IMP-57 badges moved service and cash jobs on the %s runner board", async (locale, dir, badge) => {
    const moved = { movedFromTableId: "t4", movedFromTableLabel: "4" };
    const cash = { sessionId: "s1", tableLabel: "12", billAmountMinor: 3000, intentId: "cash-1", createdAtMs: Date.now() - 20000, ...moved };
    const service = { id: "svc-1", sessionId: "s1", tableLabel: "12", kind: "WATER", requestedAtMs: Date.now() - 10000, ...moved };
    const plain = { id: "svc-2", sessionId: "s2", tableLabel: "9", kind: "WATER", requestedAtMs: Date.now() - 5000 };
    api.seating.mockReturnValue([]);
    api.payment.mockReset();
    api.payment.mockResolvedValue({ data: {} });
    api.floor.mockReset();
    api.floor.mockResolvedValueOnce({ data: { serviceRequests: [service, plain], cashRequests: [cash] } })
      .mockResolvedValueOnce({ data: { serviceRequests: [service, plain], doneCashRequests: [{ ...cash, paymentId: "p1", completedAtMs: Date.now() }] } })
      .mockResolvedValue({ data: { serviceRequests: [service, plain], cashRequests: [{ ...cash, intentId: "cash-2" }] } });
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      await act(async () => root.render(<RunnersBoard restaurantId="r" branchId="b" he={locale === "he"} locale={locale} />));
      expect(host.querySelector(".station-board")?.getAttribute("dir")).toBe(dir);
      const cards = () => [...host.querySelectorAll<HTMLButtonElement>(".station-job")];
      expect(cards().map((card) => card.querySelector("strong")?.textContent)).toEqual(["12", "12", "9"]);
      expect(cards().map((card) => card.querySelector(".station-moved")?.textContent ?? null)).toEqual([badge, badge, null]);
      await act(async () => cards()[0].click());
      expect(api.payment.mock.calls[0][0]).toMatchObject({ intentId: "cash-1", sessionId: "s1" });
      expect(host.querySelector(".station-done .station-moved")).toBeNull();
      await act(async () => host.querySelector<HTMLButtonElement>(".station-done button")?.click());
      expect(cards().map((card) => card.querySelector(".station-moved")?.textContent ?? null)).toEqual([badge, badge, null]);
      await act(async () => cards()[0].click());
      expect(api.payment.mock.calls[2][0]).toMatchObject({ intentId: "cash-2", sessionId: "s1" });
    } finally {
      act(() => root.unmount());
    }
  });
