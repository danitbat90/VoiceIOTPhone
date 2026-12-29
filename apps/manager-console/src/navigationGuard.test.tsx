import type { BranchProfile, RestaurantProfile, TableProfile, UserProfile } from "@voice-iot-waiter/firebase-data";
import { I18nProvider, STORAGE_KEY, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { ControlDashboard } from "./ControlDashboard";
import { ManagerQueue } from "./ManagerQueue";
import { NavigationGuardProvider } from "./navigationGuard";

const harness = vi.hoisted(() => {
  const hours = { sun: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] };
  function restaurant(id: string, name: string): RestaurantProfile {
    return {
      id,
      name,
      timezone: "Asia/Jerusalem",
      contactEmail: `${id}@example.com`,
      phone: "",
      active: true,
    } as RestaurantProfile;
  }
  function branch(id: string, restaurantId: string, name: string): BranchProfile {
    return {
      id,
      restaurantId,
      name,
      address: "",
      timezone: "Asia/Jerusalem",
      active: true,
      orderingEnabled: true,
      kitchenStatus: "OPEN",
      estimatedWaitMinutes: 10,
      weeklyHours: hours,
    };
  }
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
  return {
    owner,
    restaurant,
    branch,
    loads: [] as Array<{ restaurantId: string; branchId: string }>,
    staff: [] as UserProfile[],
    tables: [] as TableProfile[],
    saveFloorPlan: vi.fn(async (functions?: unknown, input?: unknown) => {
      void functions;
      void input;
      return { updated: 1 };
    }),
    createUserProfile: vi.fn<(db: unknown, input: unknown) => Promise<void>>(async () => undefined),
    setUserActive: vi.fn<(db: unknown, uid: unknown, active: unknown) => Promise<void>>(async () => undefined),
    createStaffInvite: vi.fn<(input: unknown) => Promise<{ data: { token: string; inviteId: string } }>>(async () => ({ data: { token: "a".repeat(64), inviteId: "b".repeat(64) } })),
    listStaffInvites: vi.fn<(input: unknown) => Promise<{ data: { invites: [] } }>>(async () => ({ data: { invites: [] } })),
    listRestaurantStaff: vi.fn<(input: unknown) => Promise<{ data: { users: UserProfile[] } }>>(),
    setStaffActive: vi.fn<(input: unknown) => Promise<{ data: { ok: true } }>>(async () => ({ data: { ok: true } })),
    changeStaffRole: vi.fn<(input: unknown) => Promise<{ data: { ok: true } }>>(async () => ({ data: { ok: true } })),
    signOut: vi.fn(async (auth?: unknown) => {
      void auth;
    }),
    snapshot: {
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      canManageWaitlist: false,
      tables: [{
        id: "table-8",
        label: "8",
        active: true,
        area: "INSIDE" as const,
        posX: 10,
        posY: 20,
        seatingStatus: "FREE" as const,
        clearingOutstandingMinor: 0,
        publicToken: "abcdefghijklmnopqrstuvwxyz0123456789ABCD",
        publicTokenState: "ACTIVE" as const,
        session: null,
      }],
      waitlist: [],
    },
  };
});

vi.mock("./firebase", () => ({
  getDb: () => ({}),
  getFirebaseAuth: () => ({}),
  getFirebaseFunctions: () => ({}),
  initFirebase: () => undefined,
  sendResetEmail: vi.fn(),
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => {
    if (name === "listPreparationStations" || name === "listKitchenStations") return async () => ({ data: { stations: [] } });
    if (name === "listStationDevices") return async () => ({ data: { devices: [] } });
    if (name === "createStaffInvite") return (input: unknown) => harness.createStaffInvite(input);
    if (name === "listStaffInvites") return (input: unknown) => harness.listStaffInvites(input);
    if (name === "listRestaurantStaff") return async (input: unknown) => {
      harness.listRestaurantStaff(input);
      return { data: { users: harness.staff } };
    };
    if (name === "setStaffActive") return (input: unknown) => harness.setStaffActive(input);
    if (name === "changeStaffRole") return (input: unknown) => harness.changeStaffRole(input);
    return async () => ({ data: {} });
  },
}));

vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth: unknown, callback: (user: { uid: string } | null) => void) => {
    queueMicrotask(() => {
      void callback({ uid: "owner-1" });
    });
    return () => undefined;
  },
  signInWithEmailAndPassword: vi.fn(),
  signOut: (auth: unknown) => harness.signOut(auth),
}));

vi.mock("./FloorPanel", async () => {
  const { createElement } = await import("react");
  return { FloorPanel: () => createElement("div", null, "Floor panel") };
});

vi.mock("./KitchenBoard", async () => {
  const { createElement } = await import("react");
  return { KitchenBoard: () => createElement("div", null, "Kitchen panel") };
});

vi.mock("./ConversationsPanel", async () => {
  const { createElement } = await import("react");
  return { ConversationsPanel: () => createElement("div", null, "Conversations panel") };
});

vi.mock("@voice-iot-waiter/firebase-data", async () => {
  const actual = await vi.importActual<typeof import("@voice-iot-waiter/firebase-data")>("@voice-iot-waiter/firebase-data");
  const harbor = harness.restaurant("restaurant-a", "Harbor");
  const hill = harness.restaurant("restaurant-b", "Hill");
  const port = harness.branch("branch-a", "restaurant-a", "Port");
  const ridge = harness.branch("branch-b", "restaurant-a", "Ridge");
  const summit = harness.branch("branch-c", "restaurant-b", "Summit");
  return {
    ...actual,
    getUserProfile: async () => harness.owner,
    subscribeUserProfile: (_db: unknown, uid: string, onChange: (profile: UserProfile | null) => void) => {
      onChange(uid === harness.owner.uid ? harness.owner : null);
      return () => undefined;
    },
    getSeatingBoard: async (_functions: unknown, input: { restaurantId: string; branchId: string }) => {
      harness.loads.push({ restaurantId: input.restaurantId, branchId: input.branchId });
      return {
        ...harness.snapshot,
        restaurantId: input.restaurantId,
        branchId: input.branchId,
        tables: harness.snapshot.tables.map((table) => ({ ...table })),
      };
    },
    saveFloorPlan: (functions: unknown, input: unknown) => harness.saveFloorPlan(functions, input),
    subscribeRestaurants: (_db: unknown, _profile: unknown, onChange: (rows: RestaurantProfile[]) => void) => {
      onChange([harbor, hill]);
      return () => undefined;
    },
    subscribeRestaurantResources: (_db: unknown, restaurantId: string, onChange: (data: { branches: BranchProfile[]; tables: TableProfile[] }) => void) => {
      onChange(restaurantId === "restaurant-b"
        ? { branches: [summit], tables: [] }
        : { branches: [port, ridge], tables: harness.tables });
      return () => undefined;
    },
    subscribeRestaurantUsers: (_db: unknown, _profile: unknown, restaurantId: string, onChange: (rows: UserProfile[]) => void) => {
      onChange(restaurantId === "restaurant-a" ? harness.staff : []);
      return () => undefined;
    },
    createUserProfile: (db: unknown, input: unknown) => harness.createUserProfile(db, input),
    setUserActive: (db: unknown, uid: unknown, active: unknown) => harness.setUserActive(db, uid, active),
    subscribeBranchResources: (_db: unknown, restaurantId: string, branchId: string, onChange: (data: { branch: BranchProfile; tables: [] }) => void) => {
      onChange({ branch: harness.branch(branchId, restaurantId, "Port"), tables: [] });
      return () => undefined;
    },
    subscribeRestaurantProfile: (_db: unknown, restaurantId: string, onChange: (restaurant: { themeId: string } | null) => void) => {
      onChange({ themeId: restaurantId === "restaurant-b" ? "forest-gold" : "gaia-bronze" });
      return () => undefined;
    },
    subscribeMenuData: (_db: unknown, _restaurantId: string, onChange: (data: { menus: []; categories: []; items: []; modifiers: []; branchSettings: [] }) => void) => {
      onChange({ menus: [], categories: [], items: [], modifiers: [], branchSettings: [] });
      return () => undefined;
    },
    subscribeMenuStock: (_db: unknown, _restaurantId: string, onChange: (data: { items: Record<string, never>; branchSettings: Record<string, never> }) => void) => {
      onChange({ items: {}, branchSettings: {} });
      return () => undefined;
    },
  };
});

describe("floor plan navigation guard", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.setItem(STORAGE_KEY, "en");
    harness.loads.length = 0;
    harness.staff.length = 0;
    harness.saveFloorPlan.mockClear();
    harness.createUserProfile.mockClear();
    harness.tables.length = 0;
    harness.setUserActive.mockClear();
    harness.createStaffInvite.mockClear();
    harness.listStaffInvites.mockClear();
    harness.listRestaurantStaff.mockClear();
    harness.setStaffActive.mockClear();
    harness.changeStaffRole.mockClear();
    harness.signOut.mockClear();
  });

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    localStorage.removeItem(STORAGE_KEY);
    vi.restoreAllMocks();
  });

  async function mount(node: ReactNode) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(node);
    });
    await settle();
  }

  async function settle() {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  async function click(element: Element | null | undefined) {
    if (!element) throw new Error("missing click target");
    await act(async () => {
      element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  }

  function buttonNamed(scope: ParentNode, text: string) {
    return [...scope.querySelectorAll("button")].find((button) => button.textContent === text);
  }

  function navButton(label: string) {
    return [...host.querySelectorAll(".control-nav button")].find((button) => button.querySelector("span")?.textContent === label);
  }

  function tableButton(label: string) {
    return [...host.querySelectorAll("button")].find((button) => button.querySelector("strong")?.textContent === label);
  }

  async function chooseOption(select: HTMLSelectElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, value);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  async function fill(scope: ParentNode, name: string, value: string) {
    const input = scope.querySelector(`[name='${name}']`);
    if (!(input instanceof HTMLInputElement)) throw new Error(`${name} input missing`);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  async function waitFor(read: () => boolean, message: string) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if (read()) return;
      await settle();
    }
    throw new Error(message);
  }

  async function makeDirty(editLabel: string, patioLabel: string) {
    await waitFor(() => {
      const button = buttonNamed(host, editLabel) as HTMLButtonElement | undefined;
      return Boolean(button && !button.disabled);
    }, `edit control ${editLabel} did not load`);
    await click(buttonNamed(host, editLabel));
    if (!tableButton("8")) {
      for (const tab of host.querySelectorAll(".seating-areas button")) {
        await click(tab);
        if (tableButton("8")) break;
      }
    }
    await click(tableButton("8"));
    const assign = host.querySelector(".seating-assign");
    if (!assign) throw new Error("area assignment did not open");
    await click(buttonNamed(assign, patioLabel));
    expect(host.querySelector(".seating-unsaved")).not.toBeNull();
    expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe(patioLabel);
  }

  async function openTables(label = "Tables") {
    await click(navButton(label));
    await settle();
  }

  function branchSelect() {
    const select = host.querySelector(".control-content select");
    if (!(select instanceof HTMLSelectElement)) throw new Error("branch select missing");
    return select;
  }

  function restaurantSelect() {
    const select = host.querySelector("#restaurant-picker");
    if (!(select instanceof HTMLSelectElement)) throw new Error("restaurant select missing");
    return select;
  }

  async function renderDashboard(onOpenBranch = vi.fn()) {
    await mount(
      <I18nProvider>
        <ThemeProvider>
          <NavigationGuardProvider>
            <ControlDashboard profile={harness.owner} onOpenBranch={onOpenBranch} />
          </NavigationGuardProvider>
        </ThemeProvider>
      </I18nProvider>,
    );
    return onOpenBranch;
  }

  it("prints active QR codes only for the selected branch", async () => {
    const table = { ...harness.snapshot.tables[0], restaurantId: "restaurant-a", branchId: "branch-a" };
    harness.tables.push(table, { ...table, id: "paused", publicTokenState: "DISABLED" },
      { ...table, id: "other", branchId: "branch-b" }, { ...table, id: "inactive", active: false });
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      expect(document.querySelectorAll(".is-print-target .table-entry-qr svg")).toHaveLength(1);
    });
    try {
      await renderDashboard();
      await openTables();
      await click(buttonNamed(host, "Print all active QR codes (1)"));
      await waitFor(() => print.mock.calls.length === 1, "QR sheet was not printed");
      expect(document.querySelector(".is-print-target")).toBeNull();
    } finally {
      print.mockRestore();
    }
  });

  it("keeps the draft when a section change is declined and leaves only after discard", async () => {
    await renderDashboard();
    await openTables();
    await makeDirty("Edit floor plan", "Patio");
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);

    await click(navButton("Tables"));
    expect(host.querySelector(".navigation-guard")).toBeNull();

    await click(navButton("Team"));
    const dialog = host.querySelector(".navigation-guard [role='dialog']");
    expect(dialog?.getAttribute("dir")).toBe("ltr");
    expect(dialog?.textContent).toContain("Stay and keep editing");
    expect(dialog?.textContent).toContain("Discard and continue");
    await click(host.querySelector(".navigation-guard-stay"));
    expect(host.querySelector(".navigation-guard")).toBeNull();
    expect(host.querySelector(".control-nav button.is-active span")?.textContent).toBe("Tables");
    expect(host.querySelector(".seating-edit-banner")).not.toBeNull();
    expect(host.querySelector(".seating-unsaved")?.textContent).toBe("Unsaved changes");
    expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe("Patio");
    expect(host.textContent).not.toContain("Invite an owner or shift manager by email");

    await click(navButton("Team"));
    await click(host.querySelector(".navigation-guard-discard"));
    expect(host.querySelector(".navigation-guard")).toBeNull();
    expect(host.querySelector(".resource-section h2")?.textContent).toBe("Team");
    expect(host.querySelector(".seating-board")).toBeNull();
    expect(host.textContent).toContain("Invite an owner or shift manager by email");
    const unloaded = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unloaded);
    expect(unloaded.defaultPrevented).toBe(false);
  });

  it("declining a branch change keeps the branch and the whole draft", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await renderDashboard();
    await openTables();
    await makeDirty("Edit floor plan", "Patio");
    harness.loads.length = 0;

    await chooseOption(branchSelect(), "branch-b");
    expect(host.querySelector(".navigation-guard")).not.toBeNull();
    expect(branchSelect().value).toBe("branch-a");
    expect(confirm).not.toHaveBeenCalled();
    await click(host.querySelector(".navigation-guard-stay"));

    expect(branchSelect().value).toBe("branch-a");
    expect(restaurantSelect().value).toBe("restaurant-a");
    expect(host.querySelector(".section-heading h2")?.textContent).toBe("Harbor");
    expect(host.querySelector(".seating-board")?.classList.contains("is-editing")).toBe(true);
    expect(host.querySelector(".seating-unsaved")).not.toBeNull();
    expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe("Patio");
    expect(harness.loads).toEqual([]);

    await chooseOption(branchSelect(), "branch-b");
    await click(host.querySelector(".navigation-guard-discard"));
    expect(host.querySelector(".navigation-guard")).toBeNull();
    expect(branchSelect().value).toBe("branch-b");
    expect(host.querySelector(".seating-edit-banner")).toBeNull();
    expect(host.querySelector(".seating-unsaved")).toBeNull();
    expect(host.querySelector(".seating-board")?.classList.contains("is-editing")).toBe(false);
    await settle();
    expect(harness.loads.some((load) => load.branchId === "branch-b" && load.restaurantId === "restaurant-a")).toBe(true);
  });

  it("declining a restaurant change keeps the restaurant and the draft", async () => {
    await renderDashboard();
    await openTables();
    await makeDirty("Edit floor plan", "Patio");
    harness.loads.length = 0;

    await chooseOption(restaurantSelect(), "restaurant-b");
    expect(restaurantSelect().value).toBe("restaurant-a");
    await click(host.querySelector(".navigation-guard-stay"));
    expect(restaurantSelect().value).toBe("restaurant-a");
    expect(branchSelect().value).toBe("branch-a");
    expect(host.querySelector(".section-heading h2")?.textContent).toBe("Harbor");
    expect(host.querySelector(".seating-unsaved")).not.toBeNull();
    expect(harness.loads).toEqual([]);

    await chooseOption(restaurantSelect(), "restaurant-b");
    await click(host.querySelector(".navigation-guard-discard"));
    expect(restaurantSelect().value).toBe("restaurant-b");
    expect(host.querySelector(".section-heading h2")?.textContent).toBe("Hill");
    expect(branchSelect().value).toBe("branch-c");
    expect(host.querySelector(".seating-edit-banner")).toBeNull();
    expect(host.querySelector(".seating-unsaved")).toBeNull();
    await settle();
    expect(harness.loads.some((load) => load.restaurantId === "restaurant-b" && load.branchId === "branch-c")).toBe(true);
  });

  it("asks before opening another branch surface and continues only after discard", async () => {
    const onOpenBranch = await renderDashboard();
    await openTables();
    await makeDirty("Edit floor plan", "Patio");
    await click(navButton("Branches"));
    await click(host.querySelector(".navigation-guard-stay"));
    expect(host.querySelector(".seating-unsaved")).not.toBeNull();
    expect(host.textContent).not.toContain("Open live queue");

    await click(navButton("Branches"));
    await click(host.querySelector(".navigation-guard-discard"));
    expect(host.querySelector(".seating-board")).toBeNull();
    expect(host.querySelector(".navigation-guard")).toBeNull();
    await click(buttonNamed(host, "Open live queue"));
    expect(onOpenBranch).toHaveBeenCalledWith({ restaurantId: "restaurant-a", branchId: "branch-a" });
    await click(buttonNamed(host, "Kitchen"));
    expect(onOpenBranch).toHaveBeenCalledWith({ restaurantId: "restaurant-a", branchId: "branch-a", tab: "kitchen" });
  });

  it("keeps save and cancel on their own confirmation path", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await renderDashboard();
    await openTables();
    await makeDirty("Edit floor plan", "Patio");

    await click(buttonNamed(host, "Cancel"));
    expect(confirm).toHaveBeenCalledWith("Discard unsaved floor plan changes?");
    expect(host.querySelector(".navigation-guard")).toBeNull();
    expect(host.querySelector(".seating-unsaved")).not.toBeNull();
    expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe("Patio");

    await click(buttonNamed(host, "Save changes"));
    await settle();
    expect(harness.saveFloorPlan).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        branchId: "branch-a",
        tables: [expect.objectContaining({ tableId: "table-8", area: "PATIO" })],
      }),
    );
    expect(host.querySelector(".navigation-guard")).toBeNull();
    expect(host.querySelector(".seating-edit-banner")).toBeNull();
    expect(host.textContent).toContain("Floor plan saved.");

    await makeDirty("Edit floor plan", "Patio");
    confirm.mockReturnValue(true);
    await click(buttonNamed(host, "Cancel"));
    expect(host.querySelector(".navigation-guard")).toBeNull();
    expect(host.querySelector(".seating-edit-banner")).toBeNull();
    expect(harness.saveFloorPlan).toHaveBeenCalledTimes(1);
  });

  it("invites and disables branch-scoped shift managers without offering worker logins or disabling the owner", async () => {
    harness.staff.push({
      uid: "manager-1",
      role: "SHIFT_MANAGER",
      displayName: "Nadav",
      email: "nadav@example.com",
      active: true,
      restaurantIds: [],
      restaurantId: "restaurant-a",
      branchId: "branch-a",
    });
    harness.staff.push({ ...harness.staff[0], role: "WAITER", uid: "worker-1", displayName: "Legacy worker" });
    await renderDashboard();
    await click(navButton("Team"));

    expect(host.textContent).not.toContain("Legacy worker");
    const cards = host.querySelectorAll(".resource-card");
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain("Restaurant owner");
    expect(cards[0].querySelector("button")).toBeNull();
    const card = cards[1];
    expect(card?.textContent).toContain("Nadav");
    expect(card?.textContent).toContain("Shift manager");
    expect(card?.textContent).toContain("Port");
    expect(card?.querySelector("select, input")).toBeNull();
    await click(buttonNamed(card ?? host, "Disable"));
    await settle();
    expect(harness.setStaffActive).toHaveBeenCalledWith({ restaurantId: "restaurant-a", uid: "manager-1", active: false });
    expect(harness.createStaffInvite).not.toHaveBeenCalled();

    await click(buttonNamed(host, "+ Invite user"));
    const dialog = host.querySelector(".modal");
    if (!dialog) throw new Error("user form missing");
    const role = dialog.querySelector("select[name='role']");
    if (!(role instanceof HTMLSelectElement)) throw new Error("role select missing");
    expect([...role.options].map((option) => option.value)).toEqual(["RESTAURANT_OWNER", "SHIFT_MANAGER"]);
    role.value = "SHIFT_MANAGER";
    role.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    expect(dialog.querySelector("select[name='branchId']")).not.toBeNull();
    expect(dialog.querySelector("input[name='password']")).toBeNull();

    const branch = dialog.querySelector("select[name='branchId']");
    if (!(branch instanceof HTMLSelectElement)) throw new Error("branch select missing");
    expect([...branch.options].map((option) => option.value)).toEqual(["branch-a", "branch-b"]);
    expect([...branch.options].map((option) => option.textContent)).toEqual(["Port", "Ridge"]);

    await fill(dialog, "displayName", "New Manager");
    await fill(dialog, "email", "manager-new@example.com");
    await click(buttonNamed(dialog, "Create"));
    await settle();
    expect(harness.createStaffInvite).toHaveBeenCalledWith({
      restaurantId: "restaurant-a",
      role: "SHIFT_MANAGER",
      displayName: "New Manager",
      email: "manager-new@example.com",
      branchId: "branch-a",
    });

    await chooseOption(restaurantSelect(), "restaurant-b");
    await click(buttonNamed(host, "+ Invite user"));
    const otherRole = host.querySelector(".modal select[name='role']");
    if (!(otherRole instanceof HTMLSelectElement)) throw new Error("other restaurant role select missing");
    otherRole.value = "SHIFT_MANAGER";
    otherRole.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    const other = host.querySelector(".modal select[name='branchId']");
    if (!(other instanceof HTMLSelectElement)) throw new Error("other restaurant branch select missing");
    expect([...other.options].map((option) => option.textContent)).toEqual(["Summit"]);
  });

  it("guards every queue tab and the back action", async () => {
    const onBack = vi.fn();
    await mount(
      <I18nProvider>
        <ThemeProvider>
          <NavigationGuardProvider>
            <ManagerQueue profile={harness.owner} restaurantId="restaurant-a" branchId="branch-a" onBack={onBack} />
          </NavigationGuardProvider>
        </ThemeProvider>
      </I18nProvider>,
    );
    await makeDirty("Edit floor plan", "Patio");
    await click(buttonNamed(host, "Tables"));
    expect(host.querySelector(".navigation-guard")).toBeNull();

    for (const label of ["Seating", "Conversations", "Approvals", "Menu", "Stations", "Report"]) {
      await click(buttonNamed(host, label));
      expect(host.querySelector(".navigation-guard")).not.toBeNull();
      await click(host.querySelector(".navigation-guard-stay"));
      expect(host.querySelector(".tabs .tab.is-active")?.textContent).toBe("Tables");
      expect(host.querySelector(".seating-unsaved")).not.toBeNull();
      expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe("Patio");
      expect(host.textContent).toContain("Floor panel");
      expect(host.textContent).not.toContain("Conversations panel");
      expect(host.textContent).not.toContain("Branch status");
    }

    await click(buttonNamed(host, "Stations"));
    await click(host.querySelector(".navigation-guard-discard"));
    expect(host.querySelector(".navigation-guard")).toBeNull();
    expect(host.querySelector(".tabs .tab.is-active")?.textContent).toBe("Stations");
    expect(host.querySelector(".seating-board")).toBeNull();

    await click(buttonNamed(host, "Tables"));
    await settle();
    await makeDirty("Edit floor plan", "Patio");
    await click([...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Back to control")));
    await click(host.querySelector(".navigation-guard-stay"));
    expect(onBack).not.toHaveBeenCalled();
    expect(host.querySelector(".seating-edit-banner")).not.toBeNull();
    expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe("Patio");

    await click([...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Back to control")));
    await click(host.querySelector(".navigation-guard-discard"));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".seating-edit-banner")).toBeNull();
    expect(host.querySelector(".seating-unsaved")).toBeNull();
    expect(host.querySelector(".navigation-guard")).toBeNull();
  });

  it("uses Hebrew and Arabic stay copy and RTL on the dialog", async () => {
    localStorage.setItem(STORAGE_KEY, "he");
    await renderDashboard();
    await openTables("שולחנות");
    await makeDirty("עריכת מפת ההושבה", "מרפסת");
    await click(navButton("משתמשים"));
    const hebrew = host.querySelector(".navigation-guard [role='dialog']");
    expect(hebrew?.getAttribute("dir")).toBe("rtl");
    expect(hebrew?.textContent).toContain("להישאר ולהמשיך לערוך");
    expect(hebrew?.textContent).toContain("לבטל ולהמשיך");
    expect(host.querySelector(".seating-board")?.getAttribute("dir")).toBe("rtl");
    await click(host.querySelector(".navigation-guard-stay"));
    expect(host.querySelector(".seating-unsaved")?.textContent).toBe("שינויים שלא נשמרו");

    act(() => root.unmount());
    host.remove();
    localStorage.setItem(STORAGE_KEY, "ar");
    await renderDashboard();
    await openTables("الطاولات");
    await makeDirty("تعديل مخطط الصالة", "التراس");
    await click(navButton("الفريق"));
    const arabic = host.querySelector(".navigation-guard [role='dialog']");
    expect(arabic?.getAttribute("dir")).toBe("rtl");
    expect(arabic?.textContent).toContain("البقاء ومتابعة التعديل");
    expect(arabic?.textContent).toContain("تجاهل التغييرات والمتابعة");
    expect(host.querySelector(".seating-board")?.getAttribute("dir")).toBe("rtl");
    await click(host.querySelector(".navigation-guard-stay"));
    expect(host.querySelector(".seating-unsaved")?.textContent).toBe("تغييرات غير محفوظة");
    expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe("التراس");
  });

  it("guards sign-out and leaves language switching alone", async () => {
    await mount(
      <I18nProvider>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </I18nProvider>,
    );
    await waitFor(() => Boolean(buttonNamed(host, "Sign out")), "manager console did not sign in");
    await openTables();
    await makeDirty("Edit floor plan", "Patio");

    await click(buttonNamed(host, "العربية"));
    expect(host.querySelector(".navigation-guard")).toBeNull();
    expect(host.querySelector(".seating-board")?.getAttribute("dir")).toBe("rtl");
    expect(host.querySelector(".seating-unsaved")?.textContent).toBe("تغييرات غير محفوظة");
    expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe("التراس");

    await click(host.querySelector(".signout"));
    expect(host.querySelector(".navigation-guard [role='dialog']")?.getAttribute("dir")).toBe("rtl");
    expect(harness.signOut).not.toHaveBeenCalled();
    await click(host.querySelector(".navigation-guard-stay"));
    expect(harness.signOut).not.toHaveBeenCalled();
    expect(host.querySelector(".seating-edit-banner")).not.toBeNull();
    expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe("التراس");

    await click(host.querySelector(".signout"));
    await click(host.querySelector(".navigation-guard-discard"));
    expect(harness.signOut).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".navigation-guard")).toBeNull();
    expect(host.querySelector(".seating-edit-banner")).toBeNull();
  });
});
