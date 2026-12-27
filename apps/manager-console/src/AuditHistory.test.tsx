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
    for (const value of ["Dana", "Shift manager", "Order line rejected", "Order: order-a", "ID required", "Pending", "Rejected"]) {
      expect(host.textContent).toContain(value);
    }
    expect(host.textContent).not.toContain("SHIFT MANAGER");
    expect(host.textContent).not.toContain("ORDER LINE REJECTED");
  });

  it("localizes Arabic audit roles and known actions", async () => {
    load.mockResolvedValue({
      rows: [{
        id: "log-2", actorId: "owner-1", actorName: "Noa", role: "RESTAURANT_OWNER",
        action: "TABLE_SESSION_OPENED", restaurantId: "restaurant-a", branchId: "branch-a",
        reason: "ID required", affected: [], before: "", after: "", at: 1_700_000_000_000,
      }],
    });
    await act(async () => {
      root.render(<I18nProvider><ThemeProvider><AuditHistory restaurantId="restaurant-a" branchId="branch-a" locale="ar" /></ThemeProvider></I18nProvider>);
    });
    expect(host.textContent).toContain("صاحب المطعم");
    expect(host.textContent).toContain("تم فتح زيارة الطاولة");
    expect(host.textContent).not.toContain("RESTAURANT OWNER");
    expect(host.textContent).not.toContain("TABLE SESSION OPENED");
  });

  it("localizes Arabic audit fields and nested values while preserving record identifiers", async () => {
    load.mockResolvedValue({ rows: [{
      id: "log-3", role: "STATION_DEVICE", action: "LEGACY_EVENT", affected: ["tableId:table:7"],
      before: "DISABLED", after: { role: "SHIFT_MANAGER", active: true, branchId: "ACTIVE" },
    }] });
    await act(async () => {
      root.render(<AuditHistory restaurantId="restaurant-a" locale="ar" />);
    });
    for (const value of ["جهاز المحطة", "إجراء غير معروف", "الطاولة: table:7", "معطّل", "مدير الوردية", "نشط: نعم", "الفرع: ACTIVE"]) {
      expect(host.textContent).toContain(value);
    }
    expect(host.textContent).not.toMatch(/STATION_DEVICE|tableId|branchId|SHIFT_MANAGER/);
    expect(host.querySelector("details bdi")?.textContent).toBe("LEGACY_EVENT");
  });

  it("shows Arabic audit chrome instead of English fallbacks", async () => {
    load.mockResolvedValue({ rows: [] });
    await act(async () => {
      root.render(<I18nProvider><ThemeProvider><AuditHistory restaurantId="restaurant-a" branchId="branch-a" locale="ar" /></ThemeProvider></I18nProvider>);
    });
    expect(host.textContent).toContain("سجل التدقيق");
    expect(host.textContent).toContain("لا توجد أحداث تدقيق");
    expect(host.textContent).not.toContain("Audit history");
    expect(host.textContent).not.toContain("No audit events recorded");
  });
});
