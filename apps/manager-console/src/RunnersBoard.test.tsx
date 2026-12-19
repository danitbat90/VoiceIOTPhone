import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RunnersBoard } from "./RunnersBoard";

const api = vi.hoisted(() => ({ floor: vi.fn(), payment: vi.fn() }));
vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}), getDb: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => {
    if (name === "getBranchFloor") return api.floor;
    if (name === "recordStaffPayment") return api.payment;
    if (name === "listKitchenStations") return async () => ({ data: { stations: [] } });
    throw new Error(name);
  },
}));
vi.mock("@voice-iot-waiter/firebase-data", () => ({
  DEFAULT_STATION_TIMERS: { runnersOrange: 2, runnersRed: 5 },
  subscribeRestaurantProfile: () => () => undefined,
  getSeatingBoard: async () => ({ tables: [] }),
}));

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
