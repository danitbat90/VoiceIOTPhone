import type { SeatingBoardSnapshot, TableProfile, UserProfile } from "@voice-iot-waiter/firebase-data";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { platformLabels } from "./platformLabels";
import { SeatingBoard, type SeatingServices } from "./SeatingBoard";
import { areaUsesFloorMap, seatingLabels } from "./seatingLabels";

const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789ABCD";

function profile(role: UserProfile["role"]): UserProfile {
  return {
    uid: "staff-1",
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
        />,
      );
    });
  }

  it("uses a grid when floor coordinates are missing and a map when every table has them", () => {
    expect(areaUsesFloorMap([{ posX: null, posY: null }])).toBe(false);
    expect(areaUsesFloorMap([{ posX: 10, posY: 20 }])).toBe(true);
    expect(seatingLabels("he").status.NEEDS_CLEARING).toBe("ממתין לפינוי");
    expect(seatingLabels("ar").open).toBe("فتح الطاولة للضيوف");
    expect(document.documentElement.dir).not.toBe("rtl");
  });

  it("keeps QR actions for a manager and shows the waitlist only for a hostess", async () => {
    await render(profile("SHIFT_MANAGER"), board());
    expect(host.querySelector(".seating-board")?.getAttribute("dir")).toBe("ltr");
    expect(host.querySelector(".seating-grid")).not.toBeNull();
    expect(host.textContent).toContain("These tables have no saved floor position");
    expect(host.textContent).toContain("Only the hostess changes the waitlist.");
    await act(async () => {
      host.querySelector(".seating-table")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(host.textContent).toContain("Print QR");
    expect(host.textContent).toContain("Copy link");
    expect(host.textContent).toContain("Replace guest link");
    expect(host.textContent).toContain("Moving a table is not available yet");
    const move = [...host.querySelectorAll("button")].find((node) => node.textContent === "Move table");
    expect(move?.hasAttribute("disabled")).toBe(true);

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

  it("opens a free table with the seated guest count", async () => {
    const openTable = vi.fn(async () => ({ sessionId: "session-1", sessionCreated: true }));
    await render(profile("WAITER"), board(), { openTable });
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
    await render(profile("WAITER"), board(), { openTable });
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
});
