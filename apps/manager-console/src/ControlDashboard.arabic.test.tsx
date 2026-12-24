import type { BranchProfile, RestaurantProfile, TableProfile, UserProfile } from "@voice-iot-waiter/firebase-data";
import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ControlDashboard } from "./ControlDashboard";
import { NavigationGuardProvider } from "./navigationGuard";

const hours = { sun: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] };
const restaurant: RestaurantProfile = {
  id: "restaurant-a",
  name: "Harbor",
  timezone: "Asia/Jerusalem",
  contactEmail: "harbor@example.com",
  phone: "",
  active: true,
} as RestaurantProfile;
const branch: BranchProfile = {
  id: "branch-a",
  restaurantId: "restaurant-a",
  name: "Port",
  address: "",
  timezone: "Asia/Jerusalem",
  active: true,
  orderingEnabled: true,
  kitchenStatus: "OPEN",
  estimatedWaitMinutes: 10,
  weeklyHours: hours,
};
const table: TableProfile = {
  id: "table-8",
  restaurantId: "restaurant-a",
  branchId: "branch-a",
  label: "8",
  active: true,
  area: "INSIDE",
  posX: 10,
  posY: 20,
  publicToken: "abcdefghijklmnopqrstuvwxyz0123456789ABCD",
  publicTokenState: "ACTIVE",
};
const owner: UserProfile = {
  uid: "owner-1",
  role: "RESTAURANT_OWNER",
  displayName: "Owner",
  email: "owner@example.com",
  active: true,
  restaurantIds: ["restaurant-a"],
  restaurantId: null,
  branchId: null,
};

vi.mock("./firebase", () => ({
  getDb: () => ({}),
  getFirebaseAuth: () => ({}),
  getFirebaseFunctions: () => ({}),
  initFirebase: () => undefined,
}));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async () => {
    if (name === "listRestaurantStaff") return { data: { users: [owner] } };
    if (name === "listStaffInvites") return { data: { invites: [] } };
    return { data: {} };
  },
}));
vi.mock("./StationPairing", () => ({ StationPairing: () => null }));
vi.mock("./RestaurantOperations", () => ({ RestaurantOperations: () => null }));
vi.mock("./ConversationsPanel", () => ({ ConversationsPanel: () => null }));
vi.mock("./KnowledgePanel", () => ({ KnowledgePanel: () => null }));
vi.mock("./AdminSettings", () => ({ AdminSettings: () => null }));
vi.mock("./ThemeSettings", () => ({ ThemeSettings: () => null }));
vi.mock("./AuditHistory", () => ({ AuditHistory: () => <div>سجل التدقيق</div> }));
vi.mock("./SeatingBoard", () => ({ SeatingBoard: () => <div>Seating</div> }));
vi.mock("./useRestaurantTheme", () => ({ useRestaurantThemeId: () => undefined }));
vi.mock("@voice-iot-waiter/firebase-data", async () => {
  const actual = await vi.importActual<typeof import("@voice-iot-waiter/firebase-data")>("@voice-iot-waiter/firebase-data");
  return {
    ...actual,
    subscribeRestaurants: (_db: unknown, _profile: unknown, onChange: (rows: RestaurantProfile[]) => void) => {
      onChange([restaurant]);
      return () => undefined;
    },
    subscribeRestaurantResources: (_db: unknown, _restaurantId: string, onChange: (data: { branches: BranchProfile[]; tables: TableProfile[] }) => void) => {
      onChange({ branches: [branch], tables: [table] });
      return () => undefined;
    },
    subscribeRestaurantProfile: (_db: unknown, _restaurantId: string, onChange: (data: { themeId: string }) => void) => {
      onChange({ themeId: "gaia-bronze" });
      return () => undefined;
    },
    setBranchActive: async () => undefined,
  };
});

describe("ControlDashboard Arabic chrome", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.setItem("voice-iot-locale", "ar");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
  });

  async function render() {
    await act(async () => {
      root.render(
        <I18nProvider>
          <ThemeProvider>
            <NavigationGuardProvider>
              <ControlDashboard profile={owner} onOpenBranch={() => undefined} />
            </NavigationGuardProvider>
          </ThemeProvider>
        </I18nProvider>,
      );
      await Promise.resolve();
    });
  }

  function nav(label: string) {
    return [...host.querySelectorAll("button")].find((button) => button.textContent?.includes(label));
  }

  it("shows Arabic branch, audit, hours, and QR labels instead of English fallbacks", async () => {
    await render();
    await act(async () => { nav("الفروع")?.click(); await Promise.resolve(); });
    expect(host.textContent).not.toContain("All branches");
    expect(host.textContent).not.toContain("min wait");
    expect(host.querySelector(".status-chip")?.textContent).not.toBe("OPEN");
    expect(host.querySelector('[aria-label="sun open"]')).toBeNull();
    expect(host.querySelector('[aria-label="sun close"]')).toBeNull();

    await act(async () => { nav("التدقيق")?.click(); await Promise.resolve(); });
    expect(host.querySelector(".resource-section-head h2")?.textContent).toBe("التدقيق");
    expect(host.textContent).not.toContain("All branches");
    expect(host.textContent).toContain("كل الفروع");
    expect(host.textContent).not.toMatch(/\bAudit\b/);

    await act(async () => { nav("الطاولات")?.click(); await Promise.resolve(); });
    expect(host.textContent).not.toContain("Print all active QR codes");
    expect(host.textContent).not.toContain("Download all QR codes as PDF");
    expect(host.textContent).not.toContain("Download all QR codes as SVG");

    await act(async () => { nav("الفروع")?.click(); await Promise.resolve(); });
    const disable = [...host.querySelectorAll("button")].find((button) => button.textContent === "إيقاف");
    await act(async () => { disable?.click(); await Promise.resolve(); });
    expect(host.textContent).not.toContain("Branch disabled.");
    expect(host.textContent).not.toContain("Branch enabled.");
  });
});
