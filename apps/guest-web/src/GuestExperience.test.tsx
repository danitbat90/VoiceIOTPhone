import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GuestJoinResult, GuestMenuResult, GuestServices } from "./entryFlow";
import { GuestExperience } from "./GuestExperience";

const token = "b".repeat(48);
const sessionId = "session-hidden-from-guests";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const visit: GuestJoinResult = {
  session: {
    id: sessionId,
    tableLabel: "12",
    restaurantName: "Harbor House",
    branchName: "Port Branch",
    status: "OPEN",
  },
};

const menu: GuestMenuResult = {
  restaurantName: "Harbor House",
  branchName: "Port Branch",
  tableLabel: "12",
  currency: "ILS",
  empty: false,
  categories: [{ id: "cat-hidden", name: "Starters", sortOrder: 1 }],
  items: [{
    id: "item-hidden",
    categoryId: "cat-hidden",
    name: "Hummus",
    description: "Chickpeas",
    price: 32,
    currency: "ILS",
    imageUrl: "https://cdn.example/hummus.jpg",
    available: false,
  }],
  messages: [],
};

describe("guest experience", () => {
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

  function shell() {
    const node = host?.querySelector(".guest-shell");
    if (!node) throw new Error("guest shell missing");
    return node;
  }

  it("shows auth, join, and menu loading, then the branch menu without internal ids", async () => {
    const auth = deferred<void>();
    const joined = deferred<GuestJoinResult>();
    const loaded = deferred<GuestMenuResult>();
    const services = {
      ensureAnonymous: () => auth.promise,
      join: async (value: string) => {
        expect(value).toBe(token);
        return joined.promise;
      },
      loadMenu: async (value: string) => {
        expect(value).toBe(sessionId);
        return loaded.promise;
      },
      ask: async () => {
        throw new Error("not used");
      },
    } satisfies GuestServices;

    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    expect(host?.textContent).toContain("Connecting you");
    await act(async () => { auth.resolve(); });
    expect(host?.textContent).toContain("Joining your table");
    await act(async () => { joined.resolve(visit); });
    expect(host?.textContent).toContain("Loading the menu");
    await act(async () => { loaded.resolve(menu); });

    expect(host?.textContent).toContain("Harbor House");
    expect(host?.textContent).toContain("Port Branch");
    expect(host?.textContent).toContain("TABLE 12");
    expect(host?.textContent).toContain("You are connected to this table");
    expect(host?.textContent).toContain("Hummus");
    expect(host?.textContent).toContain("Chickpeas");
    expect(host?.textContent).toContain("Unavailable");
    expect(host?.textContent).not.toContain(token);
    expect(host?.textContent).not.toContain(sessionId);
    expect(host?.textContent).not.toContain("item-hidden");
    expect(host?.textContent).not.toContain("cat-hidden");
    expect(shell().getAttribute("data-compact")).toBe("true");
    expect(shell().getAttribute("dir")).toBe("ltr");
    expect(host?.querySelector("img")?.getAttribute("alt")).toBe("Hummus");
  });

  it("shows the menu included with the table join without a second load", async () => {
    let menuLoads = 0;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => ({ ...visit, menu }),
      loadMenu: async () => {
        menuLoads += 1;
        return menu;
      },
      ask: async () => { throw new Error("not used"); },
    } satisfies GuestServices;

    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);

    expect(menuLoads).toBe(0);
    expect(host?.textContent).toContain("Hummus");
    expect(host?.textContent).not.toContain("Loading the menu");
  });

  it("rejects an invalid token before any join or menu call", async () => {
    let calls = 0;
    const services = {
      ensureAnonymous: async () => { calls += 1; return "created" as const; },
      join: async () => { calls += 1; return visit; },
      loadMenu: async () => { calls += 1; return menu; },
      ask: async () => { calls += 1; throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={null} services={services} viewportWidth={390} />);
    expect(host?.textContent).toContain("This table link is not valid.");
    expect(calls).toBe(0);
    expect(host?.querySelector(".guest-error button")).toBeNull();
  });

  it("blocks the restaurant screen when entry fails and keeps a repeated join on the same token", async () => {
    const notices = [
      [{ code: "functions/failed-precondition", message: "Table entry token is revoked." }, "no longer active"],
      [{ code: "functions/failed-precondition", message: "Table entry token is disabled." }, "turned off"],
      [{ code: "functions/failed-precondition", message: "This branch is not eligible for guest entry." }, "not seating"],
      [{ code: "auth/network-request-failed", message: "network down" }, "could not reach"],
      [{ code: "functions/unauthenticated", message: "Guest authentication is required." }, "could not connect"],
    ] as const;
    for (const [error, snippet] of notices) {
      const services = {
        ensureAnonymous: async () => "existing" as const,
        join: async () => { throw error; },
        loadMenu: async () => { throw new Error("menu should not load"); },
        ask: async () => { throw new Error("assistant should not run"); },
      } satisfies GuestServices;
      await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={1280} />);
      expect(host?.textContent?.toLowerCase()).toContain(snippet);
      expect(host?.textContent).not.toContain("Hummus");
      expect(shell().getAttribute("data-compact")).toBe("false");
      act(() => { root?.unmount(); });
      host?.remove();
    }

    const tokens: string[] = [];
    const sessions: string[] = [];
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async (value: string) => { tokens.push(value); return visit; },
      loadMenu: async (value: string) => { sessions.push(value); return { ...menu, empty: true, items: [], categories: [] }; },
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    act(() => { root?.unmount(); });
    host?.remove();
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    expect(tokens).toEqual([token, token]);
    expect(sessions).toEqual([sessionId, sessionId]);
    expect(host?.textContent).toContain("no dishes");
  });

  it("shows a menu failure with the table still identified and recovers on retry", async () => {
    let menuCalls = 0;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => {
        menuCalls += 1;
        if (menuCalls === 1) throw new Error("The menu could not be loaded.");
        return menu;
      },
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    expect(host?.textContent).toContain("Harbor House");
    expect(host?.textContent).toContain("could not load the menu");
    expect(host?.textContent).not.toContain("Hummus");
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-error button")?.click(); });
    expect(host?.textContent).toContain("Hummus");
    expect(menuCalls).toBe(2);
  });

  it("switches between Hebrew RTL and English LTR and keeps the phone layout stylesheet", async () => {
    localStorage.setItem("voice-iot-locale", "he");
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    expect(shell().getAttribute("dir")).toBe("rtl");
    expect(document.documentElement.dir).toBe("rtl");
    expect(host?.textContent).toContain("אתם מחוברים לשולחן");
    const english = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "English");
    await act(async () => { english?.click(); });
    expect(shell().getAttribute("dir")).toBe("ltr");
    expect(document.documentElement.dir).toBe("ltr");
    expect(host?.textContent).toContain("You are connected to this table");
    expect(shell().getAttribute("data-compact")).toBe("true");
  });

  it("shows assistant thinking, a grounded answer, an unknown-menu notice, and an error without leaving the menu", async () => {
    const answer = deferred<{
      reply: string;
      groundingStatus: string;
      menuInformationUnavailable: boolean;
      orderingUnavailable: boolean;
      assistantUnavailable: boolean;
      sessionClosed: boolean;
    }>();
    let askCalls = 0;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async (id: string, text: string) => {
        askCalls += 1;
        expect(id).toBe(sessionId);
        expect(text).toBe("Is there truffle?");
        if (askCalls === 1) return answer.promise;
        throw Object.assign(new Error("gateway down"), { code: "functions/internal" });
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const open = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Talk to the digital waiter");
    await act(async () => { open?.click(); });
    const input = host?.querySelector("textarea");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(input, "Is there truffle?");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = host?.querySelector("form");
    await act(async () => { form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(host?.textContent).toContain("Is there truffle?");
    expect(host?.textContent).toContain("Checking the menu");
    await act(async () => {
      answer.resolve({
        reply: "I don't have that information on this branch's menu, so I won't guess.",
        groundingStatus: "NEEDS_HUMAN",
        menuInformationUnavailable: true,
        orderingUnavailable: false,
        assistantUnavailable: false,
        sessionClosed: false,
      });
    });
    expect(host?.textContent).toContain("I won't guess");
    expect(host?.textContent).toContain("no guessed answer");
    expect(host?.textContent).toContain("Hummus");

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(input, "And the price?");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(host?.textContent).toContain("unavailable right now");
    expect(host?.textContent).toContain("Hummus");
    expect(host?.textContent).not.toContain("gateway down");
  });

  it("adds an available dish through the order service and shows the server total", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [{
        id: "doneness",
        name: "Doneness",
        required: true,
        minSelections: 1,
        maxSelections: 1,
        options: [{ id: "medium", name: "Medium", priceDelta: 0, available: true }],
      }] }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      addOrderLine: async (id: string, input: { menuItemId: string; quantity: number; modifierOptionIds: string[] }) => {
        expect(id).toBe(sessionId);
        expect(input.menuItemId).toBe("item-hidden");
        expect(input.quantity).toBe(2);
        expect(input.modifierOptionIds).toEqual(["medium"]);
        return {
          orderId: "order-1",
          status: "DRAFT",
          currency: "ILS",
          subtotal: 64,
          items: [{
            lineId: "line-1",
            menuItemId: "item-hidden",
            name: "Hummus",
            quantity: input.quantity,
            unitPrice: 32,
            lineTotal: 64,
            modifiers: [],
            participantAuthUid: "guest",
          }],
        };
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const quantity = host?.querySelector<HTMLInputElement>('input[type="number"]');
    const select = host?.querySelector("select");
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setValue?.call(quantity, "2");
      quantity?.dispatchEvent(new Event("input", { bubbles: true }));
      const setSelect = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
      setSelect?.call(select, "medium");
      select?.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const add = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Add to order");
    await act(async () => { add?.click(); });
    expect(host?.textContent).toContain("2 × Hummus");
    expect(host?.textContent).not.toContain("item-hidden");
    expect(shell().getAttribute("data-mode")).toBe("text");
  });

  it("adds a dish when the guest taps the dish itself", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      addOrderLine: async (_id: string, input: { quantity: number; modifierOptionIds: string[] }) => {
        expect(input.quantity).toBe(1);
        expect(input.modifierOptionIds).toEqual([]);
        return {
          orderId: "order-1",
          status: "DRAFT",
          currency: "ILS",
          subtotal: 32,
          items: [{
            lineId: "line-1",
            menuItemId: "item-hidden",
            name: "Hummus",
            quantity: 1,
            unitPrice: 32,
            lineTotal: 32,
            modifiers: [],
            participantAuthUid: "guest",
          }],
        };
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const dish = host?.querySelector<HTMLButtonElement>(".guest-item-main");
    await act(async () => { dish?.click(); });
    expect(host?.textContent).toContain("1 × Hummus");
  });

  it("asks for a required option before a tapped dish is added", async () => {
    let added = 0;
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [{
        id: "size",
        name: "Size",
        required: true,
        minSelections: 1,
        maxSelections: 1,
        options: [{ id: "large", name: "Large", priceDelta: 0, available: true }],
      }] }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      addOrderLine: async () => {
        added += 1;
        throw new Error("should wait for an option");
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const dish = host?.querySelector<HTMLButtonElement>(".guest-item-main");
    await act(async () => { dish?.click(); });
    expect(added).toBe(0);
    expect(host?.textContent).toContain("Choose an option");
    expect(host?.textContent).not.toContain("1 × Hummus");
  });

  it("keeps each menu category collapsed until the guest opens it", async () => {
    const grouped: GuestMenuResult = {
      ...menu,
      categories: [
        { id: "starters", name: "Starters", sortOrder: 1 },
        { id: "mains", name: "Mains", sortOrder: 2 },
      ],
      items: [
        { ...menu.items[0], id: "item-hummus", categoryId: "starters", name: "Hummus", available: true },
        { ...menu.items[0], id: "item-salmon", categoryId: "mains", name: "Salmon", description: "Herb salmon", available: true },
      ],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => grouped,
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const toggles = [...(host?.querySelectorAll<HTMLButtonElement>(".guest-category-toggle") ?? [])];
    expect(toggles.map((button) => button.querySelector("span")?.textContent)).toEqual(["Starters", "Mains"]);
    const panels = [...(host?.querySelectorAll(".guest-category ul") ?? [])];
    expect(panels[0]?.hasAttribute("hidden")).toBe(true);
    expect(panels[1]?.hasAttribute("hidden")).toBe(true);
    await act(async () => { toggles[0]?.click(); });
    expect(toggles[0]?.getAttribute("aria-expanded")).toBe("true");
    expect(panels[0]?.hasAttribute("hidden")).toBe(false);
    expect(panels[1]?.hasAttribute("hidden")).toBe(true);
    expect(panels[0]?.textContent).toContain("Hummus");
    await act(async () => { toggles[0]?.click(); });
    expect(toggles[0]?.getAttribute("aria-expanded")).toBe("false");
    expect(panels[0]?.hasAttribute("hidden")).toBe(true);
  });

  it("keeps a dish unsent until confirm, then shows every ticket on the table bill", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    let submitted = false;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async (id: string, lines: Array<{ menuItemId: string; quantity: number }>) => {
        expect(id).toBe(sessionId);
        expect(lines).toEqual([expect.objectContaining({ menuItemId: "item-hidden", quantity: 1, modifierOptionIds: [] })]);
      },
      submitOrder: async (id: string, key: string) => {
        expect(id).toBe(sessionId);
        expect(key.length).toBeGreaterThanOrEqual(16);
        submitted = true;
        return { orderId: "order-submitted", grossTotalMinor: 3200 };
      },
      loadBill: async () => (submitted ? {
        currency: "ILS",
        grossItemsMinor: 3200,
        serviceChargeMinor: 0,
        grossTotalMinor: 3200,
        paidMinor: 0,
        outstandingMinor: 3200,
        orders: [{
          orderId: "order-submitted",
          status: "SUBMITTED",
          subtotalMinor: 3200,
          lines: [{ name: "Hummus", quantity: 1, modifiers: [] }],
        }],
      } : {
        currency: "ILS",
        grossItemsMinor: 0,
        serviceChargeMinor: 0,
        grossTotalMinor: 0,
        paidMinor: 0,
        outstandingMinor: 0,
        orders: [],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const add = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Add to order");
    await act(async () => { add?.click(); });
    expect(host?.textContent).toContain("Not sent yet");
    expect(host?.textContent).toContain("1 × Hummus");
    const send = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Confirm and send");
    await act(async () => { send?.click(); });
    expect(submitted).toBe(true);
    expect(host?.textContent).toContain("Table bill");
    expect(host?.textContent).toContain("1 × Hummus");
    expect(host?.textContent).not.toContain("Not sent yet");
  });

  it("shows dishes the voice waiter already sent on the table bill", async () => {
    let sent = false;
    let voiceHandlers: Parameters<NonNullable<GuestServices["startVoice"]>>[2] | null = null;
    const emptyBill = {
      currency: "ILS",
      grossItemsMinor: 0,
      serviceChargeMinor: 0,
      grossTotalMinor: 0,
      paidMinor: 0,
      outstandingMinor: 0,
      orders: [],
    };
    const sentBill = {
      currency: "ILS",
      grossItemsMinor: 9300,
      serviceChargeMinor: 0,
      grossTotalMinor: 9300,
      paidMinor: 0,
      outstandingMinor: 9300,
      orders: [
        { orderId: "pepsi-ticket", status: "SUBMITTED", subtotalMinor: 1500, lines: [{ name: "Pepsi", quantity: 1, modifiers: [] }] },
        { orderId: "tartare-ticket", status: "SUBMITTED", subtotalMinor: 7800, lines: [{ name: "Fish tartare", quantity: 1, modifiers: [] }] },
      ],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      loadBill: async () => (sent ? sentBill : emptyBill),
      startVoice: async (_sessionId: string, _language: string, handlers: Parameters<NonNullable<GuestServices["startVoice"]>>[2]) => {
        voiceHandlers = handlers;
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const voice = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Voice mode live");
    await act(async () => { voice?.click(); });
    expect(voiceHandlers).toBeTruthy();
    const orderButton = () => [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Your order"));
    await act(async () => { orderButton()?.click(); });
    expect(host?.textContent).toContain("No items yet");
    sent = true;
    await act(async () => { voiceHandlers?.onOrderChanged?.(); });
    expect(host?.textContent).toContain("Table bill");
    expect(host?.textContent).toContain("1 × Pepsi");
    expect(host?.textContent).toContain("1 × Fish tartare");
    await act(async () => { orderButton()?.click(); });
    expect(host?.textContent).not.toContain("1 × Pepsi");
    await act(async () => { orderButton()?.click(); });
    expect(host?.textContent).toContain("1 × Pepsi");
    expect(host?.textContent).toContain("1 × Fish tartare");
  });

  it("shows the voice cart before it is sent to the kitchen", async () => {
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadBill: async () => ({
        currency: "ILS",
        grossItemsMinor: 0,
        serviceChargeMinor: 0,
        grossTotalMinor: 0,
        paidMinor: 0,
        outstandingMinor: 0,
        orders: [],
      }),
      loadOrder: async () => ({
        orderId: null,
        status: "DRAFT",
        currency: "ILS",
        items: [],
        subtotal: 0,
        unsentCart: [{ lineId: "line-hummus", menuItemId: "item-hidden", quantity: 1, modifierOptionIds: [], notes: "" }],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Your order"));
    await act(async () => { orderButton?.click(); });
    expect(host?.textContent).toContain("Not sent yet");
    expect(host?.textContent).toContain("1 × Hummus");
    expect(host?.textContent).not.toContain("Table bill");
  });

  it("totals only the dishes marked for a separate bill", async () => {
    const reserved: Array<{ orderId: string; lineId: string; quantity: number }> = [];
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      loadBill: async () => ({
        currency: "ILS",
        grossItemsMinor: 5000,
        serviceChargeMinor: 0,
        grossTotalMinor: 5000,
        paidMinor: 0,
        outstandingMinor: 5000,
        orders: [{
          orderId: "order-1",
          status: "SUBMITTED",
          subtotalMinor: 5000,
          lines: [
            { lineId: "hummus", name: "Hummus", quantity: 2, availableQuantity: 2, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [] },
            { lineId: "pepsi", name: "Pepsi", quantity: 1, availableQuantity: 1, unitPriceMinor: 1400, extrasMinor: 0, modifiers: [] },
          ],
        }],
      }),
      reserveItems: async (_sessionId: string, selections: Array<{ orderId: string; lineId: string; quantity: number }>) => {
        reserved.push(...selections);
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Your order"));
    await act(async () => { orderButton?.click(); });
    const boxes = [...(host?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])];
    expect(boxes).toHaveLength(2);
    await act(async () => { boxes[0]?.click(); boxes[1]?.click(); });
    expect(host?.textContent).toContain("Bill for the selected items");
    expect(host?.textContent).toContain("1 × Hummus");
    expect(host?.textContent).toContain("1 × Pepsi");
    const qty = host?.querySelector<HTMLInputElement>(".guest-pay-qty");
    await act(async () => {
      if (!qty) return;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(qty, "2");
      qty.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const save = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Save this separate bill");
    await act(async () => { save?.click(); });
    expect(reserved).toEqual([
      { orderId: "order-1", lineId: "hummus", quantity: 2 },
      { orderId: "order-1", lineId: "pepsi", quantity: 1 },
    ]);
  });

  it("pays only the marked dishes through the demo card screen", async () => {
    const payments: Array<{ last4: string; billAmountMinor: number; selections?: Array<{ lineId: string; quantity: number }> }> = [];
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      loadBill: async () => ({
        currency: "ILS",
        grossItemsMinor: 1800,
        serviceChargeMinor: 0,
        grossTotalMinor: 1800,
        paidMinor: 0,
        outstandingMinor: 1800,
        sharedPayableMinor: 1800,
        checkout: { providerId: "demo" as const, mode: "demo_card" as const },
        orders: [{
          orderId: "order-1",
          status: "SUBMITTED",
          subtotalMinor: 1800,
          lines: [
            { lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [] },
          ],
        }],
      }),
      completeCheckout: async (_sessionId: string, payment: { last4: string; billAmountMinor: number; selections?: Array<{ lineId: string; quantity: number }> }) => {
        payments.push(payment);
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Your order"));
    await act(async () => { orderButton?.click(); });
    const box = host?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    await act(async () => { box?.click(); });
    const openPay = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Pay by card");
    await act(async () => { openPay?.click(); });
    const form = host?.querySelector<HTMLFormElement>("form.guest-card-form");
    expect(form?.textContent).toContain("Sample card payment");
    const fill = (name: string, value: string) => {
      const input = form?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, value);
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    };
    fill("number", "4242424242424242");
    fill("expiry", "12/30");
    fill("cvv", "123");
    fill("name", "Dana");
    await act(async () => { form?.requestSubmit(); });
    expect(payments).toEqual([{
      providerId: "demo",
      last4: "4242",
      billAmountMinor: 1800,
      selections: [{ orderId: "order-1", lineId: "hummus", quantity: 1 }],
      accountId: undefined,
    }]);
    expect(host?.textContent).toContain("Payment received. The bill was updated.");
    expect(host?.textContent).not.toContain("4242424242424242");
  });

  it("hides the demo card form unless checkout mode is demo_card", async () => {
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      loadBill: async () => ({
        currency: "ILS",
        grossItemsMinor: 1800,
        serviceChargeMinor: 0,
        grossTotalMinor: 1800,
        paidMinor: 0,
        outstandingMinor: 1800,
        sharedPayableMinor: 1800,
        checkout: { providerId: "none" as const, mode: "none" as const },
        orders: [{
          orderId: "order-1",
          status: "SUBMITTED",
          subtotalMinor: 1800,
          lines: [
            { lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [] },
          ],
        }],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Your order"));
    await act(async () => { orderButton?.click(); });
    const box = host?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    await act(async () => { box?.click(); });
    expect(host?.querySelector("form.guest-card-form")).toBeNull();
    expect([...(host?.querySelectorAll("button") ?? [])].some((button) => button.textContent === "Pay by card")).toBe(false);
    expect([...(host?.querySelectorAll("button") ?? [])].some((button) => button.textContent === "Pay the remaining bill")).toBe(false);
  });

  it("applies the joined restaurant theme and replaces it for the next restaurant", async () => {
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => ({ ...visit, session: { ...visit.session, themeId: "navy-champagne" } }),
      loadMenu: async () => ({ ...menu, themeId: "navy-champagne" }),
      ask: async () => { throw new Error("not used"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={token} services={services} viewportWidth={390} />);
    for (let attempt = 0; attempt < 6 && !host?.textContent?.includes("Harbor House"); attempt += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(host?.textContent).toContain("Harbor House");
    expect(document.documentElement.dataset.palette).toBe("navy-champagne");
    expect(document.documentElement.style.getPropertyValue("--color-primary").toLowerCase()).toBe("#14283f");

    act(() => { root?.unmount(); });
    host?.remove();
    const next = {
      ...services,
      join: async () => ({ ...visit, session: { ...visit.session, themeId: "sage-sand" } }),
      loadMenu: async () => ({ ...menu, themeId: "sage-sand" }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience publicToken={`${"c".repeat(48)}`} services={next} viewportWidth={390} />);
    for (let attempt = 0; attempt < 6 && document.documentElement.dataset.palette !== "sage-sand"; attempt += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(document.documentElement.dataset.palette).toBe("sage-sand");
    expect(document.documentElement.dataset.palette).not.toBe("navy-champagne");
  });
});
