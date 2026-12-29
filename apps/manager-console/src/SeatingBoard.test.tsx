import type { TableArea, SeatingBoardSnapshot, TableProfile, UserProfile } from "@voice-iot-waiter/firebase-data";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { platformLabels } from "./platformLabels";
import { SeatingBoard, type SeatingServices } from "./SeatingBoard";
import { areaUsesFloorMap, seatingLabels } from "./seatingLabels";

const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789ABCD";

function profile(role: UserProfile["role"]): UserProfile {
  return {
    uid: role === "HOSTESS" ? "" : "staff-1",
    role,
    displayName: "Staff",
    email: "staff@example.com",
    active: true,
    restaurantIds: role === "RESTAURANT_OWNER" ? ["restaurant-a"] : [],
    restaurantId: role === "RESTAURANT_OWNER" ? null : "restaurant-a",
    branchId: role === "RESTAURANT_OWNER" ? null : "branch-a",
  };
}

function board(overrides: Partial<SeatingBoardSnapshot> = {}): SeatingBoardSnapshot {
  return {
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    canManageWaitlist: false,
    tables: [{
      id: "table-4",
      label: "4",
      active: true,
      area: null,
      posX: null,
      posY: null,
      seatingStatus: "FREE",
      clearingOutstandingMinor: 0,
      publicToken: TOKEN,
      publicTokenState: "ACTIVE",
      session: null,
    }],
    waitlist: [],
    ...overrides,
  };
}

function tokenTable(): TableProfile {
  return {
    id: "table-4",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    label: "4",
    active: true,
    area: null,
    posX: null,
    posY: null,
    publicToken: TOKEN,
    publicTokenState: "ACTIVE",
  };
}

describe("SeatingBoard", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
  });

  async function render(
    actor: UserProfile,
    snapshot: SeatingBoardSnapshot,
    services: Partial<SeatingServices> = {},
    locale: "en" | "he" | "ar" = "en",
    tableActions: Pick<React.ComponentProps<typeof SeatingBoard>, "onSaveTable" | "onDeleteTable" | "onOpenBill" | "tableAlerts" | "alertLabel"> = {},
  ) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(
        <SeatingBoard
          restaurantId="restaurant-a"
          branchId="branch-a"
          profile={actor}
          locale={locale}
          dir={locale === "en" ? "ltr" : "rtl"}
          labels={platformLabels(locale === "ar" ? "ar" : locale)}
          tokenTables={[tokenTable()]}
          services={{ load: async () => snapshot, confirm: () => true, ...services }}
          {...tableActions}
        />,
      );
    });
  }

  it("IMP-67 shows each alert on the map and previews the selected guests and their dishes", async () => {
    const snapshot = board();
    Object.assign(snapshot.tables[0], { posX: 30, posY: 40, seatingStatus: "SEATED", session: {
      sessionId: "visit", guestLimit: 2, seatedGuestCount: 2, participantCount: 2, participants: [],
      openedAt: null, currency: "ILS", grossTotalMinor: 4000, paidMinor: 0, outstandingMinor: 4000,
      openOrderCount: 1, activeTaskCount: 2,
    } });
    const onOpenBill = vi.fn();
    const loadPreview = vi.fn(async () => ({
      participants: [{ participantId: "a", displayName: "Dana" }, { participantId: "b", displayName: "Ben" }],
      orders: [{ orderId: "order", guestId: "a", status: "SUBMITTED",
        lines: [{ lineId: "s", name: "Soup", quantity: 1 }, { lineId: "t", name: "Tea", quantity: 1 }] }],
      tasks: [{ taskId: "first", orderId: "order", orderComponentId: "s", name: "Soup", quantity: 1, stationName: "Kitchen", status: "READY" },
        { taskId: "second", orderId: "order", orderComponentId: "t", name: "Tea", quantity: 1, stationName: "Bar", status: "IN_PROGRESS" }],
    }));
    await render(profile("SHIFT_MANAGER"), snapshot, { loadPreview }, "en", {
      onOpenBill, tableAlerts: { "table-4": ["Allergy", "Kitchen late"] },
    });
    const tile = host.querySelector<HTMLButtonElement>(".seating-table")!;
    expect(tile.textContent).toContain("Allergy");
    expect(tile.textContent).toContain("Kitchen late");
    expect(loadPreview).not.toHaveBeenCalled();
    await act(async () => tile.click());
    expect(loadPreview).toHaveBeenCalledWith("visit");
    const details = host.querySelector(".seating-dishes")?.textContent;
    for (const value of ["Dana", "Ben", "Soup · Ready", "Tea · Preparing"]) expect(details).toContain(value);
    await act(async () => buttonWithin(host, "Bill and orders")!.click());
    expect(onOpenBill).toHaveBeenCalledWith("visit");
  });

  it("uses a grid when floor coordinates are missing and a map when every table has them", () => {
    expect(areaUsesFloorMap([{ posX: null, posY: null }])).toBe(false);
    expect(areaUsesFloorMap([{ posX: 10, posY: 20 }])).toBe(true);
    expect(seatingLabels("he").status.NEEDS_CLEARING).toBe("ממתין לפינוי");
    expect(seatingLabels("ar").open).toBe("فتح الطاولة للضيوف");
    expect(document.documentElement.dir).not.toBe("rtl");
  });

  it("keeps QR actions owner-only and shows the waitlist only for a hostess", async () => {
    await render(profile("SHIFT_MANAGER"), board());
    expect(host.querySelector(".seating-board")?.getAttribute("dir")).toBe("ltr");
    expect(host.querySelector(".seating-grid")).not.toBeNull();
    expect(host.textContent).toContain("These tables have no saved floor position");
    expect(host.textContent).toContain("Only the hostess changes the waitlist.");
    await act(async () => {
      host.querySelector(".seating-table")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(host.textContent).not.toContain("Print QR");
    expect(host.textContent).not.toContain("Copy link");
    expect(host.textContent).not.toContain("Replace guest link");
    expect(host.textContent).not.toContain("Moving a table is not available yet");
    expect(buttonWithin(host, "Move table")).toBeUndefined();

    await render(profile("RESTAURANT_OWNER"), board());
    await act(async () => { host.querySelector<HTMLButtonElement>(".seating-table")?.click(); });
    expect(host.textContent).toContain("Print QR");
    expect(host.textContent).toContain("Copy link");
    expect(host.textContent).toContain("Replace guest link");

    await render(profile("HOSTESS"), board({
      canManageWaitlist: true,
      waitlist: [{ entryId: "wait-1", guestName: "Noa Levi", partySize: 3, phone: null, notes: "patio", status: "WAITING", createdAt: new Date().toISOString() }],
    }));
    expect(host.textContent).toContain("Noa Levi");
    expect(host.textContent).toContain("Add to waitlist");
    expect(host.textContent).not.toContain("Print QR");

    await render(profile("HOSTESS"), board({ canManageWaitlist: true }), {}, "ar");
    expect(host.querySelector(".seating-board")?.getAttribute("dir")).toBe("rtl");
    expect(host.textContent).toContain("الجلوس");
    expect(host.textContent).toContain("قائمة الانتظار");
  });

  it("shows physical settings and lets only an owner save or delete a free table", async () => {
    const snapshot = board();
    snapshot.tables[0] = { ...snapshot.tables[0], seats: 6, tableShape: "RECTANGLE", tableSize: "LARGE" };
    const onSaveTable = vi.fn(async () => {});
    const onDeleteTable = vi.fn(async () => {});
    const actions = { onSaveTable, onDeleteTable };
    await render(profile("RESTAURANT_OWNER"), snapshot, {}, "en", actions);
    expect(host.querySelector(".seating-table.shape-rectangle.size-large")?.textContent).toContain("Seats: 6");
    await act(async () => { host.querySelector<HTMLButtonElement>(".seating-table")?.click(); });
    const form = host.querySelector<HTMLFormElement>(".seating-table-settings form");
    expect(form).not.toBeNull();
    expect(form?.querySelector<HTMLInputElement>("[name=seats]")?.value).toBe("6");
    expect(form?.querySelector<HTMLSelectElement>("[name=tableShape]")?.value).toBe("RECTANGLE");
    await act(async () => { form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(onSaveTable).toHaveBeenCalledWith("table-4", { label: "4", seats: 6, tableShape: "RECTANGLE", tableSize: "LARGE" });
    await act(async () => { buttonWithin(host, "Delete table")?.click(); });
    expect(onDeleteTable).toHaveBeenCalledWith("table-4");

    await render(profile("SHIFT_MANAGER"), snapshot, {}, "en", actions);
    await act(async () => { host.querySelector<HTMLButtonElement>(".seating-table")?.click(); });
    expect(host.querySelector(".seating-table-settings")).toBeNull();
  });

  it("opens a free table with the seated guest count", async () => {
    const openTable = vi.fn(async () => ({ sessionId: "session-1", sessionCreated: true }));
    await render(profile("HOSTESS"), board(), { openTable });
    await act(async () => {
      host.querySelector(".seating-table")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const input = host.querySelector(".seating-detail input") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "2");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const open = [...host.querySelectorAll("button")].find((node) => node.textContent === "Open table for guests");
    await act(async () => { open?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(openTable).toHaveBeenCalledWith({ tableId: "table-4", guestLimit: 2 });
  });

  it("keeps a waitlist entry when seating fails", async () => {
    const seatWaitlist = vi.fn(async () => {
      const error = new Error("That table is not accepting guests.") as Error & { code: string };
      error.code = "functions/failed-precondition";
      throw error;
    });
    await render(profile("HOSTESS"), board({
      canManageWaitlist: true,
      waitlist: [{ entryId: "wait-1", guestName: "Noa Levi", partySize: 2, phone: null, notes: null, status: "WAITING", createdAt: new Date().toISOString() }],
    }), { seatWaitlist });
    const seat = [...host.querySelectorAll("button")].find((node) => node.textContent === "Seat");
    await act(async () => { seat?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => {
      host.querySelector(".seating-table")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(seatWaitlist).toHaveBeenCalledWith({ entryId: "wait-1", tableId: "table-4" });
    expect(host.textContent).toContain("Noa Levi");
    expect(host.textContent).toContain("The table was not opened, so the waitlist entry is still here.");
  });

  it("says a reused open is already open and shows the server guest limit", async () => {
    const openTable = vi.fn(async () => ({ sessionId: "session-1", sessionCreated: false, guestLimit: 4 }));
    await render(profile("SHIFT_MANAGER"), board(), { openTable });
    await act(async () => {
      host.querySelector(".seating-table")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const input = host.querySelector(".seating-detail input") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "2");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const open = [...host.querySelectorAll("button")].find((node) => node.textContent === "Open table for guests");
    await act(async () => { open?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(host.textContent).toContain("This table is already open.");
    expect(host.textContent).toContain("The guest limit on this visit is 4.");
    expect(host.textContent).not.toContain("The table is open for guests.");
  });

  it("submits the previous clearing and current visit together only for the shift manager", async () => {
    const snapshot = board();
    Object.assign(snapshot.tables[0], { seatingStatus: "SEATED",
      previousClearing: { eventId: "previous-clear", sessionId: "old", at: null },
      session: { sessionId: "active", guestLimit: 2, seatedGuestCount: 2, participantCount: 0, participants: [],
        openedAt: null, currency: "ILS", grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0,
        openOrderCount: 0, activeTaskCount: 0 } });
    const clearTable = vi.fn(async () => ({}));
    await render(profile("SHIFT_MANAGER"), snapshot, { clearTable });
    await act(async () => { host.querySelector<HTMLButtonElement>(".seating-table")?.click(); });
    const reason = host.querySelector<HTMLInputElement>('input[name="reason"]')!;
    reason.value = "Wrong table";
    await act(async () => { reason.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(clearTable).toHaveBeenCalledWith({ tableId: "table-4", clearingSessionId: "old",
      correction: { eventId: "previous-clear", currentSessionId: "active", reason: "Wrong table" } });
  });

  it("discards a late refresh after disconnect and waits for a fresh board", async () => {
    let resolve!: (value: SeatingBoardSnapshot) => void;
    const pending = new Promise<SeatingBoardSnapshot>(done => { resolve = done; });
    const load = vi.fn().mockResolvedValueOnce(board()).mockReturnValueOnce(pending).mockResolvedValue(board());
    await render(profile("SHIFT_MANAGER"), board(), { load });
    await act(async () => { [...host.querySelectorAll("button")].find(node => node.textContent === "Refresh")?.click(); });
    await act(async () => { window.dispatchEvent(new Event("offline")); });
    await act(async () => { resolve(board({ tables: [] })); });
    expect(host.textContent).toContain("out of date");
    expect(host.querySelector(".seating-table")).not.toBeNull();
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host.textContent).not.toContain("out of date");
  });

  it("offers only eligible destinations and confirms the exact active visit", async () => {
    const snapshot = board();
    const free = snapshot.tables[0];
    snapshot.tables = [
      { ...free, seatingStatus: "PAYING", session: {
        sessionId: "visit", guestLimit: 3, seatedGuestCount: 3, participantCount: 1, participants: [],
        openedAt: null, currency: "ILS", grossTotalMinor: 900, paidMinor: 100, outstandingMinor: 800,
        openOrderCount: 1, activeTaskCount: 1,
      } },
      { ...free, id: "small", label: "5", seats: 2 },
      { ...free, id: "dirty", label: "6", seatingStatus: "NEEDS_CLEARING" },
      { ...free, id: "disabled", label: "7", active: false },
      { ...free, id: "table-8", label: "8", seats: 3 },
    ];
    const moveTable = vi.fn();
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    await render(profile("HOSTESS"), snapshot, { moveTable, confirm });
    await act(async () => tableButton(host, "4")!.click());
    const select = host.querySelector<HTMLSelectElement>('[role="dialog"] select')!;
    expect([...select.options].map((option) => option.value)).toEqual(["", "table-8"]);
    expect(buttonWithin(host, "Move table")?.disabled).toBe(true);
    await act(async () => {
      select.value = "table-8";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => buttonWithin(host, "Move table")!.click());
    expect(moveTable).not.toHaveBeenCalled();
    await act(async () => buttonWithin(host, "Move table")!.click());
    expect(moveTable).toHaveBeenCalledWith({ fromTableId: "table-4", toTableId: "table-8", sessionId: "visit" });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it.each([null, "closed-visit"])("requires the displayed clearing visit (%s)", async (clearingSessionId) => {
    const snapshot = board();
    Object.assign(snapshot.tables[0], { seatingStatus: "NEEDS_CLEARING", clearingSessionId });
    const clearTable = vi.fn();
    await render(profile("HOSTESS"), snapshot, { clearTable });
    await act(async () => tableButton(host, "4")!.click());
    const clear = buttonWithin(host, "Clear table")!;
    expect(clear.disabled).toBe(!clearingSessionId);
    await act(async () => clear.click());
    if (clearingSessionId) expect(clearTable).toHaveBeenCalledWith({ tableId: "table-4", clearingSessionId });
    else expect(clearTable).not.toHaveBeenCalled();
  });

  it("keeps map edge positions inside the bounds, blocks unpaid clearing and restores dialog focus", async () => {
    const snapshot = board();
    Object.assign(snapshot.tables[0], { posX: 0, posY: 0, area: "INSIDE", seatingStatus: "NEEDS_CLEARING", clearingSessionId: "unpaid", clearingOutstandingMinor: 500 });
    const clearTable = vi.fn();
    await render(profile("HOSTESS"), snapshot, { clearTable });
    const table = host.querySelector<HTMLButtonElement>(".seating-map-bounds .seating-table")!;
    table.focus();
    await act(async () => table.click());
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(document.activeElement).toBe(dialog);
    expect(dialog.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    await act(async () => { dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(document.activeElement).toBe(table);
    expect(clearTable).not.toHaveBeenCalled();
  });

  it("shows a loading state and keeps the last floor when refresh fails", async () => {
    let resolveLoad: (value: SeatingBoardSnapshot) => void = () => undefined;
    const pending = new Promise<SeatingBoardSnapshot>((resolve) => { resolveLoad = resolve; });
    let calls = 0;
    const load = vi.fn(() => {
      calls += 1;
      if (calls === 1) return pending;
      return Promise.reject(new Error("offline"));
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(
        <SeatingBoard
          restaurantId="restaurant-a"
          branchId="branch-a"
          profile={profile("HOSTESS")}
          locale="en"
          dir="ltr"
          labels={platformLabels("en")}
          tokenTables={[tokenTable()]}
          services={{ load, confirm: () => true }}
        />,
      );
    });
    expect(host.textContent).toContain("Loading the floor…");
    expect(host.querySelector(".seating-grid")).toBeNull();
    await act(async () => { resolveLoad(board()); });
    expect(host.querySelector(".seating-grid")).not.toBeNull();
    const refresh = [...host.querySelectorAll("button")].find((node) => node.textContent === "Refresh");
    await act(async () => { refresh?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(host.textContent).toContain("The floor could not be refreshed. What you see may be out of date.");
    expect(host.querySelector(".seating-grid")).not.toBeNull();
  });

  it("tells a hostess that a manager must close a visit with a balance", async () => {
    const closeSession = vi.fn(async () => {
      const error = new Error("An outstanding balance prevents closing this table session.") as Error & { code: string };
      error.code = "functions/failed-precondition";
      throw error;
    });
    const snapshot = board();
    snapshot.tables[0] = {
      ...snapshot.tables[0],
      seatingStatus: "SEATED",
      session: {
        sessionId: "session-1",
        openedAt: new Date().toISOString(),
        guestLimit: 2,
        seatedGuestCount: 2,
        participantCount: 1,
        participants: [{ authUid: "guest-1", displayName: "Noa Levi" }],
        currency: "ILS",
        grossTotalMinor: 500,
        paidMinor: 0,
        outstandingMinor: 500,
        openOrderCount: 1,
        activeTaskCount: 0,
      },
    };
    await render(profile("HOSTESS"), snapshot, { closeSession, confirm: () => true });
    await act(async () => {
      host.querySelector(".seating-table")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const close = [...host.querySelectorAll("button")].find((node) => node.textContent === "Close table session");
    await act(async () => { close?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(host.textContent).toContain("A shift manager or platform admin has to close it with a reason.");
  });

  function buttonWithin(root: ParentNode, text: string): HTMLButtonElement | undefined {
    return [...root.querySelectorAll("button")].find((node) => node.textContent === text);
  }

  function tableButton(root: ParentNode, label: string): HTMLButtonElement | undefined {
    return [...root.querySelectorAll(".seating-table")].find((node) => node.querySelector("strong")?.textContent === label) as HTMLButtonElement | undefined;
  }

  it("shows floor-plan editing only to a platform admin or restaurant owner", async () => {
    await render(profile("HOSTESS"), board());
    expect(host.querySelector(".seating-edit-floor")).toBeNull();
    await render(profile("WAITER"), board());
    expect(host.querySelector(".seating-edit-floor")).toBeNull();
    await render(profile("SHIFT_MANAGER"), board());
    expect(host.querySelector(".seating-edit-floor")).toBeNull();
    expect(host.textContent).not.toContain("Edit floor plan");
    await render(profile("PLATFORM_ADMIN"), board());
    expect(buttonWithin(host, "Edit floor plan")).toBeTruthy();
    await render(profile("RESTAURANT_OWNER"), board(), {}, "he");
    expect(host.querySelector(".seating-board")?.getAttribute("dir")).toBe("rtl");
    expect(buttonWithin(host, "עריכת מפת ההושבה")).toBeTruthy();
    await render(profile("RESTAURANT_OWNER"), board(), {}, "ar");
    expect(host.querySelector(".seating-board")?.getAttribute("dir")).toBe("rtl");
    expect(buttonWithin(host, "تعديل مخطط الصالة")).toBeTruthy();
  });

  it("keeps view mode from moving tables", async () => {
    const saveLayout = vi.fn(async () => ({ updated: 1 }));
    await render(profile("RESTAURANT_OWNER"), board({
      tables: [{ ...board().tables[0], area: "INSIDE", posX: 10, posY: 20 }],
    }), { saveLayout });
    const table = host.querySelector(".seating-table") as HTMLElement;
    expect(table.style.left).toBe("10%");
    expect(host.querySelector(".seating-map.is-editing")).toBeNull();
    await act(async () => {
      table.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10, button: 0 }));
      window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 120, clientY: 60, button: 0 }));
      window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 120, clientY: 60, button: 0 }));
    });
    expect((host.querySelector(".seating-table") as HTMLElement).style.left).toBe("10%");
    expect(saveLayout).not.toHaveBeenCalled();
  });

  it("assigns, moves, and saves a floor plan only when asked, and cancel restores it", async () => {
    const rect = { x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100, toJSON() { return {}; } } as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
    const confirm = vi.fn(() => false);
    let snapshot = board({
      tables: [
        { ...board().tables[0], id: "table-4", label: "4", area: null, posX: null, posY: null },
        { ...board().tables[0], id: "table-8", label: "8", area: "INSIDE", posX: 10, posY: 20 },
      ],
    });
    const load = vi.fn(async () => snapshot);
    const saveLayout = vi.fn(async (input: { branchId: string; tables: Array<{ tableId: string; area: TableArea | null; posX: number | null; posY: number | null }> }) => {
      snapshot = {
        ...snapshot,
        tables: snapshot.tables.map((table) => {
          const change = input.tables.find((row) => row.tableId === table.id);
          return change ? { ...table, area: change.area, posX: change.posX, posY: change.posY } : table;
        }),
      };
      return { updated: input.tables.length };
    });
    try {
      await render(profile("RESTAURANT_OWNER"), snapshot, { load, saveLayout, confirm });
      expect(host.textContent).toContain("No area yet");
      expect(host.textContent).not.toContain("Edit floor plan changes");
      await act(async () => { buttonWithin(host, "Edit floor plan")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(host.querySelector(".seating-board")?.classList.contains("is-editing")).toBe(true);
      expect(host.textContent).toContain("Nothing is saved until you choose Save changes.");
      expect(tableButton(host, "8")).toBeTruthy();
      expect((buttonWithin(host, "Save changes") as HTMLButtonElement).disabled).toBe(true);
      await act(async () => { buttonWithin(host.querySelector(".seating-areas") as HTMLElement, "No area yet")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(tableButton(host, "4")).toBeTruthy();
      expect(tableButton(host, "8")).toBeUndefined();

      await act(async () => { tableButton(host, "4")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      const assign = host.querySelector(".seating-assign") as HTMLElement;
      await act(async () => { buttonWithin(assign, "Inside")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(host.textContent).toContain("Unsaved changes");
      expect(host.textContent).toContain("Not on the map yet");
      expect(saveLayout).not.toHaveBeenCalled();
      await act(async () => { buttonWithin(host, "Save changes")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(saveLayout).toHaveBeenCalledWith({
        branchId: "branch-a",
        tables: [{ tableId: "table-4", area: "INSIDE", posX: null, posY: null }],
      });
      expect(Object.keys(saveLayout.mock.calls[0][0].tables[0]).sort()).toEqual(["area", "posX", "posY", "tableId"]);
      expect(host.textContent).toContain("Floor plan saved.");
      expect(host.querySelector(".seating-edit-banner")).toBeNull();

      await act(async () => { buttonWithin(host, "Edit floor plan")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      await act(async () => { tableButton(host, "4")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      await act(async () => { buttonWithin(host.querySelector(".seating-assign") as HTMLElement, "Patio")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(host.querySelector(".seating-areas [aria-selected='true']")?.textContent).toBe("Patio");
      expect(saveLayout).toHaveBeenCalledTimes(1);
      const leave = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(leave);
      expect(leave.defaultPrevented).toBe(true);
      await act(async () => { buttonWithin(host, "Cancel")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(confirm).toHaveBeenCalledWith("Discard unsaved floor plan changes?");
      expect(host.querySelector(".seating-edit-banner")).not.toBeNull();
      expect(host.textContent).toContain("Unsaved changes");
      confirm.mockReturnValue(true);
      await act(async () => { buttonWithin(host, "Cancel")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(host.querySelector(".seating-edit-banner")).toBeNull();
      expect(saveLayout).toHaveBeenCalledTimes(1);
      await act(async () => { buttonWithin(host.querySelector(".seating-areas") as HTMLElement, "Inside")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(tableButton(host, "4")?.style.left).toBe("");

      await act(async () => { buttonWithin(host, "Edit floor plan")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      await act(async () => { buttonWithin(host.querySelector(".seating-areas") as HTMLElement, "Inside")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      const moving = tableButton(host, "8") as HTMLElement;
      expect(moving.style.left).toBe("10%");
      await act(async () => {
        moving.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 0, clientY: 0, button: 0 }));
        window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 100, clientY: 50, button: 0 }));
        window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 100, clientY: 50, button: 0 }));
      });
      expect(saveLayout).toHaveBeenCalledTimes(1);
      const dragged = tableButton(host, "8") as HTMLElement;
      expect(dragged.style.left).toBe("50%");
      expect(dragged.style.top).toBe("50%");
      await act(async () => { buttonWithin(host.querySelector(".seating-assign") as HTMLElement, "Patio")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      await act(async () => { buttonWithin(host, "Save changes")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(saveLayout).toHaveBeenLastCalledWith({
        branchId: "branch-a",
        tables: [{ tableId: "table-8", area: "PATIO", posX: 50, posY: 50 }],
      });

      saveLayout.mockRejectedValueOnce(Object.assign(new Error("bad position"), { code: "functions/invalid-argument" }));
      await act(async () => { buttonWithin(host, "Edit floor plan")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      await act(async () => { buttonWithin(host.querySelector(".seating-areas") as HTMLElement, "Patio")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      await act(async () => { tableButton(host, "8")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      await act(async () => { buttonWithin(host.querySelector(".seating-assign") as HTMLElement, "Inside")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      await act(async () => { buttonWithin(host, "Save changes")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(host.textContent).toContain("Those positions are not on the floor plan. Nothing was saved.");
      expect(host.querySelector(".seating-edit-banner")).not.toBeNull();
      expect(host.textContent).toContain("Unsaved changes");
    } finally {
      spy.mockRestore();
    }
  });

  it("labels every floor state and shows guest names, duration and unpaid status on tap", async () => {
    const snapshot = board();
    const free = { ...snapshot.tables[0], area: "INSIDE" as const, posX: 10, posY: 20, seats: 4 };
    snapshot.tables = [
      { ...free, id: "free", label: "1", seatingStatus: "FREE", session: null },
      { ...free, id: "seated", label: "2", seatingStatus: "SEATED", session: {
        sessionId: "visit-2", openedAt: new Date(Date.now() - 120_000).toISOString(), guestLimit: 4,
        seatedGuestCount: 3, participantCount: 3, participants: [
          { authUid: "a", displayName: "Dana" }, { authUid: "b", displayName: "Yossi" }, { authUid: "c", displayName: "Mia" },
        ], currency: "ILS", grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, openOrderCount: 0, activeTaskCount: 0,
      } },
      { ...free, id: "paying", label: "3", seatingStatus: "PAYING", session: {
        sessionId: "visit-3", openedAt: new Date().toISOString(), guestLimit: 2, seatedGuestCount: 2, participantCount: 1,
        participants: [{ authUid: "d", displayName: "Noa Levi" }], currency: "ILS",
        grossTotalMinor: 900, paidMinor: 100, outstandingMinor: 800, openOrderCount: 0, activeTaskCount: 0,
      } },
      { ...free, id: "clearing", label: "4", seatingStatus: "NEEDS_CLEARING", clearingSessionId: "closed", session: null },
      { ...free, id: "attention", label: "5", seatingStatus: "NEEDS_ATTENTION", session: {
        sessionId: "visit-5", openedAt: new Date().toISOString(), guestLimit: 2, seatedGuestCount: 2, participantCount: 1,
        participants: [{ authUid: "e", displayName: "Adam" }], currency: "ILS",
        grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, openOrderCount: 1, activeTaskCount: 1,
      } },
    ];
    await render(profile("HOSTESS"), snapshot);
    expect(host.textContent).toContain("Free");
    expect(host.textContent).toContain("Seated");
    expect(host.textContent).toContain("Paying");
    expect(host.textContent).toContain("Needs clearing");
    expect(host.textContent).toContain("Needs attention");
    expect(tableButton(host, "2")?.textContent).toContain("3/4");
    expect(tableButton(host, "3")?.className).toContain("is-paying");
    expect(tableButton(host, "4")?.className).toContain("is-needs_clearing");
    expect(tableButton(host, "5")?.className).toContain("is-needs_attention");
    await act(async () => tableButton(host, "2")!.click());
    expect(host.textContent).toContain("Dana");
    expect(host.textContent).toContain("Yossi");
    expect(host.textContent).toContain("Mia");
    expect(host.textContent).toMatch(/2 min/);
    await act(async () => { host.querySelector<HTMLElement>('[role="dialog"]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await act(async () => tableButton(host, "3")!.click());
    expect(host.textContent).toContain("Noa Levi");
    expect(host.textContent).toContain("Unpaid bill");
    expect(host.textContent).toContain("Paying");
  });

  it("switches the operational floor to a touch-friendly grid on narrow screens", async () => {
    const initialWidth = window.innerWidth;
    const snapshot = board();
    snapshot.tables = [
      { ...snapshot.tables[0], id: "placed", label: "8", area: "INSIDE", posX: 10, posY: 20 },
      { ...snapshot.tables[0], id: "missing", label: "9", area: "INSIDE", posX: null, posY: null },
    ];
    try {
      window.innerWidth = 375;
      await render(profile("SHIFT_MANAGER"), snapshot);
      expect(host.querySelector(".seating-map")).toBeNull();
      expect(host.querySelectorAll(".seating-grid .seating-table")).toHaveLength(2);
      await act(async () => {
        window.innerWidth = 1024;
        window.dispatchEvent(new Event("resize"));
      });
      expect(host.querySelector(".seating-map-bounds")).not.toBeNull();
      expect(tableButton(host, "8")?.style.left).toBe("10%");
      expect(tableButton(host, "9")).toBeTruthy();
    } finally {
      window.innerWidth = initialWidth;
    }
  });

  it("keeps placed tables on the map and lists tables that have no saved position", async () => {
    const snapshot = board();
    snapshot.tables = [
      { ...snapshot.tables[0], id: "placed", label: "8", area: "INSIDE", posX: 10, posY: 20 },
      { ...snapshot.tables[0], id: "missing", label: "9", area: "INSIDE", posX: null, posY: null },
    ];
    await render(profile("HOSTESS"), snapshot);
    expect(host.querySelector(".seating-map-bounds")).not.toBeNull();
    expect(host.querySelector(".seating-unplaced")).not.toBeNull();
    expect(tableButton(host, "8")?.style.left).toBe("10%");
    expect(tableButton(host, "9")).toBeTruthy();
    expect(host.textContent).toContain("listed below the map");
  });

  it("shows a readable seated duration in the active locale", async () => {
    const snapshot = board();
    snapshot.tables[0] = {
      ...snapshot.tables[0],
      seatingStatus: "SEATED",
      session: {
        sessionId: "visit", openedAt: new Date(Date.now() - 75_000).toISOString(), guestLimit: 2,
        seatedGuestCount: 2, participantCount: 1, participants: [], currency: "ILS",
        grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, openOrderCount: 0, activeTaskCount: 0,
      },
    };
    await render(profile("HOSTESS"), snapshot, {}, "he");
    await act(async () => { host.querySelector<HTMLButtonElement>(".seating-table")?.click(); });
    expect(host.textContent).toMatch(/1 דק/);
    expect(host.textContent).toMatch(/שנ/);
  });
});
