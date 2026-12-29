import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FloorPanel } from "./FloorPanel";
import { clearAttempt, pendingAttempt, sendAttempt } from "./floorRetry";

vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}) }));
vi.mock("./StaffOrderEntry", () => ({ StaffOrderEntry: () => null }));

const api = vi.hoisted(() => ({
  calls: [] as Array<{ name: string; body: Record<string, unknown> }>,
  failure: null as unknown,
  payable: 6000,
  stuck: [] as unknown[],
  tasks: [] as unknown[],
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async (body: Record<string, unknown>) => {
    const session = { sessionId: "s1", tableLabel: "6", currency: "ILS", grossTotalMinor: 6000, paidMinor: 0,
      outstandingMinor: api.payable, openOrderCount: 1, activeTaskCount: 0 };
    if (name === "getBranchFloor") return { data: { tables: [session], stuckTables: api.stuck, serviceRequests: [] } };
    if (name === "getTableFloor") {
      return { data: {
        session: { ...session, status: "OPEN", reservedMinor: 0, sharedPayableMinor: api.payable },
        cashItemsCoverAll: true,
        cashItems: [
          { orderId: "o1", lineId: "l1", participantId: "dana", name: "Pasta", quantity: 2, unitMinor: 2000 },
          { orderId: "o2", lineId: "l2", shareParticipantId: "ben", participantId: "ben", name: "Salad", quantity: 1, unitMinor: 2000 },
        ],
        orders: [{ orderId: "o1", status: "SUBMITTED", lines: [{ lineId: "l1", name: "Pasta", quantity: 3, quantityCancelled: 1, notes: "" }] }],
        tasks: api.tasks, accounts: [], requests: [],
        payments: [{ paymentId: "legacy", method: "CASH", billAmountMinor: 1500, totalCollectedMinor: 1500 }],
        participants: [
          { participantId: "dana", displayName: "Dana", unpaidBalanceMinor: 4000 },
          { participantId: "ben", displayName: "Ben" },
          { participantId: "eli", displayName: "Eli", unpaidClosed: true, unpaidMinor: 700 },
        ],
      } };
    }
    api.calls.push({ name, body });
    if (api.failure) throw api.failure;
    return { data: {} };
  },
}));

describe("floor payment integrity", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(api, { calls: [], failure: null, payable: 6000, stuck: [], tasks: [] });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    clearAttempt("cash:s1");
    clearAttempt("correction:s1");
  });

  async function open(role = "SHIFT_MANAGER") {
    await act(async () => {
      root.render(<FloorPanel restaurantId="r1" branchId="b1" role={role} he={false} locale="en" cashEnabled initialSessionId="s1" />);
    });
    await act(async () => { await Promise.resolve(); });
  }

  const button = (label: string) => {
    const found = [...host.querySelectorAll("button")].find((node) => node.textContent === label);
    if (!found) throw new Error(`Missing button ${label}`);
    return found;
  };
  const click = (node: HTMLElement) => act(async () => { node.click(); });
  const field = <T extends HTMLInputElement | HTMLSelectElement>(label: string) => {
    const found = [...host.querySelectorAll("label")].find((node) => node.textContent?.startsWith(label))?.querySelector<T>("input, select");
    if (!found) throw new Error(`Missing field ${label}`);
    return found;
  };
  const set = (node: HTMLInputElement | HTMLSelectElement, value: string) => act(async () => {
    const proto = node instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(node, value);
    node.dispatchEvent(new Event(node instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  const calls = (name: string) => api.calls.filter((call) => call.name === name).map((call) => call.body);

  it("IMP-66 serves every item of a ready card once and excludes other cards", async () => {
    api.tasks = ["a", "b", "c"].map((taskId, index) => ({
      taskId, status: "READY", readyBatchId: index < 2 ? "batch" : "other",
      preparationVersion: index + 1, stationName: "Grill", quantity: 1, name: taskId,
    }));
    await open();
    await act(async () => {
      button("Mark served").click();
      button("Mark served").click();
    });
    expect(calls("advancePreparationTask")).toEqual([{
      action: "SERVED", sessionId: "s1", batchId: "batch",
      tasks: [{ taskId: "a", version: 1 }, { taskId: "b", version: 2 }],
    }]);
  });

  it("IMP-43 records the full remainder without a selection", async () => {
    await open();
    await click(button("Record cash"));
    const [body] = calls("recordStaffPayment");
    expect(body).toMatchObject({ sessionId: "s1", method: "CASH", billAmountMinor: 6000 });
    expect(body).not.toHaveProperty("selections");
    expect(body).not.toHaveProperty("participantIds");
    expect(body.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,80}$/);
  });

  it("IMP-43 sends only the selected guests", async () => {
    await open();
    await set(field<HTMLSelectElement>("Payment covers"), "GUESTS");
    expect(button("Record cash").disabled).toBe(true);
    await click(field<HTMLInputElement>("Dana"));
    await click(button("Record cash"));
    expect(calls("recordStaffPayment")[0]).toMatchObject({ billAmountMinor: 4000, participantIds: ["dana"] });
  });

  it("IMP-43 sends only the selected units and shares", async () => {
    await open();
    await set(field<HTMLSelectElement>("Payment covers"), "ITEMS");
    await click(field<HTMLInputElement>("Dana · Pasta"));
    await set(host.querySelector<HTMLInputElement>("input[aria-label='Dana · Pasta']")!, "1");
    await click(field<HTMLInputElement>("Ben · Salad"));
    await click(button("Record cash"));
    expect(calls("recordStaffPayment")[0]).toMatchObject({ billAmountMinor: 4000, selections: [
      { orderId: "o1", lineId: "l1", quantity: 1 },
      { orderId: "o2", lineId: "l2", quantity: 1, shareParticipantId: "ben" },
    ] });
  });

  it("IMP-43 shows a historical unallocated payment and blocks an underpaying selection", async () => {
    api.payable = 1000;
    await open();
    expect(host.textContent).toContain("Bill ₪15.00");
    await set(field<HTMLSelectElement>("Payment covers"), "GUESTS");
    await click(field<HTMLInputElement>("Ben"));
    expect(host.textContent).toContain("above the remaining bill");
    expect(button("Record cash").disabled).toBe(true);
    await set(field<HTMLSelectElement>("Payment covers"), "REMAINDER");
    expect(button("Record cash").disabled).toBe(false);
  });

  it("IMP-43 keeps an unknown payment outcome and retries only that payment", async () => {
    await open();
    await set(field<HTMLSelectElement>("Payment covers"), "GUESTS");
    await click(field<HTMLInputElement>("Ben"));
    api.failure = Object.assign(new Error("timeout"), { code: "functions/deadline-exceeded" });
    await click(button("Record cash"));
    expect(host.textContent).not.toContain("Record cash");
    expect(host.textContent).not.toContain("Payment covers");
    expect(sessionStorage.getItem("gaia-floor-retry:cash:s1")).toContain("ben");

    act(() => root.unmount());
    root = createRoot(host);
    await open();
    api.failure = null;
    await click(button("Retry payment"));
    const [first, second] = calls("recordStaffPayment");
    expect(second).toEqual(first);
    expect(pendingAttempt("cash:s1")).toBeNull();
    expect(button("Record cash")).toBeTruthy();
  });

  it("IMP-43 does not replace an unresolved attempt and releases a rejected one", async () => {
    const sent: unknown[] = [];
    await expect(sendAttempt("cash:s1", { billAmountMinor: 100 }, async (body) => { sent.push(body); throw new Error("offline"); })).rejects.toThrow("offline");
    await sendAttempt("cash:s1", { billAmountMinor: 900 }, async (body) => { sent.push(body); });
    expect(sent[1]).toEqual(sent[0]);
    await expect(sendAttempt("cash:s1", { billAmountMinor: 100 }, async () => { throw { code: "functions/failed-precondition" }; })).rejects.toBeTruthy();
    expect(pendingAttempt("cash:s1")).toBeNull();
  });

  it("IMP-45 offers no exceptional closure and resolves a stuck table with a reason", async () => {
    api.stuck = [{ sessionId: "old", tableLabel: "9", outstandingMinor: 3000, activeTaskCount: 1, reason: "party left", currency: "ILS" }];
    await open();
    expect(host.textContent).not.toContain("Close with balance");
    expect(host.textContent).not.toContain("Reason for the balance");
    expect(host.querySelector(".floor-close form")).toBeNull();
    expect(host.textContent).toContain("close each unpaid seat");
    expect(button("Resolve table").disabled).toBe(true);
    await set(host.querySelector<HTMLInputElement>("section[aria-label='Stuck tables'] input")!, "resolve it");
    await click(button("Resolve table"));
    expect(calls("closeTableSession")).toEqual([{ sessionId: "old", mode: "RECOVER_EXCEPTIONAL", reason: "resolve it" }]);
  });

  it("IMP-02 keeps unpaid seat closure unavailable to an owner with an outstanding bill", async () => {
    await open("RESTAURANT_OWNER");
    expect(host.textContent).toContain("Manager correction");
    expect(host.textContent).toContain("Left to pay");
    expect(host.textContent).not.toContain("Close unpaid seat");
    expect(calls("closeUnpaidSeat")).toEqual([]);
  });

  it("IMP-45 hides recovery from an owner", async () => {
    api.stuck = [{ sessionId: "old", tableLabel: "9", outstandingMinor: 3000, activeTaskCount: 1, reason: "", currency: "ILS" }];
    await open("RESTAURANT_OWNER");
    expect(host.textContent).not.toContain("Resolve table");
  });

  it("IMP-45 hides recovery from a platform admin", async () => {
    api.stuck = [{ sessionId: "old", tableLabel: "9", outstandingMinor: 3000, activeTaskCount: 1, reason: "", currency: "ILS" }];
    await open("PLATFORM_ADMIN");
    expect(button("Close unpaid seat")).toBeTruthy();
    expect(host.querySelector("section[aria-label='Stuck tables']")).toBeNull();
    expect(host.textContent).not.toContain("Resolve table");
    expect(calls("closeTableSession")).toEqual([]);
  });

  it("IMP-68 requires a fresh reason and cancels without writing", async () => {
    await open();
    await click(button("Comp item"));
    expect(host.querySelector("dialog")?.textContent).toContain("Pasta");
    await set(field<HTMLInputElement>("Reason"), "   ");
    expect(button("Confirm").disabled).toBe(true);
    await set(field<HTMLInputElement>("Reason"), "mistake");
    await click(button("Cancel"));
    expect(calls("adjustSubmittedOrderLine")).toHaveLength(0);
    await click(button("Comp item"));
    expect(button("Confirm").disabled).toBe(true);
    await set(field<HTMLInputElement>("Reason"), "comp");
    await click(button("Confirm"));
    expect(calls("adjustSubmittedOrderLine")[0]).toMatchObject({ action: "COMP", reason: "comp" });
  });

  it("IMP-68 confirms the guest and the exact unpaid balance", async () => {
    await open();
    await set(field<HTMLSelectElement>("Guest"), "dana");
    await click(button("Close unpaid seat"));
    expect(host.querySelector("dialog")?.textContent).toMatch(/Dana.*40/);
    expect(button("Confirm").disabled).toBe(true);
    await set(field<HTMLInputElement>("Reason"), "left");
    await click(button("Confirm"));
    expect(calls("closeUnpaidSeat")[0]).toMatchObject({ participantId: "dana", expectedUnpaidMinor: 4000, reason: "left" });
  });

  it("IMP-64 edits from the remaining quantity and omits an unchanged quantity", async () => {
    await open();
    await click(button("Edit item"));
    await set(field<HTMLInputElement>("Reason"), "fix");
    expect(field<HTMLInputElement>("Quantity").value).toBe("2");
    await set(field<HTMLInputElement>("Notes"), "no salt");
    await click(button("Save edit"));
    const [body] = calls("adjustSubmittedOrderLine");
    expect(body).toMatchObject({ action: "EDIT", notes: "no salt", reason: "fix" });
    expect(body).not.toHaveProperty("quantity");
    expect(body.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,80}$/);
  });

  it("IMP-64 retries an unknown correction with the same key", async () => {
    await open();
    await click(button("Void item"));
    await set(field<HTMLInputElement>("Reason"), "fix");
    await set(field<HTMLInputElement>("Void quantity"), "1");
    api.failure = Object.assign(new Error("offline"), { code: "functions/unavailable" });
    await click(button("Confirm"));
    expect(button("Void item").disabled).toBe(true);
    expect(button("Edit item").disabled).toBe(true);
    api.failure = null;
    await click(button("Retry correction"));
    const [first, second] = calls("adjustSubmittedOrderLine");
    expect(first).toMatchObject({ action: "VOID", quantity: 1 });
    expect(second).toEqual(first);
    expect(host.textContent).not.toContain("Retry correction");
  });

  it("IMP-65 lists a closed seat and its written-off amount", async () => {
    await open();
    expect(host.textContent).toContain("Eli · Seat closed, written off ₪7.00");
    expect([...field<HTMLSelectElement>("Guest").options].map((option) => option.value)).not.toContain("eli");
  });
});
