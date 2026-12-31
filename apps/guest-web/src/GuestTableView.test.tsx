import { I18nProvider, ThemeProvider, paletteTokens, writeStoredPalette, type PaletteId } from "@voice-iot-waiter/i18n";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GuestJoinResult, GuestMenuResult, GuestServices, GuestTableView } from "./entryFlow";
import { GuestExperience } from "./GuestExperience";
import { GuestTableView as TableView } from "./GuestTableView";
import { useGuestTableView } from "./useGuestTableView";

const view: GuestTableView = {
  sessionId: "session-1",
  tableLabel: "12",
  currency: "ILS",
  course: {
    course: "starter",
    phase: "waiting",
    startersFired: false,
    mainsReady: false,
    orderingGuests: 2,
    confirmedGuests: 1,
  },
  participants: [
    {
      id: "ada",
      displayName: "Ada",
      status: "CONFIRMED",
      dishes: [{
        lineId: "hummus",
        name: "Hummus",
        quantity: 1,
        status: "UNSENT",
        imageUrl: "https://cdn.example/hummus.jpg",
        description: "Chickpeas",
        unitPriceMinor: 3200,
        approvalPending: false,
        approvalRejected: false,
        orderedByName: null,
      }, {
        lineId: "salad",
        name: "Salad",
        quantity: 1,
        status: "HELD",
        approvalPending: true,
        approvalRejected: false,
        orderedByName: null,
        alcohol: true,
        allergens: ["gluten"],
      }],
    },
    {
      id: "ben",
      displayName: "Ben",
      status: "SENT",
      dishes: [{
        lineId: "soup",
        name: "Soup",
        quantity: 1,
        status: "PENDING",
        stationName: "bar",
        approvalPending: false,
        approvalRejected: false,
        orderedByName: "Ada",
      }],
    },
  ],
  sharedItems: [{
    orderId: "shared-1",
    name: "Bread",
    imageUrl: "https://cdn.example/bread.jpg",
    totalMinor: 4800,
    quantity: 1,
    allocationMode: "ALL",
    participantIds: [],
    participantCount: 2,
    locked: false,
    paidQuantity: 0,
    status: "PENDING",
  }],
};

const lockedView: GuestTableView = {
  ...view,
  sharedItems: [{ ...view.sharedItems[0], locked: true, paidQuantity: 1, allocationMode: "SUBSET", participantIds: ["ada"], participantCount: 1 }],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

describe("guest table view", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("voice-iot-locale", "en");
    document.documentElement.lang = "en";
    document.documentElement.dir = "ltr";
  });

  afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
  });

  async function renderGuest(node: ReactNode) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <I18nProvider>
          <ThemeProvider>{node}</ThemeProvider>
        </I18nProvider>,
      );
    });
  }

  async function rerenderGuest(node: ReactNode) {
    await act(async () => {
      root?.render(
        <I18nProvider>
          <ThemeProvider>{node}</ThemeProvider>
        </I18nProvider>,
      );
    });
  }

  it("IMP-35 shows shared approval and a timed drink without a sent badge", async () => {
    const timed: GuestTableView = {
      ...view,
      sharedItems: [{ ...view.sharedItems[0], status: "HELD", approvalPending: true }],
      participants: [{ ...view.participants[0], dishes: [{
        ...view.participants[0].dishes[0], name: "Tea", status: "HELD", waitingForTiming: true,
      }] }],
    };
    await renderGuest(<TableView view={timed} loading={false} error={false} locale="en"
      t={(await import("@voice-iot-waiter/i18n")).MESSAGES.en} busy={false}
      onRetry={() => undefined} onSaveAllocation={() => undefined} onAddDish={() => undefined} viewerId="ada" />);
    expect(host?.querySelector(".guest-shared-card .guest-hold-badge")?.textContent).toBe("Waiting for manager");
    await act(async () => { host!.querySelector<HTMLButtonElement>("button.guest-person")!.click(); });
    expect(host?.querySelector(".guest-order-card .guest-status-badge")?.textContent).toBe("Waiting for timing");
  });

  it("IMP-35 remembers the nudge on reload only for the same visit and diner", async () => {
    sessionStorage.clear();
    const menu: GuestMenuResult = {
      restaurantName: "Harbor House", branchName: "Port", tableLabel: "12", currency: "ILS",
      empty: true, categories: [], items: [], messages: [],
    };
    const show = async (id: string, viewer: string, submitted = false) => {
      const joined: GuestJoinResult = { session: { id, tableLabel: "12", restaurantName: "Harbor House",
        branchName: "Port", status: "OPEN" }, menu };
      const services: GuestServices = {
        ensureAnonymous: async () => undefined, join: async () => joined, loadMenu: async () => menu,
        ask: async () => { throw Error(); }, viewerId: () => viewer,
        loadTableView: async () => ({ ...view, sessionId: id, participants: view.participants.map(person => ({
          ...person, status: person.id === viewer && !submitted ? "CHOOSING" : "SENT",
        })) }),
      };
      await renderGuest(<GuestExperience joinedVisit={joined} services={services} openChatOnEntry />);
      const nudged = host!.textContent!.includes("Others have confirmed");
      await act(async () => { root!.unmount(); });
      host!.remove();
      root = null;
      host = null;
      return nudged;
    };
    expect(await show("shared", "ada", true)).toBe(false);
    expect(await show("visit", "ada")).toBe(true);
    expect(await show("visit", "ada")).toBe(false);
    expect(await show("visit", "ben")).toBe(true);
    expect(await show("next", "ada")).toBe(true);
    sessionStorage.clear();
  });

  it("renders participants, held items, shared dishes, and course progress", async () => {
    await renderGuest(
      <TableView
        view={view}
        loading={false}
        error={false}
        locale="en"
        t={(await import("@voice-iot-waiter/i18n")).MESSAGES.en}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
        viewerId="ben"
      />,
    );
    expect(host?.querySelector(".guest-person h3")?.textContent).toBe("Ben");
    expect(host?.textContent).toContain("Ada");
    expect(host?.textContent).toContain("Hummus • Salad");
    expect(host?.textContent).toContain("Dish allergens: Gluten");
    expect(host?.querySelector(".guest-person-order")?.textContent).not.toContain("Allergy");
    expect(host?.textContent).toContain("Alcohol is awaiting manager approval");
    expect(host?.textContent).toContain("Soup");
    expect(host?.textContent).toContain("Sent to bar");
    expect(host?.textContent).toContain("Confirmed");
    expect(host?.textContent).toContain("Ordered for them by Ada");
    expect(host?.textContent).toContain("Change split");
    expect(host?.textContent).toContain("split 2 ways");
    expect(host?.textContent).toContain("For the table");
    expect(host?.textContent).toContain("Bread");
    expect(host?.textContent).toContain("0/2 paid");
    expect(host?.textContent).toContain("Add a dish for the table");
    expect(host?.querySelector(".guest-shared-card img")?.getAttribute("src")).toBe("https://cdn.example/bread.jpg");
  });

  it("shows a shared dish allergy on the table card", async () => {
    await renderGuest(
      <TableView
        view={{
          ...view,
          sharedItems: [{ ...view.sharedItems[0], allergyFlag: true, guestAllergens: ["gluten"], notes: "no salt" }],
        }}
        loading={false}
        error={false}
        locale="en"
        t={(await import("@voice-iot-waiter/i18n")).MESSAGES.en}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
        viewerId="ben"
      />,
    );
    const card = host?.querySelector(".guest-shared-card");
    expect(card?.textContent).toContain("Allergy flag");
    expect(card?.textContent).not.toContain("Gluten");
    expect(card?.textContent).toContain("no salt");
  });

  it("opens a guest order with sent dishes separate from ones still waiting", async () => {
    await renderGuest(
      <TableView
        view={view}
        loading={false}
        error={false}
        locale="en"
        t={(await import("@voice-iot-waiter/i18n")).MESSAGES.en}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
        viewerId="ada"
      />,
    );
    const ada = [...(host?.querySelectorAll<HTMLButtonElement>("button.guest-person") ?? [])].find((button) => button.textContent?.includes("Ada"));
    await act(async () => { ada?.click(); });
    const order = host?.querySelector(".guest-order-detail");
    expect(order?.textContent).toContain("My order");
    expect(order?.textContent).toContain("Hummus");
    expect(order?.textContent).toContain("Chickpeas");
    expect(order?.textContent).toContain("Not sent");
    expect(order?.textContent).toContain("Not sent yet");
    expect(order?.textContent).toContain("Dish allergens: Gluten (goes to a manager)");
    expect(order?.textContent).toContain("Alcohol is awaiting manager approval");
    expect(order?.textContent).toContain("Waiting for manager");
    expect(order?.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/hummus.jpg");
    expect(host?.textContent).not.toContain("Add a dish for the table");
    const back = [...(order?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((button) => button.textContent === "Back to guests");
    await act(async () => { back?.click(); });
    expect(host?.textContent).toContain("Add a dish for the table");
  });

  it("shows the recorded rejection reason and asks staff when no grounded alternative exists", async () => {
    const rejected: GuestTableView = {
      ...view,
      participants: view.participants.map((person) => person.id === "ada" ? {
        ...person,
        dishes: [{
          lineId: "wine",
          menuItemId: "wine",
          name: "Wine",
          quantity: 1,
          status: "CANCELLED",
          approvalPending: false,
          approvalRejected: true,
          rejectedReason: "Cannot confirm ingredients",
          orderedByName: null,
        }],
      } : person),
    };
    await renderGuest(
      <TableView
        view={rejected}
        loading={false}
        error={false}
        locale="en"
        t={(await import("@voice-iot-waiter/i18n")).MESSAGES.en}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
        viewerId="ada"
      />,
    );
    expect(host?.textContent).toContain("Not approved: Cannot confirm ingredients");
    expect(host?.textContent).toContain("This item was not approved. You can ask staff.");
    expect(host?.textContent).not.toContain("From the menu:");
    const ada = [...(host?.querySelectorAll<HTMLButtonElement>("button.guest-person") ?? [])].find((button) => button.textContent?.includes("Ada"));
    await act(async () => { ada?.click(); });
    expect(host?.querySelector(".guest-order-detail")?.textContent).toContain("Wine");
    expect(host?.querySelector(".guest-order-detail")?.textContent).toContain("Not approved: Cannot confirm ingredients");
    expect(host?.querySelector(".guest-order-detail")?.textContent).toContain("This item was not approved. You can ask staff.");
    expect(host?.querySelector(".guest-order-detail")?.textContent).not.toContain("From the menu:");
  });

  it("keeps a rejected-only cancelled dish on the guest Table card and My order", async () => {
    const rejected: GuestTableView = {
      ...view,
      participants: [{
        id: "dana",
        displayName: "Dana",
        status: "CONFIRMED",
        dishes: [{
          lineId: "hummus",
          menuItemId: "hummus",
          name: "Hummus",
          quantity: 1,
          status: "CANCELLED",
          approvalPending: false,
          approvalRejected: true,
          rejectedReason: "Cannot confirm ingredients",
          orderedByName: null,
        }],
      }],
      sharedItems: [],
    };
    const menu: GuestMenuResult = {
      restaurantName: "Harbor House",
      branchName: "Port",
      tableLabel: "12",
      currency: "ILS",
      empty: false,
      categories: [{ id: "starters", name: "Starters", sortOrder: 1 }],
      items: [{
        id: "hummus",
        categoryId: "starters",
        name: "Hummus",
        description: "Chickpeas",
        price: 32,
        currency: "ILS",
        imageUrl: "",
        available: true,
      }],
      messages: [],
    };
    const joined: GuestJoinResult = {
      session: { id: "session-1", tableLabel: "12", restaurantName: "Harbor House", branchName: "Port", status: "OPEN" },
      menu,
    };
    await renderGuest(
      <GuestExperience
        joinedVisit={joined}
        services={{
          ensureAnonymous: async () => undefined,
          join: async () => joined,
          loadMenu: async () => menu,
          ask: async () => ({ reply: "", groundingStatus: "GROUNDED", menuInformationUnavailable: false, orderingUnavailable: false, assistantUnavailable: false, sessionClosed: false }),
          loadTableView: async () => rejected,
          subscribeTableView: () => () => undefined,
          viewerId: () => "dana",
          loadBill: async () => ({
            currency: "ILS", grossItemsMinor: 3200, serviceChargeMinor: 0, grossTotalMinor: 3200, paidMinor: 0, outstandingMinor: 3200,
            orders: [{
              orderId: "order-hummus", status: "SUBMITTED", subtotalMinor: 3200,
              lines: [{ lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 3200, extrasMinor: 0, modifiers: [] }],
            }],
            heldItems: [{ name: "Hummus", menuItemId: "hummus", approvalPending: false, approvalRejected: true, rejectedReason: "Cannot confirm ingredients" }],
          }),
        }}
        viewportWidth={390}
      />,
    );
    const table = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Table");
    await act(async () => { table?.click(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const billTab = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
    expect(billTab?.querySelector(".guest-tab-count")).toBeNull();
    expect(host?.textContent).toContain("Hummus");
    expect(host?.textContent).toContain("Confirmed");
    expect(host?.textContent).not.toContain("Choosing");
    expect(host?.textContent).toContain("Not approved: Cannot confirm ingredients");
    expect(host?.textContent).toContain("This item was not approved. You can ask staff.");
    expect(host?.textContent).not.toContain("From the menu:");
    const dana = [...(host?.querySelectorAll<HTMLButtonElement>("button.guest-person") ?? [])].find((button) => button.textContent?.includes("Dana"));
    await act(async () => { dana?.click(); });
    expect(host?.querySelector(".guest-order-detail")?.textContent).toContain("Hummus");
    expect(host?.querySelector(".guest-order-detail")?.textContent).toContain("Not approved: Cannot confirm ingredients");
    expect(host?.querySelector(".guest-order-detail")?.textContent).toContain("This item was not approved. You can ask staff.");
  });

  it("shows a guest allergy flag apart from the dish allergen tags", async () => {
    const flagged: GuestTableView = {
      ...view,
      participants: view.participants.map((person) => person.id === "ada" ? {
        ...person,
        dishes: person.dishes.map((dish) => dish.lineId === "hummus" ? { ...dish, allergyFlag: true } : dish),
      } : person),
    };
    await renderGuest(
      <TableView
        view={flagged}
        loading={false}
        error={false}
        locale="en"
        t={(await import("@voice-iot-waiter/i18n")).MESSAGES.en}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
        viewerId="ada"
      />,
    );
    const ada = [...(host?.querySelectorAll<HTMLButtonElement>("button.guest-person") ?? [])].find((button) => button.textContent?.includes("Ada"));
    await act(async () => { ada?.click(); });
    const order = host?.querySelector(".guest-order-detail");
    expect(order?.querySelector(".guest-allergy-flag-note")?.textContent).toContain("Allergy flag");
    expect(order?.textContent).toContain("Dish allergens: Gluten (goes to a manager)");
    expect(order?.querySelector(".guest-allergy-flag-note")?.textContent).not.toContain("Gluten");
  });

  it("shows the allergens the guest named on the allergy flag", async () => {
    const flagged: GuestTableView = {
      ...view,
      participants: view.participants.map((person) => person.id === "ada" ? {
        ...person,
        dishes: person.dishes.map((dish) => dish.lineId === "hummus" ? { ...dish, allergyFlag: true, guestAllergens: ["gluten", "egg"] } : dish),
      } : person),
    };
    await renderGuest(
      <TableView
        view={flagged}
        loading={false}
        error={false}
        locale="he"
        t={(await import("@voice-iot-waiter/i18n")).MESSAGES.he}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
        viewerId="ada"
      />,
    );
    const ada = [...(host?.querySelectorAll<HTMLButtonElement>("button.guest-person") ?? [])].find((button) => button.textContent?.includes("Ada"));
    await act(async () => { ada?.click(); });
    const note = host?.querySelector(".guest-allergy-flag-note");
    expect(note?.textContent).toContain("סימון אלרגיה");
    expect(note?.textContent).not.toContain("גלוטן");
    expect(note?.textContent).not.toContain("ביצה");
  });

  it("hides a recorded rejection reason from a tablemate", async () => {
    const rejected: GuestTableView = {
      ...view,
      participants: view.participants.map((person) => person.id === "ada" ? {
        ...person,
        dishes: [{
          lineId: "wine",
          menuItemId: "wine",
          name: "Wine",
          quantity: 1,
          status: "CANCELLED",
          approvalPending: false,
          approvalRejected: true,
          rejectedReason: "Cannot confirm ingredients",
          orderedByName: null,
        }],
      } : person),
    };
    await renderGuest(
      <TableView
        view={rejected}
        loading={false}
        error={false}
        locale="en"
        t={(await import("@voice-iot-waiter/i18n")).MESSAGES.en}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
        viewerId="ben"
      />,
    );
    expect(host?.textContent).toContain("Not approved");
    expect(host?.textContent).not.toContain("Cannot confirm ingredients");
    expect(host?.textContent).not.toContain("Not approved: Cannot confirm ingredients");
  });

  it("edits an open allocation and explains when it is locked", async () => {
    let saved: unknown = null;
    const messages = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(
      <TableView
        view={view}
        loading={false}
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={(orderId, mode, participantIds) => { saved = { orderId, mode, participantIds }; }}
        onAddDish={() => undefined}
      />,
    );
    const open = host?.querySelector<HTMLButtonElement>(".guest-shared-open");
    await act(async () => { open?.click(); });
    const some = [...(host?.querySelectorAll<HTMLInputElement>("input[type='radio']") ?? [])].find((input) => input.parentElement?.textContent?.includes("Selected guests"));
    await act(async () => { some?.click(); });
    const ada = [...(host?.querySelectorAll<HTMLInputElement>("input[type='checkbox']") ?? [])].find((input) => input.parentElement?.textContent?.includes("Ada"));
    await act(async () => { ada?.click(); });
    const save = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Save split");
    await act(async () => { save?.click(); });
    expect(saved).toEqual({ orderId: "shared-1", mode: "SUBSET", participantIds: ["ada"] });

    await act(async () => { root?.unmount(); });
    host?.remove();
    await renderGuest(
      <TableView
        view={lockedView}
        loading={false}
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    const lockedOpen = host?.querySelector<HTMLButtonElement>(".guest-shared-open");
    await act(async () => { lockedOpen?.click(); });
    expect(host?.textContent).toContain("Split locked: a share is reserved or paid");
    expect(host?.querySelector("input[type='radio']")).toBeNull();
  });

  it("follows the live table snapshot and clears the listener", async () => {
    const first = deferred<GuestTableView>();
    let live: ((next: GuestTableView) => void) | null = null;
    let unsubscribed = false;
    const services = {
      loadTableView: () => first.promise,
      subscribeTableView: (_sessionId: string, onView: (next: GuestTableView) => void) => {
        live = onView;
        return () => { unsubscribed = true; };
      },
    } as unknown as GuestServices;
    function Probe() {
      const state = useGuestTableView("session-1", services);
      return <p>{state.view?.participants[0]?.displayName ?? (state.loading ? "loading" : "empty")}</p>;
    }
    await renderGuest(<Probe />);
    expect(host?.textContent).toContain("loading");
    await act(async () => { live?.(view); });
    expect(host?.textContent).toContain("Ada");
    const next = { ...view, participants: [{ ...view.participants[0], displayName: "Noa", dishes: [] }] };
    await act(async () => { live?.(next); });
    expect(host?.textContent).toContain("Noa");
    await act(async () => { first.resolve(view); });
    expect(host?.textContent).toContain("Noa");
    await act(async () => { root?.unmount(); });
    root = null;
    expect(unsubscribed).toBe(true);
  });

  it("blocks stale table actions offline and ignores a delayed reply after reconnect", async () => {
    const first = deferred<GuestTableView>();
    let calls = 0;
    const services = {
      loadTableView: () => ++calls === 1 ? first.promise : Promise.resolve(view),
    } as unknown as GuestServices;
    function Probe() {
      const state = useGuestTableView("session-1", services);
      return <p>{state.error ? "offline" : state.view?.participants[0]?.displayName}</p>;
    }
    await renderGuest(<Probe />);
    await act(async () => { window.dispatchEvent(new Event("offline")); });
    expect(host?.textContent).toBe("offline");
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host?.textContent).toBe("Ada");
    await act(async () => { first.resolve({ ...view, participants: [] }); });
    expect(host?.textContent).toBe("Ada");
  });

  it("keeps the current table view while a same-session reload is in flight", async () => {
    let resolveReload: ((next: GuestTableView) => void) | null = null;
    let calls = 0;
    const services = {
      loadTableView: () => {
        calls += 1;
        if (calls === 1) return Promise.resolve(view);
        return new Promise<GuestTableView>((resolve) => { resolveReload = resolve; });
      },
    } as unknown as GuestServices;
    function Probe({ reload }: { reload: number }) {
      const state = useGuestTableView("session-1", services, reload);
      return <p>{state.view?.participants[0]?.displayName ?? (state.loading ? "loading" : "empty")}</p>;
    }
    await renderGuest(<Probe reload={0} />);
    await act(async () => { await Promise.resolve(); });
    expect(host?.textContent).toContain("Ada");
    await rerenderGuest(<Probe reload={1} />);
    expect(host?.textContent).toContain("Ada");
    expect(host?.textContent).not.toBe("loading");
    await act(async () => { resolveReload?.(view); });
    expect(host?.textContent).toContain("Ada");
  });

  it("keeps an open split editor when the table reloads", async () => {
    const messages = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(
      <TableView
        view={view}
        loading={false}
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    const open = host?.querySelector<HTMLButtonElement>(".guest-shared-open");
    await act(async () => { open?.click(); });
    expect(host?.querySelector(".guest-allocation")).not.toBeNull();
    await rerenderGuest(
      <TableView
        view={view}
        loading={true}
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    expect(host?.querySelector(".guest-allocation")).not.toBeNull();
    expect(host?.textContent).toContain("Save split");
    const save = [...host!.querySelectorAll("button")].find((button) => button.textContent === "Save split");
    expect(save?.disabled).toBe(true);
    await rerenderGuest(
      <TableView
        view={{ ...view, sharedItems: view.sharedItems.map(item => ({ ...item, allocationVersion: 1 })) }}
        loading={false}
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    expect(host?.textContent).toContain(messages.guest.tableView.allocationChanged);
    expect(save?.disabled).toBe(true);
  });

  it("shows the server confirmation count without a kitchen success", async () => {
    const messages = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(
      <TableView
        view={view}
        loading={false}
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    const banner = host?.querySelector(".guest-course-banner");
    expect(banner?.getAttribute("data-state")).toBe("pending");
    expect(banner?.textContent).toContain("Each guest confirms their own order");
    expect(banner?.textContent).toContain("1/2");
    expect(banner?.textContent).toContain("Orders are sent as each guest confirms.");
    expect(banner?.querySelector("[role='progressbar']")?.getAttribute("aria-valuenow")).toBe("1");
    expect(banner?.querySelector("[role='progressbar']")?.getAttribute("aria-valuemax")).toBe("2");
    expect(banner?.textContent).not.toContain("Starters are being prepared");
    expect(banner?.getAttribute("style") ?? "").not.toContain("#");
  });

  it("keeps a full count pending until the server has fired the starters", async () => {
    const messages = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(
      <TableView
        view={{ ...view, course: { ...view.course, confirmedGuests: 2, orderingGuests: 2, startersFired: false, phase: "waiting" } }}
        loading={false}
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    const banner = host?.querySelector(".guest-course-banner");
    expect(banner?.getAttribute("data-state")).toBe("pending");
    expect(banner?.textContent).toContain("2/2");
    expect(banner?.textContent).not.toContain("Starters are being prepared");
  });

  it("shows starters being prepared only after the server course is underway", async () => {
    const messages = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(
      <TableView
        view={{ ...view, course: { ...view.course, phase: "starters", startersFired: true, confirmedGuests: 1, orderingGuests: 2 } }}
        loading={false}
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    const banner = host?.querySelector(".guest-course-banner");
    expect(banner?.getAttribute("data-state")).toBe("success");
    expect(banner?.textContent).toContain("Starters are being prepared");
    expect(banner?.textContent).toContain("1/2");
    expect(banner?.textContent).not.toContain("Each guest confirms their own order");
  });

  it("hides the confirmation banner while loading and after a failed load", async () => {
    const messages = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    const fired = { ...view, course: { ...view.course, phase: "starters", startersFired: true, confirmedGuests: 2, orderingGuests: 2 } };
    await renderGuest(
      <TableView
        view={fired}
        loading
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    expect(host?.textContent).toContain("Loading the table…");
    expect(host?.querySelector(".guest-course-banner")).toBeNull();
    expect(host?.textContent).not.toContain("Starters are being prepared");

    await act(async () => { root?.unmount(); });
    host?.remove();
    await renderGuest(
      <TableView
        view={fired}
        loading={false}
        error
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    expect(host?.querySelector("[role='alert']")?.textContent).toContain("The table could not be loaded.");
    expect(host?.querySelector(".guest-course-banner")).toBeNull();
    expect(host?.textContent).not.toContain("Starters are being prepared");
  });

  it("ignores legacy course prompts without a separate send-mains action", async () => {
    const messages = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(
      <TableView
        view={{ ...view, course: { ...view.course, phase: "mainsPrompt", mainsReady: true, startersFired: true } }}
        loading={false}
        error={false}
        locale="en"
        t={messages}
        busy={false}
        onRetry={() => undefined}
        onSaveAllocation={() => undefined}
        onAddDish={() => undefined}
      />,
    );
    expect(host?.querySelector(".guest-course-banner")).toBeNull();
    expect(host?.textContent).not.toContain("Send mains");
  });

  it("uses the Hebrew and Russian confirmation copy with the page direction", async () => {
    const catalog = await import("@voice-iot-waiter/i18n");
    await renderGuest(
      <div dir="rtl">
        <TableView
          view={view}
          loading={false}
          error={false}
          locale="he"
          t={catalog.MESSAGES.he}
          busy={false}
          onRetry={() => undefined}
          onSaveAllocation={() => undefined}
          onAddDish={() => undefined}
        />
      </div>,
    );
    const hebrew = host?.querySelector(".guest-course-banner");
    expect(hebrew?.textContent).toContain("כל אורח מאשר את ההזמנה שלו");
    expect(hebrew?.textContent).toContain("ההזמנה נשלחת עם אישור האורח.");
    expect(hebrew?.textContent).toContain("1/2");
    expect(hebrew?.closest("[dir]")?.getAttribute("dir")).toBe("rtl");

    await act(async () => { root?.unmount(); });
    host?.remove();
    await renderGuest(
      <div dir="ltr">
        <TableView
          view={view}
          loading={false}
          error={false}
          locale="ru"
          t={catalog.MESSAGES.ru}
          busy={false}
          onRetry={() => undefined}
          onSaveAllocation={() => undefined}
          onAddDish={() => undefined}
        />
      </div>,
    );
    const russian = host?.querySelector(".guest-course-banner");
    expect(russian?.textContent).toContain("Каждый гость подтверждает свой заказ");
    expect(russian?.textContent).toContain("1/2");
    expect(russian?.closest("[dir]")?.getAttribute("dir")).toBe("ltr");
  });

  it("uses the active restaurant theme tokens", async () => {
    const messages = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    const palettes: PaletteId[] = ["gaia-bronze", "forest-gold", "midnight-plum"];
    const seen = new Set<string>();
    for (const palette of palettes) {
      writeStoredPalette(palette);
      await renderGuest(
        <TableView
          view={view}
          loading={false}
          error={false}
          locale="en"
          t={messages}
          busy={false}
          onRetry={() => undefined}
          onSaveAllocation={() => undefined}
          onAddDish={() => undefined}
        />,
      );
      expect(document.documentElement.dataset.palette).toBe(palette);
      const primary = document.documentElement.style.getPropertyValue("--color-primary").trim();
      expect(primary).toBe(paletteTokens(palette, "light").primary);
      expect(primary.startsWith("#")).toBe(true);
      seen.add(primary);
      expect(host?.querySelector(".guest-table-view")?.getAttribute("style") ?? "").not.toContain("#");
      await act(async () => { root?.unmount(); });
      host?.remove();
      root = null;
      host = null;
    }
    expect(seen.size).toBe(3);
  });
});

describe("guest table actions", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("voice-iot-locale", "en");
  });

  afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
  });

  it("opens the menu to add a shared dish and keeps the personal menu available", async () => {
    const menu: GuestMenuResult = {
      restaurantName: "Harbor House",
      branchName: "Port",
      tableLabel: "12",
      currency: "ILS",
      empty: false,
      categories: [{ id: "mains", name: "Mains", sortOrder: 1 }],
      items: [{
        id: "bread",
        categoryId: "mains",
        name: "Bread",
        description: "Warm",
        price: 18,
        currency: "ILS",
        imageUrl: "",
        available: true,
      }],
      messages: [],
    };
    const joined: GuestJoinResult = {
      session: { id: "session-1", tableLabel: "12", restaurantName: "Harbor House", branchName: "Port", status: "OPEN" },
      menu,
    };
    let shared: unknown = null;
    const services = {
      ensureAnonymous: async () => undefined,
      join: async () => joined,
      loadMenu: async () => menu,
      ask: async () => ({ reply: "", groundingStatus: "GROUNDED", menuInformationUnavailable: false, orderingUnavailable: false, assistantUnavailable: false, sessionClosed: false }),
      loadTableView: async () => view,
      subscribeTableView: () => () => undefined,
      saveDraftCart: async (_sessionId: string, lines: unknown[]) => { shared = lines[0]; },
    } as unknown as GuestServices;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <I18nProvider>
          <ThemeProvider>
            <GuestExperience joinedVisit={joined} services={services} viewportWidth={390} />
          </ThemeProvider>
        </I18nProvider>,
      );
    });
    expect(host.textContent).toContain("Bread");
    const table = [...host.querySelectorAll("button")].find((button) => button.textContent === "Table");
    await act(async () => { table?.click(); });
    expect(host.textContent).toContain("For the table");
    const add = [...host.querySelectorAll("button")].find((button) => button.textContent === "Add a dish for the table");
    await act(async () => { add?.click(); });
    expect(host.textContent).toContain("Choose a dish for the table");
    const dish = [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Bread"));
    await act(async () => { dish?.click(); });
    const sheet = host.querySelector('[role="dialog"]');
    await act(async () => { [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Add to order"))?.click(); });
    expect(shared).toMatchObject({ menuItemId: "bread", shared: true, quantity: 1, allergyFlag: false, guestAllergens: [] });
    expect((shared as { allocationMode?: string }).allocationMode).toBeUndefined();
    expect(host.textContent).toContain("Who shares this dish?");
    const all = [...host.querySelectorAll<HTMLInputElement>(".guest-allocation input[type=radio]")][0];
    await act(async () => { all?.click(); });
    const saveAll = [...host.querySelectorAll("button")].find(button => button.textContent === "Save split");
    await act(async () => { saveAll?.click(); });
    expect(shared).toMatchObject({ allocationMode: "ALL" });
    expect(host.textContent).toContain("For the table");
    const edit = host.querySelector<HTMLButtonElement>(".guest-unsent-line .guest-line-tools button");
    await act(async () => { edit?.click(); });
    await act(async () => { host?.querySelectorAll<HTMLInputElement>(".guest-allocation input[type=radio]")[1]?.click(); });
    const ada = [...host.querySelectorAll<HTMLInputElement>(".guest-allocation input[type=checkbox]")].find(input => input.parentElement?.textContent?.includes("Ada"));
    await act(async () => { ada?.click(); });
    const save = [...host.querySelectorAll("button")].find(button => button.textContent === "Save split");
    await act(async () => { save?.click(); });
    expect(shared).toMatchObject({ allocationMode: "SUBSET", allocationParticipantIds: ["ada"] });
    const menuButton = [...host.querySelectorAll("button")].find((button) => button.textContent === "Menu");
    await act(async () => { menuButton?.click(); });
    expect(host.textContent).toContain("Bread");
    const review = [...host.querySelectorAll("button")].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    expect(host.textContent).toContain("For the table · Ada");
  });
});
