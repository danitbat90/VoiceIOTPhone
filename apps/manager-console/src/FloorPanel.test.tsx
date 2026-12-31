import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FloorPanel } from "./FloorPanel";

vi.mock("./firebase", () => ({
  getFirebaseFunctions: () => ({}),
}));
vi.mock("./StaffOrderEntry", () => ({ StaffOrderEntry: () => null }));

const floorApi = vi.hoisted(() => ({ failFloor: false, failAction: false, cash: false, record: vi.fn() }));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async (input: unknown) => {
    if (name === "recordStaffPayment") floorApi.record(input);
    if (name === "getBranchFloor") {
      if (floorApi.failFloor) return Promise.reject("offline");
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
            alerts: ["allergy", "alcohol", "quantity", "cash", "remake", "complaint", "late", "failedPayment"],
          }],
        },
      };
    }
    if (floorApi.failAction) return Promise.reject("offline");
    if (name === "getTableFloor") {
      return { data: {
        session: { status: "OPEN", sessionId: "session-1", tableLabel: "6", currency: "ILS", outstandingMinor: 23200 },
        tasks: [
          { taskId: "first", name: "Wine", quantity: 1, status: "HELD", approvalPending: true, alcoholApproval: true },
          { taskId: "allergy-missing", name: "Hummus", quantity: 1, status: "HELD", approvalPending: true, allergyFlag: true, hasAllergyDisclosure: true },
        ],
        accounts: [
          { accountId: "reserved", status: "RESERVED", providerId: "payplus", billAmountMinor: 500, lines: [] },
          ...(floorApi.cash ? [{ accountId: "paid", status: "PAID", billAmountMinor: 2000, lines: [] }] : []),
        ],
        payments: [
          ...(floorApi.cash ? [{ paymentId: "old", method: "CASH", itemPaymentAccountId: "paid", billAmountMinor: 2000 }] : []),
          { paymentId: "past", method: "EXTERNAL_CARD_TERMINAL", billAmountMinor: 18000, tipAmountMinor: 1500 },
          { paymentId: "test", method: "PAYPLUS_CARD", recordingSource: "PAYPLUS_SANDBOX", billAmountMinor: 1000 },
          { paymentId: "live", method: "PAYPLUS_CARD", recordingSource: "PAYPLUS_LIVE", billAmountMinor: 1000 },
        ],
        requests: floorApi.cash ? [{ intentId: "open", billAmountMinor: 2000 }] : [],
        orders: [{ orderId: "order-1", status: "SUBMITTED", lines: [{ lineId: "line-1", name: "Sea bass", quantity: 1 }] }],
        participants: [{ participantId: "guest-1", displayName: "Dana" }],
        remakes: [{ remakeId: "remake-1", priceMinor: 3200, currency: "ILS", canWaive: false, name: "Sea bass", guestName: "Dana", reason: "cold", charge: null, status: "PENDING" }],
        complaints: [{ requestId: "c1", kind: "RETURN_DISH", note: "cold", status: "PENDING", remakeRequested: true }],
      } };
    }
    return { data: {} };
  },
}));

describe("floor alerts", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    floorApi.failFloor = false;
    floorApi.failAction = false;
    floorApi.cash = false;
    floorApi.record.mockClear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("IMP-52 keeps paid cash reversible and requires a reason even with cash disabled", async () => {
    floorApi.cash = true;
    await act(async () => {
      root.render(<FloorPanel restaurantId="restaurant-a" branchId="branch-a" role="SHIFT_MANAGER" he={false} cashEnabled={false} />);
    });
    await act(async () => { host.querySelector<HTMLButtonElement>(".floor-table")!.click(); });
    expect(host.textContent).not.toContain("Close item account");
    expect(host.textContent).toContain("Record cash");
    const reverse = [...host.querySelectorAll("button")].find(button => button.textContent === "Reverse cash payment");
    await act(async () => { reverse!.click(); });
    const confirm = host.querySelector<HTMLButtonElement>('dialog button[type="submit"]')!;
    expect(confirm.disabled).toBe(true);
    const reason = host.querySelector<HTMLInputElement>("dialog input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Wrong payment");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { confirm.click(); });
    expect(floorApi.record).toHaveBeenCalledWith({
      sessionId: "session-1", action: "REVERSE_CASH", paymentId: "old", reason: "Wrong payment",
    });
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
    expect(alerts).toContain("Remake");
    expect(alerts).toContain("Complaint");
    expect(alerts).toContain("Late");
    expect(alerts).toContain("Failed payment");
  });

  it.each(["SHIFT_MANAGER", "RESTAURANT_OWNER", "PLATFORM_ADMIN", "WAITER", "HOSTESS", "KITCHEN_EMPLOYEE"])(
    "restricts first alcohol decisions to managers and preserves prior payments without terminal actions for %s", async (role) => {
      await act(async () => {
        root.render(<FloorPanel restaurantId="restaurant-a" branchId="branch-a" role={role} he={false} cashEnabled />);
      });
      await act(async () => { host.querySelector<HTMLButtonElement>(".floor-table")?.click(); });
      const manager = ["SHIFT_MANAGER", "RESTAURANT_OWNER", "PLATFORM_ADMIN"].includes(role);
      expect(host.textContent?.includes("Approve item")).toBe(manager);
      expect(host.textContent?.includes("Reject item")).toBe(manager);
      if (!manager) {
        expect(host.textContent).toBe("");
        return;
      }
      expect(host.textContent).toContain("Previous payment");
      expect(host.textContent).toContain("PayPlus card · Test");
      expect(host.textContent?.match(/PayPlus card · Test/g)).toHaveLength(1);
      expect(host.textContent).toContain("Record cash");
      expect(host.textContent).not.toMatch(/terminal|\btips?\b/i);
      expect(host.querySelector("[name='method']")).toBeNull();
      await act(async () => {
        root.render(<FloorPanel restaurantId="restaurant-a" branchId="branch-a" role={role} he={false} cashEnabled={false} />);
      });
      expect(host.textContent).not.toContain("Record cash");
      expect(host.textContent).toContain("Previous payment");
    },
  );

  it("uses Arabic approve, reject, reason, and allergy labels", async () => {
    await act(async () => {
      root.render(<FloorPanel restaurantId="restaurant-a" branchId="branch-a" role="SHIFT_MANAGER" he={false} locale="ar" />);
    });
    expect(host.textContent).toContain("حساسية");
    expect(host.textContent).toContain("طاولة");
    expect(host.textContent).toContain("الصالة");
    expect(host.textContent).not.toContain("Floor");
    await act(async () => { host.querySelector<HTMLButtonElement>(".floor-table")?.click(); });
    expect(host.textContent).toContain("موافقة");
    expect(host.textContent).toContain("رفض");
    expect(host.textContent).toContain("إلغاء الصنف");
    expect(host.textContent).toContain("بانتظار تأكيد PayPlus");
    expect(host.textContent).toContain("إرجاع الطبق");
    expect(host.textContent).not.toContain("RETURN_DISH");
    expect(host.querySelector("input[aria-label='سبب الرفض']")).not.toBeNull();
  });

  it("lets a shift manager void, comp, price a remake and close an unpaid seat with a reason", async () => {
    await act(async () => {
      root.render(<FloorPanel restaurantId="restaurant-a" branchId="branch-a" role="SHIFT_MANAGER" he={false} locale="en" />);
    });
    await act(async () => { host.querySelector<HTMLButtonElement>(".floor-table")?.click(); });
    expect(host.textContent).toContain("Void item");
    expect(host.textContent).toContain("Comp item");
    expect(host.textContent).toContain("Edit item");
    expect(host.textContent).not.toContain("Void quantity");
    expect(host.textContent).toContain("Charge once");
    expect(host.textContent).toContain("cannot be waived");
    expect(host.textContent).toContain("Close unpaid seat");
    expect(host.textContent).toContain("cold");
    const voidButton = [...host.querySelectorAll("button")].find((button) => button.textContent === "Void item");
    expect(voidButton?.disabled).toBe(false);
    await act(async () => { voidButton?.click(); });
    const dialog = host.querySelector("dialog");
    expect(dialog?.textContent).toContain("Void quantity");
    expect(dialog?.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
  });

  it("shows an Arabic floor-unavailable fallback instead of English", async () => {
    floorApi.failFloor = true;
    await act(async () => {
      root.render(<FloorPanel restaurantId="restaurant-a" branchId="branch-a" role="SHIFT_MANAGER" he={false} locale="ar" />);
      await Promise.resolve();
    });
    expect(host.textContent).toContain("الصالة غير متاحة");
    expect(host.textContent).not.toContain("Floor unavailable");
  });

  it("shows an Arabic action-failed fallback instead of English", async () => {
    await act(async () => {
      root.render(<FloorPanel restaurantId="restaurant-a" branchId="branch-a" role="SHIFT_MANAGER" he={false} locale="ar" />);
    });
    await act(async () => { host.querySelector<HTMLButtonElement>(".floor-table")?.click(); });
    floorApi.failAction = true;
    const approve = [...host.querySelectorAll("button")].find((button) => button.textContent === "موافقة");
    await act(async () => { approve?.click(); await Promise.resolve(); });
    expect(host.textContent).not.toContain("Action failed");
  });

  it("blocks floor approve until a free-text allergy disclosure is loaded", async () => {
    await act(async () => {
      root.render(<FloorPanel restaurantId="restaurant-a" branchId="branch-a" role="SHIFT_MANAGER" he={false} locale="en" />);
    });
    await act(async () => { host.querySelector<HTMLButtonElement>(".floor-table")?.click(); });
    const approveButtons = [...host.querySelectorAll("button")].filter((button) => button.textContent === "Approve item");
    expect(approveButtons).toHaveLength(2);
    expect(approveButtons[0]?.disabled).toBe(false);
    expect(approveButtons[1]?.disabled).toBe(true);
  });
});
