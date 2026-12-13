import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FloorPanel } from "./FloorPanel";

vi.mock("./firebase", () => ({
  getFirebaseFunctions: () => ({}),
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async () => {
    if (name === "getBranchFloor") {
      return {
        data: {
          serviceRequests: [],
          tables: [{
            sessionId: "session-1",
            tableLabel: "6",
            grossTotalMinor: 41200,
            paidMinor: 18000,
            outstandingMinor: 23200,
            tipTotalMinor: 0,
            paymentsWithTipsCount: 0,
            openOrderCount: 1,
            activeTaskCount: 1,
            currency: "ILS",
            alerts: ["allergy", "alcohol", "quantity", "cash"],
          }],
        },
      };
    }
    return { data: {} };
  },
}));

describe("floor alerts", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows the stored attention kinds on the table", async () => {
    await act(async () => {
      root.render(<FloorPanel restaurantId="restaurant-a" branchId="branch-a" role="SHIFT_MANAGER" he={false} locale="en" />);
      await Promise.resolve();
    });
    const alerts = host.querySelector(".floor-alerts")?.textContent ?? "";
    expect(alerts).toContain("Allergy");
    expect(alerts).toContain("Alcohol");
    expect(alerts).toContain("Quantity");
    expect(alerts).toContain("Cash");
    expect(alerts).not.toContain("Remake");
    expect(alerts).not.toContain("Complaint");
  });
});
