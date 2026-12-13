import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalsBoard } from "./ApprovalsBoard";

const calls: Array<{ name: string; data?: unknown }> = [];

vi.mock("./firebase", () => ({
  getDb: () => ({}),
  getFirebaseFunctions: () => ({}),
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => (data?: unknown) => {
    calls.push({ name, data });
    if (name === "listKitchenStations") {
      return Promise.resolve({ data: { stations: [{ id: "station-1", name: "Kitchen" }] } });
    }
    return Promise.resolve({ data: {} });
  },
}));

vi.mock("firebase/firestore", () => ({
  collection: () => ({}),
  query: () => ({}),
  where: () => ({}),
  onSnapshot: (_query: unknown, onNext: (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void) => {
    onNext({
      docs: [{
        id: "task-1",
        data: () => ({
          primaryComponent: true,
          approvalPending: true,
          status: "HELD",
          allergyFlag: true,
          guestAllergens: ["gluten", "egg"],
          nameSnapshot: "Shakshuka",
          quantity: 1,
          tableLabel: "6",
          tableSessionId: "session-1",
          guestDisplayName: "Dana",
          createdAt: { seconds: Math.floor(Date.now() / 1000) - 30 },
        }),
      }],
    });
    return () => undefined;
  },
}));

describe("Approvals board", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    calls.length = 0;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("requires a reason before reject and sends an explicit decision", async () => {
    await act(async () => {
      root.render(<ApprovalsBoard restaurantId="restaurant-a" branchId="branch-a" he={false} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.textContent).toContain("Allergy: Shakshuka (Gluten, Egg)");
    expect(host.textContent).toContain("Dana");
    expect(host.textContent).toContain("1 × Shakshuka");
    const reject = [...host.querySelectorAll("button")].find((button) => button.textContent === "Reject");
    expect(reject?.hasAttribute("disabled")).toBe(true);
    const reason = host.querySelector<HTMLInputElement>("input[aria-label='Rejection reason']");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(reason, "Contains gluten");
      reason?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(reject?.hasAttribute("disabled")).toBe(false);
    await act(async () => { reject?.click(); });
    expect(calls).toContainEqual({
      name: "approveTableOrderLine",
      data: { sessionId: "session-1", taskId: "task-1", decision: "REJECT", reason: "Contains gluten" },
    });

    const approve = [...host.querySelectorAll("button")].find((button) => button.textContent === "Approve");
    await act(async () => { approve?.click(); });
    expect(calls).toContainEqual({
      name: "approveTableOrderLine",
      data: { sessionId: "session-1", taskId: "task-1", decision: "APPROVE" },
    });
  });
});
