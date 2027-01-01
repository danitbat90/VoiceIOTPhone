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

  it("IMP-06 localizes audit actions and appends the next page", async () => {
    const actions = [
      "CASH_COLLECTION_REVERSED", "CASH_COUNT_RECORDED", "COMPLAINT_ACKNOWLEDGED",
      "EXCEPTIONAL_CLOSURE_RECOVERED", "FLOOR_PLAN_SAVED", "GUEST_COMPLAINT_RECORDED",
      "GUEST_LIMIT_UPDATED", "GUEST_PAYMENT_REQUEST_CANCELLED", "ITEM_PAYMENT_ACCOUNT_CANCELLED",
      "ITEM_PAYMENT_ACCOUNT_CLOSED", "ITEM_PAYMENT_ACCOUNT_PAID", "ITEM_PAYMENT_ACCOUNT_RESERVED",
      "LINKED_COURSE_CANCELLED", "ORDER_ADJUSTED", "ORDER_LINE_APPROVED",
      "ORDER_LINE_COMPED", "ORDER_LINE_REJECTED", "ORDER_LINE_VOIDED",
      "PAYMENT_FAILED", "PAYMENT_RECORDED", "PREPARATION_CARD_READY",
      "PREPARATION_CARD_SERVED", "PREPARATION_CARD_UNDO_READY", "PREPARATION_CARD_UNDO_SERVED",
      "PREPARATION_RECALLED", "PREPARATION_RETURNED", "REMAKE_PRICED",
      "REMAKE_REQUESTED", "SCRUB_RETAINED_VOICE", "SERVICE_REQUEST_COMPLETED",
      "SERVICE_REQUEST_RECALLED", "STAFF_DEACTIVATED", "STAFF_INVITED",
      "STAFF_INVITE_CANCELLED", "STAFF_INVITE_REDEEMED", "STAFF_INVITE_RESENT",
      "STAFF_ORDER_SUBMITTED", "STAFF_REACTIVATED", "STAFF_ROLE_CHANGED",
      "STATION_ASSIGNMENT_CHANGED", "STATION_CREATED", "STATION_PAUSED",
      "STATION_RESUMED", "STATION_UPDATED", "STOCK_CHANGED",
      "TABLE_CLEARED", "TABLE_CLEARING_CORRECTED", "TABLE_CLEARING_UNDONE",
      "TABLE_CREATED", "TABLE_DELETED", "TABLE_ENTRY_TOKEN_DISABLED",
      "TABLE_ENTRY_TOKEN_ISSUED", "TABLE_ENTRY_TOKEN_REPLACED", "TABLE_ENTRY_TOKEN_REVOKED",
      "TABLE_MOVED", "TABLE_SESSION_CLOSED_EXCEPTIONAL", "TABLE_SESSION_CLOSED_NORMAL",
      "TABLE_SESSION_OPENED", "TABLE_SETTINGS_UPDATED", "UNPAID_SEAT_CLOSED",
      "WAITLIST_ADDED", "WAITLIST_REMOVED", "WAITLIST_SEATED",
    ];
    const rows = actions.map(action => ({
      id: action, action, actorName: "Dana", role: "SHIFT_MANAGER", affected: [], at: null,
    }));
    for (const locale of ["en", "he", "ru", "ar"]) {
      load.mockResolvedValue({ rows });
      await act(async () => root.render(<AuditHistory restaurantId="restaurant-a" locale={locale} />));
      expect(host.querySelectorAll("li")).toHaveLength(actions.length);
      expect(host.querySelector("details")).toBeNull();
      expect(host.textContent).toContain("Dana");
    }
    load.mockResolvedValueOnce({ rows: rows.slice(0, 1), next: {} })
      .mockResolvedValueOnce({ rows: [{ ...rows[1], before: { amountMinor: 2000 }, after: { amountMinor: 1000 } }] });
    await act(async () => root.render(<AuditHistory restaurantId="restaurant-a" branchId="branch-a" locale="en" />));
    await act(async () => host.querySelector("button")!.click());
    expect(host.querySelectorAll("li")).toHaveLength(2);
    expect(host.textContent).toContain("Amount: 20.00");
    expect(host.textContent).toContain("Amount: 10.00");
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
