import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatMenuPrice, type GuestJoinResult, type GuestMenuResult, type GuestServices } from "./entryFlow";
import { GuestExperience } from "./GuestExperience";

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

    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={services} viewportWidth={390} />);

    expect(menuLoads).toBe(0);
    expect(host?.textContent).toContain("Hummus");
    expect(host?.textContent).not.toContain("Loading the menu");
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const open = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Chat");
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
        expect(input.quantity).toBe(1);
        expect(input.modifierOptionIds).toEqual(["medium"]);
        return {
          orderId: "order-1",
          status: "DRAFT",
          currency: "ILS",
          subtotal: 32,
          items: [{
            lineId: "line-1",
            menuItemId: "item-hidden",
            name: "Hummus",
            quantity: input.quantity,
            unitPrice: 32,
            lineTotal: 32,
            modifiers: [],
            participantAuthUid: "guest",
          }],
        };
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const addButton = () => [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Add");
    await act(async () => { addButton()?.click(); });
    const select = host?.querySelector("select");
    await act(async () => {
      const setSelect = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
      setSelect?.call(select, "medium");
      select?.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const add = addButton();
    await act(async () => { add?.click(); });
    expect(host?.textContent).toContain("1 × Hummus");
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const dish = host?.querySelector<HTMLButtonElement>(".guest-item-main");
    await act(async () => { dish?.click(); });
    expect(added).toBe(0);
    expect(host?.textContent).toContain("Choose an option");
    expect(host?.textContent).not.toContain("1 × Hummus");
  });

  it("filters the menu with category chips and keeps child categories", async () => {
    const grouped: GuestMenuResult = {
      ...menu,
      categories: [
        { id: "starters", name: "Starters", sortOrder: 1 },
        { id: "mains", name: "Mains", sortOrder: 2 },
        { id: "alcohol", name: "Alcohol", sortOrder: 3 },
        { id: "wine", name: "Wine", sortOrder: 1, parentCategoryId: "alcohol" },
        { id: "service", name: "בקשת שירות", sortOrder: 9 },
      ],
      items: [
        { ...menu.items[0], id: "item-hummus", categoryId: "starters", name: "Hummus", available: true },
        { ...menu.items[0], id: "item-salmon", categoryId: "mains", name: "Salmon", description: "Herb salmon", available: true },
        { ...menu.items[0], id: "item-wine", categoryId: "wine", name: "Red wine", description: "Cabernet", available: true },
        { ...menu.items[0], id: "item-water", categoryId: "service", name: "Glass of water", price: 0, available: true, dietaryTags: ["service-request"] },
      ],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => grouped,
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const chips = () => [...(host?.querySelectorAll<HTMLButtonElement>(".guest-chip") ?? [])];
    expect(chips().map((button) => button.textContent)).toEqual(expect.arrayContaining(["Starters", "Mains", "Service requests"]));
    expect(chips().some((button) => button.textContent === "All")).toBe(false);
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Hummus");
    expect(host?.querySelector(".guest-dish-list")?.textContent).not.toContain("Salmon");
    expect(host?.querySelector(".guest-dish-list")?.textContent).not.toContain("Glass of water");
    const starters = chips().find((button) => button.textContent === "Starters");
    await act(async () => { starters?.click(); });
    expect(starters?.getAttribute("aria-pressed")).toBe("true");
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Hummus");
    expect(host?.querySelector(".guest-dish-list")?.textContent).not.toContain("Salmon");
    const mains = chips().find((button) => button.textContent === "Mains");
    await act(async () => { mains?.click(); });
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Salmon");
    expect(host?.querySelector(".guest-dish-list")?.textContent).not.toContain("Hummus");
    const alcohol = chips().find((button) => button.textContent === "Alcohol");
    await act(async () => { alcohol?.click(); });
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Red wine");
    expect(chips().some((button) => button.textContent === "Wine")).toBe(true);
    const wine = chips().find((button) => button.textContent === "Wine");
    await act(async () => { wine?.click(); });
    expect(wine?.getAttribute("aria-pressed")).toBe("true");
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Red wine");
    expect(host?.querySelector(".guest-dish-list")?.textContent).not.toContain("Salmon");
    const service = chips().find((button) => button.textContent === "Service requests");
    await act(async () => { service?.click(); });
    expect(host?.textContent).toContain("How can we help?");
    expect(host?.textContent).toContain("Request the bill");
    expect(host?.textContent).toContain("Report to the team");
    expect(host?.textContent).toContain("Missing item");
    expect(host?.textContent).toContain("Return the dish");
    expect(host?.textContent).toContain("Other");
    expect(host?.querySelector(".guest-dish-list")).toBeNull();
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const add = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Add");
    await act(async () => { add?.click(); });
    expect(host?.querySelector(".guest-cartbar")?.textContent).toContain("1 item");
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const chat = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Chat");
    await act(async () => { chat?.click(); });
    const voice = host?.querySelector<HTMLButtonElement>(".guest-chat-mic");
    await act(async () => {
      const event = new Event("pointerdown", { bubbles: true });
      Object.defineProperties(event, {
        isPrimary: { value: true },
        button: { value: 0 },
        pointerId: { value: 1 },
      });
      voice?.dispatchEvent(event);
    });
    expect(voiceHandlers).toBeTruthy();
    const orderButton = () => [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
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

  it("reads a typed reply aloud after an accidental mic press", async () => {
    let spoken = 0;
    let stopped = 0;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => ({
        reply: "We have short ribs.",
        groundingStatus: "GROUNDED",
        menuInformationUnavailable: false,
        orderingUnavailable: false,
        assistantUnavailable: false,
        sessionClosed: false,
      }),
      startVoice: async () => undefined,
      stopVoice: async () => { stopped += 1; },
      speakReply: async (id: string) => {
        expect(id).toBe(sessionId);
        spoken += 1;
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const chat = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Chat");
    await act(async () => { chat?.click(); });
    const voice = host?.querySelector<HTMLButtonElement>(".guest-chat-mic");
    await act(async () => {
      const event = new Event("pointerdown", { bubbles: true });
      Object.defineProperties(event, {
        isPrimary: { value: true },
        button: { value: 0 },
        pointerId: { value: 1 },
      });
      voice?.dispatchEvent(event);
    });
    const input = host?.querySelector("textarea");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(input, "What meat do you have?");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      host?.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(host?.textContent).toContain("We have short ribs.");
    expect(stopped).toBeGreaterThan(0);
    expect(spoken).toBe(1);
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(host?.querySelector(".guest-cartbar")?.textContent).toContain("3 items");
    expect(host?.querySelector(".guest-cartbar")?.textContent).not.toContain("Your order is empty");
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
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
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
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
    await renderGuest(<GuestExperience joinedVisit={await next.join()} services={next} viewportWidth={390} />);
    for (let attempt = 0; attempt < 6 && document.documentElement.dataset.palette !== "sage-sand"; attempt += 1) {
      await act(async () => { await Promise.resolve(); });
    }
    expect(document.documentElement.dataset.palette).toBe("sage-sand");
    expect(document.documentElement.dataset.palette).not.toBe("navy-champagne");
  });

  it("searches dishes and applies dietary and session-only allergen filters", async () => {
    const filtered: GuestMenuResult = {
      ...menu,
      categories: [{ id: "starters", name: "Starters", sortOrder: 1 }],
      items: [
        {
          ...menu.items[0],
          id: "item-hummus",
          name: "Hummus",
          description: "Chickpeas and tahini",
          available: true,
          dietaryTags: ["vegan", "vegetarian"],
          allergens: ["sesame"],
          allergenDataStatus: "VERIFIED",
        },
        {
          ...menu.items[0],
          id: "item-salmon",
          name: "Salmon",
          description: "Herb fillet",
          available: true,
          dietaryTags: ["fish"],
          allergenDataStatus: "UNKNOWN",
        },
        {
          ...menu.items[0],
          id: "item-soup",
          name: "Tomato soup",
          description: "Vegetarian soup",
          available: true,
          dietaryTags: [],
          allergenDataStatus: "UNKNOWN",
        },
      ],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => filtered,
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const search = host?.querySelector<HTMLInputElement>("#guest-menu-search");
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setValue?.call(search, "tahini");
      search?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Hummus");
    expect(host?.querySelector(".guest-dish-list")?.textContent).not.toContain("Salmon");
    const clear = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Clear");
    await act(async () => { clear?.click(); });
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Salmon");
    const veg = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Veg / Vegan");
    await act(async () => { veg?.click(); });
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Hummus");
    expect(host?.querySelector(".guest-dish-list")?.textContent).not.toContain("Tomato soup");
    await act(async () => { veg?.click(); });
    const stored = Object.keys(localStorage).sort();
    const hide = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Hide my allergens");
    await act(async () => { hide?.click(); });
    const sesame = [...(host?.querySelectorAll("label") ?? [])].find((label) => label.textContent === "Sesame");
    await act(async () => { sesame?.querySelector("input")?.click(); });
    expect(host?.querySelector(".guest-dish-list")?.textContent).not.toContain("Hummus");
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Allergens not verified — check with staff");
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Salmon");
    expect(Object.keys(localStorage).sort()).toEqual(stored);
  });

  it("shows availability, quantity changes, the cart total, and review", async () => {
    const stocked: GuestMenuResult = {
      ...menu,
      items: [
        { ...menu.items[0], id: "item-hummus", name: "Hummus", available: true, price: 32, modifierGroups: [] },
        { ...menu.items[0], id: "item-out", name: "Shakshuka", available: false, description: "Eggs" },
        { ...menu.items[0], id: "item-limited", name: "Bread", available: true, remainingQuantity: 2, description: "Warm" },
        { ...menu.items[0], id: "item-secret", name: "Secret bite", hidden: true, available: true },
      ],
    };
    const saved: Array<Array<{ quantity: number; menuItemId: string }>> = [];
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => stocked,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async (_id: string, lines: Array<{ quantity: number; menuItemId: string }>) => {
        saved.push(lines);
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    expect(host?.textContent).not.toContain("Secret bite");
    const out = host?.querySelector('.guest-item[data-stock="out"]');
    expect(out?.textContent).toContain("Shakshuka");
    expect(out?.querySelector(".guest-add")).toBeNull();
    expect(host?.querySelector('.guest-item[data-stock="limited"]')?.textContent).toContain("Only 2 left");
    const hummusCard = () => [...(host?.querySelectorAll(".guest-item") ?? [])].find((card) => card.textContent?.includes("Hummus"));
    await act(async () => { hummusCard()?.querySelector<HTMLButtonElement>(".guest-add")?.click(); });
    expect(host?.querySelector(".guest-cartbar")?.textContent).toContain("1 item");
    await act(async () => { hummusCard()?.querySelector<HTMLButtonElement>('button[aria-label="Increase quantity"]')?.click(); });
    expect(saved.at(-1)?.[0]).toEqual(expect.objectContaining({ menuItemId: "item-hummus", quantity: 2 }));
    expect(host?.querySelector(".guest-cartbar")?.textContent).toContain("2 items");
    expect(host?.querySelector(".guest-cartbar")?.textContent).toContain(formatMenuPrice(64, "ILS", "en"));
    await act(async () => { hummusCard()?.querySelector<HTMLButtonElement>('button[aria-label="Decrease quantity"]')?.click(); });
    expect(saved.at(-1)?.[0]).toEqual(expect.objectContaining({ quantity: 1 }));
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    expect(host?.textContent).toContain("Not sent yet");
    expect(host?.textContent).toContain("1 × Hummus");
    expect(host?.querySelector("#guest-order")).toBeTruthy();
  });

  it("shows the same unsent cart in chat, including lines the menu cannot name", async () => {
    localStorage.setItem("voice-iot-locale", "he");
    const stocked: GuestMenuResult = {
      ...menu,
      messages: [{
        role: "ASSISTANT",
        text: "המלצה ארוכה שממלאת את היסטוריית השיחה ולא אמורה לדחוף את כרטיס ההזמנה מהמסך.",
        menuInformationUnavailable: false,
        orderingUnavailable: false,
        assistantUnavailable: false,
      }],
      items: [{
        ...menu.items[0],
        id: "item-hummus",
        name: "Hummus",
        available: true,
        price: 32,
        imageUrl: "https://cdn.example/hummus.jpg",
        modifierGroups: [{
          id: "extra",
          name: "Extra",
          required: false,
          minSelections: 0,
          maxSelections: 1,
          options: [{ id: "opt-tahini", name: "Tahini", priceDelta: 4, available: true }],
        }],
      }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => stocked,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async () => undefined,
      startVoice: async () => undefined,
      stopVoice: async () => undefined,
      loadOrder: async () => ({
        orderId: "draft-1",
        status: "DRAFT",
        currency: "ILS",
        subtotal: 18,
        items: [{
          lineId: "line-lemonade",
          menuItemId: "item-off-menu",
          name: "House lemonade",
          quantity: 1,
          unitPrice: 18,
          lineTotal: 18,
          modifiers: [],
          participantAuthUid: "guest",
        }],
        unsentCart: [
          { lineId: "line-hummus", menuItemId: "item-hummus", quantity: 1, modifierOptionIds: ["opt-tahini"], notes: "" },
          { lineId: "line-lemonade", menuItemId: "item-off-menu", quantity: 1, modifierOptionIds: [], notes: "" },
        ],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: stocked }} services={services} viewportWidth={390} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const chat = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "צ'אט");
    await act(async () => { chat?.click(); });
    const card = host?.querySelector(".guest-chat-order");
    expect(card).toBeTruthy();
    expect(card?.closest(".guest-chat-body")).toBeNull();
    expect(host?.querySelector(".guest-chat-body .guest-log")?.textContent).toContain("המלצה ארוכה");
    expect(card?.textContent).toContain("ההזמנה שלך (טרם נשלחה)");
    expect(card?.textContent).toContain("1 × Hummus");
    expect(card?.textContent).toContain("1 × House lemonade");
    expect(card?.textContent).toContain(formatMenuPrice(36, "ILS", "he"));
    expect(card?.textContent).toContain(formatMenuPrice(18, "ILS", "he"));
    expect(card?.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example/hummus.jpg");
    expect(shell().getAttribute("dir")).toBe("rtl");
    const form = host?.querySelector(".guest-chat-composer form");
    expect(form?.children[0]?.classList.contains("guest-chat-field")).toBe(true);
    expect(form?.children[1]?.classList.contains("guest-chat-mic")).toBe(true);
    expect(form?.querySelector("textarea")?.getAttribute("rows")).toBe("1");
    const edit = [...(card?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("עריכה"));
    await act(async () => { edit?.click(); });
    expect(host?.querySelector("#guest-chat")).toBeNull();
    expect(host?.querySelector("#guest-order")?.textContent).toContain("1 × Hummus");
    expect(host?.querySelector("#guest-order")?.textContent).toContain("1 × House lemonade");
  });

  it("hides the chat draft card when nothing is waiting to be sent", async () => {
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0, unsentCart: [] }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={services} viewportWidth={390} />);
    await act(async () => { await Promise.resolve(); });
    const chat = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Chat");
    await act(async () => { chat?.click(); });
    expect(host?.querySelector(".guest-chat-order")).toBeNull();
    expect(host?.querySelector("#guest-question")).toBeTruthy();
  });

  it("uses a right-to-left menu in Hebrew", async () => {
    localStorage.setItem("voice-iot-locale", "he");
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    expect(shell().getAttribute("dir")).toBe("rtl");
    expect(document.documentElement.dir).toBe("rtl");
    expect(host?.querySelector("#guest-menu-search")?.getAttribute("placeholder")).toBe("חיפוש מנות");
    expect(host?.textContent).not.toContain("הכל");
    expect(host?.textContent).toContain("לסיכום");
    expect(host?.querySelector(".guest-chip-row")).toBeTruthy();
    expect(host?.querySelector(".guest-dish-list")).toBeTruthy();
  });
});
