import type { UserProfile } from "@voice-iot-waiter/firebase-data";
import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManagerQueue } from "./ManagerQueue";
import { NavigationGuardProvider } from "./navigationGuard";

const calls: string[] = [];
let branchAvailable = true;

vi.mock("./firebase", () => ({
  getDb: () => ({}),
  getFirebaseFunctions: () => ({}),
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async (data?: { stationId?: string; status?: string }) => {
    calls.push(name);
    if (name === "getBranchApprovalHistory") {
      const scope = data as { restaurantId: string; branchId: string };
      calls.push(`history:${scope.restaurantId}:${scope.branchId}`);
      return { data: { rows: [{
        id: "log", actorId: "former-manager", actorName: "Dana", role: "SHIFT_MANAGER", approved: false,
        orderId: "order-a", taskId: "task-a", reason: "ID required", at: 12345,
      }] } };
    }
    if (name === "listStationDevices") return { data: { devices: [
      { id: "k", stationId: "station-1", mode: "KITCHEN", online: true, lastSeenMs: 1 },
      { id: "h", stationId: null, mode: "HOSTESS", online: false, lastSeenMs: 1 },
    ] } };
    if (name === "listPreparationStations") {
      return { data: { stations: [{ id: "station-1", name: "Grill", status: data?.status === "PAUSED" ? "PAUSED" : "ACTIVE" }] } };
    }
    if (name === "setPreparationStationStatus") {
      return { data: { stationId: data?.stationId, status: data?.status } };
    }
    return { data: {} };
  },
}));

vi.mock("./FloorPanel", () => ({ FloorPanel: () => <div>Floor panel</div> }));
vi.mock("./KitchenBoard", () => ({ KitchenBoard: ({ mode }: { mode: string }) => <div>{mode} panel</div> }));
vi.mock("./ApprovalsBoard", () => ({ ApprovalsBoard: () => <div>Approvals panel</div> }));
vi.mock("./RunnersBoard", () => ({ RunnersBoard: () => <div>Runners panel</div> }));
vi.mock("./ConversationsPanel", () => ({ ConversationsPanel: () => <div>Conversations panel</div> }));
vi.mock("./SeatingBoard", () => ({ SeatingBoard: () => <div>Seating panel</div> }));
vi.mock("./EndOfDayReport", () => ({ EndOfDayReport: () => <div>Report panel</div> }));
vi.mock("./useRestaurantTheme", () => ({ useRestaurantThemeId: () => undefined }));

vi.mock("@voice-iot-waiter/firebase-data", async () => {
  const actual = await vi.importActual<typeof import("@voice-iot-waiter/firebase-data")>("@voice-iot-waiter/firebase-data");
  return {
    ...actual,
    subscribeRestaurantProfile: (_db: unknown, _id: string, onChange: (data: { themeId: string; cashPaymentsEnabled: boolean }) => void) => {
      onChange({ themeId: "gaia-bronze", cashPaymentsEnabled: true });
      return () => undefined;
    },
    getAuditHistory: async (_db: unknown, restaurantId: string, branchId: string) => {
      calls.push(`audit:${restaurantId}:${branchId}`);
      return { rows: [{
        id: "audit-1", actorId: "former-manager", actorName: "Dana", role: "SHIFT_MANAGER",
        action: "ORDER_LINE_VOIDED", restaurantId, branchId, reason: "wrong dish",
        affected: ["orderId:order-a"], before: null, after: null, at: 12345,
      }] };
    },
    getApprovalHistory: async (_db: unknown, restaurantId: string, branchId: string) => {
      calls.push(`history:${restaurantId}:${branchId}`);
      return { rows: [{
        id: "log", actorId: "former-manager", actorName: "Dana", role: "SHIFT_MANAGER", approved: false,
        orderId: "order-a", taskId: "task-a", reason: "ID required", at: 12345,
      }] };
    },
    subscribeBranchResources: (_db: unknown, _restaurantId: string, _branchId: string, onChange: (data: { branch: { id: string; orderingEnabled: boolean; kitchenStatus: string; estimatedWaitMinutes: number } | null; tables: [] }) => void, _fail: unknown, onLive: (live: boolean) => void) => {
      onLive(true);
      onChange({
        branch: branchAvailable ? { id: "branch-a", orderingEnabled: true, kitchenStatus: "OPEN", estimatedWaitMinutes: 0 } : null,
        tables: [],
      });
      return () => undefined;
    },
    subscribeMenuData: (_db: unknown, _restaurantId: string, onChange: (data: { menus: []; categories: []; items: []; branchSettings: [] }) => void) => {
      onChange({ menus: [], categories: [], items: [], branchSettings: [] });
      return () => undefined;
    },
    subscribeMenuStock: (_db: unknown, _restaurantId: string, onChange: (data: { items: Record<string, never>; branchSettings: Record<string, never> }) => void) => {
      onChange({ items: {}, branchSettings: {} });
      return () => undefined;
    },
  };
});

const manager: UserProfile = {
  uid: "manager-1",
  role: "SHIFT_MANAGER",
  displayName: "Noa",
  email: "noa@example.com",
  active: true,
  restaurantIds: [],
  restaurantId: "restaurant-a",
  branchId: "branch-a",
};

describe("shift manager console", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    calls.length = 0;
    branchAvailable = true;
    localStorage.clear();
    localStorage.setItem("voice-iot-locale", "en");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  async function render(profile = manager) {
    await act(async () => {
      root.render(
        <I18nProvider>
          <ThemeProvider>
            <NavigationGuardProvider>
              <ManagerQueue profile={profile} restaurantId="restaurant-a" branchId="branch-a" />
            </NavigationGuardProvider>
          </ThemeProvider>
        </I18nProvider>,
      );
      await Promise.resolve();
    });
  }

  it("blocks disabled accounts, legacy workers, and unrelated branches or restaurants", async () => {
    for (const change of [
      { active: false }, { role: "WAITER" }, { role: "HOSTESS" }, { role: "KITCHEN_EMPLOYEE" },
      { branchId: "branch-b" }, { role: "RESTAURANT_OWNER", restaurantIds: ["restaurant-b"] },
    ] satisfies Partial<UserProfile>[]) {
      await render({ ...manager, ...change });
      expect(host.querySelector(".queue-view")).toBeNull();
    }
    expect(calls).toEqual([]);
  });

  it("IMP-02 does not show a branch console for a mismatched restaurant and branch", async () => {
    branchAvailable = false;
    await render({ ...manager, role: "RESTAURANT_OWNER", restaurantIds: ["restaurant-a"], restaurantId: null, branchId: null });
    expect(host.querySelector(".queue-view")).toBeNull();
    expect(host.querySelector("[role=alert]")).not.toBeNull();
    expect(calls).not.toContain("listStationDevices");
  });

  it("IMP-02 opens the five-tab owner console on the floor map with recovery alerts", async () => {
    await render({ ...manager, role: "RESTAURANT_OWNER", restaurantIds: ["restaurant-a"], restaurantId: null, branchId: null });
    expect([...host.querySelectorAll(".tabs-shift .tab")].map(button => button.textContent))
      .toEqual(["Tables", "Menu", "Approvals", "Stations", "Report"]);
    expect(host.querySelector(".tab.is-active")?.textContent).toBe("Tables");
    expect(host.textContent).toContain("Seating panel");
    expect(host.textContent).toContain("Floor panel");
    expect(host.querySelector(".station-recovery")).not.toBeNull();
    expect(calls).toContain("listStationDevices");
    const click = async (label: string) => {
      const button = [...host.querySelectorAll("button")].find(node => node.textContent === label);
      expect(button).toBeDefined();
      await act(async () => button!.click());
    };
    await click("Stations");
    expect(host.textContent).toContain("Grill");
    await click("Open kitchen");
    expect(host.textContent).toContain("kitchen panel");
    await click("Back to stations");
    await click("Report");
    expect(host.textContent).toContain("Report panel");
  });

  it("IMP-06 loads named decision history on demand for the current branch", async () => {
    await render();
    const button = (name: string) => [...host.querySelectorAll("button")].find((el) => el.textContent === name);
    await act(async () => { button("Report")?.click(); });
    expect(calls).not.toContain("history:restaurant-a:branch-a");
    await act(async () => { button("Approval history")?.click(); });
    expect(calls).toContain("history:restaurant-a:branch-a");
    for (const value of ["Rejected", "Dana", "Shift manager", "order-a", "task-a", "ID required"]) {
      expect(host.textContent).toContain(value);
    }
    expect(host.textContent).not.toContain("SHIFT MANAGER");
    expect(button("Audit history")).toBeUndefined();
    expect(calls).not.toContain("audit:restaurant-a:branch-a");
  });

  it("uses the five spec tabs and opens a station from the stations list", async () => {
    await render();
    const tabs = [...host.querySelectorAll(".tabs-shift .tab")].map((button) => button.textContent);
    expect(tabs).toEqual(["Tables", "Menu", "Approvals", "Stations", "Report"]);
    expect(host.textContent).toContain("Seating panel");
    expect(host.textContent).toContain("Floor panel");
    expect(host.textContent).toContain("Seating");
    expect(host.textContent).toContain("Conversations");

    const stations = [...host.querySelectorAll("button")].find((button) => button.textContent === "Stations");
    await act(async () => { stations?.click(); await Promise.resolve(); });
    expect(host.textContent).toContain("Grill");
    expect(host.textContent).toContain("Active");
    expect(calls).toContain("listPreparationStations");

    const kitchen = [...host.querySelectorAll("button")].find((button) => button.textContent === "Open kitchen");
    await act(async () => { kitchen?.click(); });
    expect(host.textContent).toContain("kitchen panel");
    const back = [...host.querySelectorAll("button")].find((button) => button.textContent === "Back to stations");
    await act(async () => { back?.click(); await Promise.resolve(); });
    expect(host.textContent).toContain("Open kitchen");

    const pause = [...host.querySelectorAll("button")].find((button) => button.textContent === "Pause");
    await act(async () => { pause?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(calls).toContain("setPreparationStationStatus");
  });

  it("IMP-67 shows connection status and opens the hostess and custom stations", async () => {
    await render();
    const click = async (label: string) => {
      const button = [...host.querySelectorAll("button")].find(node => node.textContent === label);
      expect(button).toBeDefined();
      await act(async () => button!.click());
    };
    await click("Stations");
    expect(host.querySelector(".shift-station-list")?.textContent).toContain("GrillOnline");
    expect(host.querySelector(".shift-stations")?.textContent).toContain("Open hostessOffline");
    await click("Open hostess");
    expect(host.textContent).toContain("Seating panel");
    await click("Back to stations");
    await click("Grill");
    expect(host.textContent).toContain("kitchen panel");
  });

  it("keeps Hebrew RTL on the console", async () => {
    localStorage.setItem("voice-iot-locale", "he");
    await render();
    expect(document.documentElement.dir).toBe("rtl");
    expect(host.textContent).toContain("שולחנות");
    expect(host.textContent).toContain("עמדות");
  });

  it("shows Arabic shift tabs instead of English fallback", async () => {
    localStorage.setItem("voice-iot-locale", "ar");
    await render();
    expect(document.documentElement.dir).toBe("rtl");
    expect(host.textContent).toContain("الطاولات");
    expect(host.textContent).toContain("المحطات");
    expect(host.textContent).not.toContain("Tables");
  });

  it("shows Arabic kitchen-status labels on the shift menu tab", async () => {
    localStorage.setItem("voice-iot-locale", "ar");
    await render();
    const menu = [...host.querySelectorAll("button")].find((button) => button.textContent === "القائمة");
    await act(async () => { menu?.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(host.textContent).toContain("حالة المطبخ");
    expect(host.querySelector('select[name="kitchenStatus"] option[value="OPEN"]')?.textContent).toBe("مفتوح");
    expect(host.querySelector('select[name="kitchenStatus"] option[value="OPEN"]')?.textContent).not.toBe("OPEN");
    expect(host.textContent).not.toContain("Accept orders");
  });
});
