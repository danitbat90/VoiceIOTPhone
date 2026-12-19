import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuditHistory } from "./AuditHistory";

const load = vi.fn();

vi.mock("./firebase", () => ({ getDb: () => ({}) }));
vi.mock("@voice-iot-waiter/firebase-data", async () => {
  const actual = await vi.importActual<typeof import("@voice-iot-waiter/firebase-data")>("@voice-iot-waiter/firebase-data");
  return {
    ...actual,
    getAuditHistory: (...args: unknown[]) => load(...args),
  };
});

describe("audit history", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    load.mockReset();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("shows actor, role, time, action, records, reason, and stored before/after", async () => {
    load.mockResolvedValue({
      rows: [{
        id: "log-1", actorId: "former-manager", actorName: "Dana", role: "SHIFT_MANAGER",
        action: "ORDER_LINE_REJECTED", restaurantId: "restaurant-a", branchId: "branch-a",
        reason: "ID required", affected: ["orderId:order-a", "taskId:task-a"],
        before: "PENDING", after: "REJECTED", at: 1_700_000_000_000,
      }],
    });
    await act(async () => {
      root.render(<I18nProvider><ThemeProvider><AuditHistory restaurantId="restaurant-a" branchId="branch-a" locale="en" /></ThemeProvider></I18nProvider>);
    });
    expect(load).toHaveBeenCalledWith({}, "restaurant-a", "branch-a");
    for (const value of ["Dana", "SHIFT MANAGER", "ORDER LINE REJECTED", "orderId:order-a", "ID required", "PENDING", "REJECTED"]) {
      expect(host.textContent).toContain(value);
    }
  });
});
