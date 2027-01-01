import { I18nProvider, MESSAGES, preferredGuestLocale, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatMenuPrice, type GuestCartLine, type GuestComplaintInput, type GuestJoinResult, type GuestMenuResult, type GuestServices, type GuestTableBill, type GuestVoiceHandlers, type PaySelection } from "./entryFlow";
import { guestFlowLabels } from "./guestFlowLabels";
import { shownModifiers } from "./GuestDinerBill";
import { GuestExperience } from "./GuestExperience";
import { GuestTableAllocationEditor } from "./GuestTableView";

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
    sessionStorage.clear();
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

  function button(name: string) {
    const found = [...(host?.querySelectorAll("button") ?? [])].find((node) => node.textContent?.trim() === name);
    if (!found) throw new Error(`Missing button: ${name}`);
    return found;
  }

  const click = (name: string) => act(async () => { button(name).click(); });

  it("IMP-10 uses cached modifiers and falls back to the original label", () => {
    const item = { ...menu.items[0], modifierGroups: [{
      id: "group", name: "תוספות", required: false, minSelections: 0, maxSelections: 1,
      options: [{ id: "extra", name: "טחינה", priceDelta: 0, available: true, localizedNames: { fr: "Tahini" } }],
    }] };
    expect(shownModifiers(item.name, ["טחינה"], [item], "fr")).toEqual(["Tahini"]);
    expect(shownModifiers(item.name, ["טחינה"], [item], "ar")).toEqual(["טחינה"]);
  });

  it.each(["ar", "es", "fr", "he", "ru", "en"] as const)("IMP-10 localizes cart failures in %s", async locale => {
    localStorage.setItem("voice-iot-locale", locale);
    const available = { ...menu, items: [{ ...menu.items[0], available: true,
      localizedDescriptions: { [locale]: "cached description" } }] };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: available }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => available,
      ask: async () => { throw Error(); }, addOrderLine: async () => { throw Error("raw backend failure"); },
    }} />);
    expect(host?.textContent).toContain("cached description");
    await click(MESSAGES[locale].guest.add);
    const confirm = [...host!.querySelectorAll("button")].find(node =>
      node.textContent?.startsWith(MESSAGES[locale].guest.addToOrder));
    await act(async () => { confirm?.click(); });
    expect(host?.textContent).toContain(MESSAGES[locale].guest.orderFailed);
    expect(host?.textContent).not.toContain("raw backend failure");
  });

  it.each(["ar", "es", "fr", "he", "ru", "en"] as const)("IMP-10 localizes payment cancellation failures in %s", async locale => {
    localStorage.setItem("voice-iot-locale", locale);
    const bill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 1400, grossTotalMinor: 1400, serviceChargeMinor: 0,
      paidMinor: 0, outstandingMinor: 1400, sharedPayableMinor: 0,
      orders: [{ orderId: "order", status: "SUBMITTED", subtotalMinor: 1400,
        lines: [{ lineId: "line", name: "Soup", unitPriceMinor: 1400, quantity: 1, availableQuantity: 0, modifiers: [], lock: "reserved" }] }],
      cashRequests: [{ intentId: "intent", billAmountMinor: 1400, accountId: null }],
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, loadBill: async () => bill,
      requestPayment: async () => undefined,
      cancelCashRequest: async () => { throw Error("raw backend failure"); },
    }} />);
    await act(async () => { host!.querySelector<HTMLButtonElement>(".guest-order-toggle")!.click(); });
    await click(MESSAGES[locale].guest.cancelCash);
    expect(host?.textContent).toContain(guestFlowLabels(locale).unconfirmed);
    expect(host?.textContent).not.toContain("raw backend failure");
  });

  it("starts from the preferred supported browser language and respects a saved choice", async () => {
    for (const lang of ["ar", "es", "fr", "he", "ru", "en"] as const) {
      expect(preferredGuestLocale(["de-DE", `${lang}-XX`])).toBe(lang);
      expect(MESSAGES[lang].brand).toBe("GAIA");
      expect(MESSAGES[lang].guest.navBill).toBeTruthy();
      if (lang !== "en") {
        for (const key of ["cash", "payMyShare", "payForOthers", "dishDetails", "savedSplitBill", "assistantError"] as const) {
          expect(MESSAGES[lang].guest[key]).not.toBe(MESSAGES.en.guest[key]);
        }
      }
    }
    expect(preferredGuestLocale(["ja-JP"])).toBe("he");
    localStorage.setItem("voice-iot-locale", "ar");
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu, ask: async () => { throw Error(); },
    }} />);
    expect(document.documentElement.dir).toBe("rtl");
    expect(button("الحساب")).toBeTruthy();
  });

  it("refreshes a preloaded menu immediately when the guest switches languages", async () => {
    const saved: string[] = [];
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, ask: async () => { throw Error(); },
      saveLanguage: async (id, language) => { saved.push(id, language); },
      loadMenu: async (_, language) => ({
        ...menu,
        items: [{ ...menu.items[0], description: language === "ar" ? "حمص طازج" : "Chickpeas" }],
      }),
    }} />);
    const arabic = [...host!.querySelectorAll<HTMLButtonElement>(".lang-btn")].find((button) => button.textContent === "العربية");
    await act(async () => { arabic!.click(); });
    expect(saved).toEqual([visit.session.id, "ar"]);
    expect(host!.textContent).toContain("حمص طازج");
  });

  it("shows cached category names in the guest language", async () => {
    localStorage.setItem("voice-iot-locale", "fr");
    const localized: GuestMenuResult = {
      ...menu,
      categories: [{ id: "cat-hidden", name: "ראשונות", localizedNames: { he: "ראשונות", fr: "Entrées" }, sortOrder: 1 }],
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: localized }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => localized, ask: async () => { throw Error(); },
    }} />);
    await click("Menu");
    expect(button("Entrées")).toBeTruthy();
  });

  it("offers configured service shortcuts and returns from More to chat", async () => {
    const requested: string[] = [];
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu, ask: async () => { throw Error(); },
      loadBill: async () => ({ currency: "ILS", grossItemsMinor: 0, grossTotalMinor: 0, serviceChargeMinor: 0,
        outstandingMinor: 0, paidMinor: 0, orders: [], serviceButtons: { STAFF: false } }),
      requestService: async (_, kind) => { requested.push(kind); },
    }} />);
    expect(host?.querySelector(".guest-chat-actions")?.textContent).not.toContain("Staff");
    await click("Water");
    await click("Napkins");
    expect(requested).toEqual(["WATER", "NAPKINS"]);
    await click("More");
    expect(host?.querySelector(".guest-service-grid")?.textContent).not.toContain("Staff");
    await click("Back");
    expect(document.activeElement).toBe(button("More"));
  });

  it("keeps chat service shortcuts visible before the bill finishes loading", async () => {
    const pending = deferred<GuestTableBill>();
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu, ask: async () => { throw Error(); },
      loadBill: () => pending.promise,
      requestService: async () => undefined,
    }} />);
    expect(host?.querySelector(".guest-chat-actions")?.textContent).toContain("Water");
    expect(host?.querySelector(".guest-chat-actions")?.textContent).toContain("Napkins");
    expect(host?.querySelector(".guest-chat-actions")?.textContent).toContain("Staff");
    pending.resolve({ currency: "ILS", grossItemsMinor: 0, grossTotalMinor: 0, serviceChargeMinor: 0,
      outstandingMinor: 0, paidMinor: 0, orders: [] });
  });

  it("focuses the allergen filters and restores the trigger on Escape", async () => {
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw new Error("Unexpected chat"); },
    }} />);
    const trigger = host!.querySelector<HTMLButtonElement>(".guest-chip.is-alert")!;
    await act(async () => { trigger.focus(); trigger.click(); });
    const panel = host!.querySelector<HTMLElement>("#guest-allergen-options")!;
    expect(document.activeElement).toBe(panel);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await act(async () => { panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("focuses inline allocation controls and returns to the opener on Escape", async () => {
    function AllocationHarness() {
      const [open, setOpen] = useState(false);
      return <>
        <button id="split-opener" onClick={() => setOpen(true)}>Edit split</button>
        {open && <GuestTableAllocationEditor item={{
          orderId: "shared-line", name: "Hummus", participantIds: [], locked: false, totalMinor: 3200,
        }} participants={[]} t={MESSAGES.en} busy={false} onSave={() => {}} onClose={() => setOpen(false)} />}
      </>;
    }
    await renderGuest(<AllocationHarness />);
    const opener = host!.querySelector<HTMLButtonElement>("#split-opener")!;
    await act(async () => {
      opener.focus();
      opener.click();
    });
    const editor = host!.querySelector<HTMLElement>(".guest-allocation")!;
    expect(document.activeElement).toBe(editor);
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(host!.querySelector(".guest-allocation")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("opens chat for complaints from the service sheet", async () => {
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); },
    }} />);
    await click("Service requests");
    await click("Something else");
    expect(host?.querySelector("#guest-question")).toBeTruthy();
  });

  it("routes explicit typed requests and records a complaint before asking about a remake", async () => {
    const requests: string[] = [];
    const complaints: GuestComplaintInput[] = [];
    let answerCalls = 0;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { answerCalls++; throw Error(); },
      viewerId: () => "guest",
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 3200, grossTotalMinor: 3200, serviceChargeMinor: 0,
        outstandingMinor: 3200, paidMinor: 0,
        orders: [{ orderId: "order-1", guestId: "guest", status: "SUBMITTED", subtotalMinor: 3200,
          lines: [{ lineId: "line-hummus", name: "Hummus", quantity: 1, modifiers: [] }] }],
      }),
      requestService: async (_, kind) => { requests.push(kind); },
      requestComplaint: async (_, input) => { complaints.push(input); return { requestId: "complaint-1" }; },
    }} />);
    async function typeAndSend(text: string) {
      const input = host?.querySelector<HTMLTextAreaElement>("#guest-question");
      await act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set?.call(input, text);
        input?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-chat-send")?.click(); });
    }
    await typeAndSend("Napkins please");
    expect(requests).toEqual(["NAPKINS"]);
    await typeAndSend("My dish is cold");
    expect(complaints).toEqual([{ kind: "COLD", note: "My dish is cold", remakeRequested: false }]);
    expect(host?.textContent).toContain("I've notified the staff and shift manager");
    expect(host?.textContent).toContain("Would you like this dish prepared again?");
    await act(async () => { host?.querySelector<HTMLInputElement>('[name="chat-complaint-dish"]')?.click(); });
    await click("Ask for a remake");
    expect(complaints[1]).toEqual({ kind: "COLD", note: "My dish is cold", requestId: "complaint-1", remakeRequested: true,
      orderId: "order-1", lineId: "line-hummus" });
    expect(host?.textContent).toContain("Your remake request has been sent.");
    await typeAndSend("I have a complaint");
    expect(complaints[2]).toEqual({ kind: "OTHER", note: "I have a complaint", remakeRequested: false });
    await typeAndSend("My dish is cold");
    await click("No, thanks");
    expect(complaints.at(-1)).toEqual({ kind: "COLD", note: "My dish is cold", requestId: "complaint-1", remakeRequested: false, remakeDeclined: true });
    expect(host?.textContent).not.toContain("Would you like this dish prepared again?");
    expect(answerCalls).toBe(0);
  });

  it.each([
    ["he", "אינה שומרת", "שומרת תמלילים למשך"],
    ["en", "does not store", "stores transcripts for"],
    ["ru", "не хранит расшифровки", "Срок хранения"],
    ["ar", "لا يحتفظ", "مدة الاحتفاظ"],
    ["es", "no guarda", "guarda las transcripciones"],
    ["fr", "ne conserve pas", "conserve les transcriptions"],
  ] as const)("IMP-20 reflects both retention states in %s", async (locale, disabled, enabled) => {
    localStorage.setItem("voice-iot-locale", locale);
    const current = { ...menu, transcriptPrivacy: { storeTranscripts: false, transcriptRetentionDays: 17 } };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: current }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => current,
      ask: async () => { throw Error(); },
    }} />);
    const notice = () => host?.querySelector(".guest-chat-identity .guest-note")?.textContent;
    expect(notice()).toContain(disabled);
    expect(notice()).not.toContain("17");
    current.transcriptPrivacy = { storeTranscripts: true, transcriptRetentionDays: 17 };
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(notice()).toContain(enabled);
    expect(notice()).toContain("17");
    expect(notice()).not.toContain(disabled);
  });

  it("IMP-12 sends a localized confirmation and a required choice as ordinary turns", async () => {
    localStorage.setItem("voice-iot-locale", "fr");
    const turns: string[] = [];
    const flags = { menuInformationUnavailable: false, orderingUnavailable: false, assistantUnavailable: false };
    const initialMenu = { ...menu, messages: [{ role: "ASSISTANT" as const, text: "Dites oui.", addConfirmation: true, ...flags }] };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: initialMenu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => initialMenu,
      ask: async (_, text) => {
        turns.push(text);
        return { ...flags, groundingStatus: "GROUNDED", sessionClosed: false,
          ...(turns.length === 1 ? { reply: "Quel accompagnement ?", quickReplies: ["Frites", "Salade"] }
            : { reply: "Que souhaitez-vous boire ?" }) };
      },
    }} />);
    expect(button("Non")).toBeTruthy();
    await click("Oui");
    expect(button("Salade")).toBeTruthy();
    await click("Frites");
    expect(turns).toEqual(["Oui", "Frites"]);
    expect(host?.querySelector(".guest-log .guest-chat-actions")).toBeNull();
  });

  it("shows a localized quick reply to an assistant question and sends it as a chat turn", async () => {
    const turns: string[] = [];
    const assistant = { role: "ASSISTANT" as const, text: "Would you like a recommendation?",
      menuInformationUnavailable: false, orderingUnavailable: false, assistantUnavailable: false };
    const initialMenu = { ...menu, messages: [assistant] };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: initialMenu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => initialMenu,
      ask: async (_, text) => {
        turns.push(text);
        return { reply: "Here is the menu.", groundingStatus: "GROUNDED", menuInformationUnavailable: false,
          orderingUnavailable: false, assistantUnavailable: false, sessionClosed: false };
      },
    }} />);
    await click("Yes");
    expect(turns).toEqual(["Yes"]);
    expect(host?.textContent).toContain("Here is the menu.");
    expect([...host!.querySelectorAll("button")].some(button => button.textContent === "Yes")).toBe(false);
  });

  it.each(["text", "voice"])("IMP-34 confirms the current quantity by %s and invalidates it after edits", async channel => {
    const available = { ...menu, items: [{ ...menu.items[0], available: true }] };
    let handlers: GuestVoiceHandlers = {};
    let saved: GuestCartLine[] = [{ lineId: "draft", menuItemId: "item-hidden", quantity: 4, notes: "", modifierOptionIds: [] }];
    const sent: boolean[] = [];
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: available }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => available,
      ask: async () => { throw Error("Unexpected assistant call"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", subtotal: 0, items: [], unsentCart: saved }),
      saveDraftCart: async (_, next) => { saved = next; },
      startVoice: async (_, __, next) => { handlers = next; },
      submitOrder: async (_, __, ___, confirmed) => {
        sent.push(confirmed === true);
        return { orderId: "sent", grossTotalMinor: 12800 };
      },
    }} />);
    const answer = async (text: string) => {
      if (channel === "voice") {
        await act(async () => { handlers.onGuestTranscript?.(text, true); });
      } else {
        const input = host!.querySelector("textarea")!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, text);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await act(async () => { input.form!.requestSubmit(); });
      }
    };
    expect(host?.textContent).toContain("Is this quantity correct?");
    if (channel === "voice") {
      await act(async () => {
        host!.querySelector(".guest-chat-mic")!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
      });
      await act(async () => { handlers.onGuestTranscript?.("Yes", false); });
      expect(handlers.reviewSubmission?.().blocked).toBe(true);
    }
    await answer("No");
    expect(button("Confirm and send").disabled).toBe(true);
    expect(sent).toEqual([]);
    await answer("Yes.");
    expect(button("Confirm and send").disabled).toBe(false);
    if (channel === "voice") expect(handlers.reviewSubmission?.()).toMatchObject({ blocked: false, quantityConfirmed: true });
    expect(sent).toEqual([]);
    await click("Edit");
    const adjust = (label: string) => act(async () => {
      host!.querySelector<HTMLButtonElement>(`.guest-draft button[aria-label="${label}"]`)!.click();
    });
    await adjust("Increase quantity");
    expect(saved[0].quantity).toBe(5);
    expect(button("Confirm and send").disabled).toBe(true);
    await adjust("Decrease quantity");
    expect(button("Confirm and send").disabled).toBe(true);
    await act(async () => { host!.querySelector<HTMLButtonElement>(".guest-quantity-check input")!.click(); });
    await click("Confirm and send");
    expect(sent).toEqual([true]);
  });

  it("requires explicit mixed drink timing and aggregated quantity review; retries only the same order", async () => {
    const mixed = { ...menu, items: [
      { ...menu.items[0], available: true, course: "starter" as const },
      { ...menu.items[0], id: "drink", isDrink: true, name: "Tea", available: true },
    ] };
    const keys: string[] = [];
    const lines = ["item-hidden", "drink", "drink"].map((menuItemId, i) => ({
      lineId: `id-${i}`, menuItemId, quantity: i ? 2 : 1, notes: "", modifierOptionIds: [],
    }));
    let saved: GuestCartLine[] = lines;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: mixed }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => mixed, ask: async () => { throw Error(); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0, unsentCart: saved }),
      saveDraftCart: async (_, next) => { saved = next; },
      submitOrder: async (_, key, timing, checked) => {
        expect(timing).toBe("WITH_STARTERS");
        expect(checked).toBe(true);
        keys.push(key);
        if (keys.length === 1) throw Error("offline");
        return { orderId: "round", grossTotalMinor: 16000 };
      },
    }} />);
    expect(button("Confirm and send").disabled).toBe(true);
    expect(button("Now").getAttribute("aria-pressed")).toBe("false");
    await click("With starters");
    expect(button("Confirm and send").disabled).toBe(true);
    await click("Edit");
    expect(host?.querySelector(".guest-menu")).toBeNull();
    expect(host?.querySelector(".guest-cartbar")).toBeNull();
    expect(host?.querySelector(".guest-unsent-total")?.textContent).toContain(formatMenuPrice(160, "ILS", "en"));
    expect(host?.querySelector(".guest-quantity-check")?.textContent).toContain("4 × Tea");
    await act(async () => host?.querySelector<HTMLInputElement>(".guest-quantity-check input")?.click());
    await click("Confirm and send");
    expect(host?.querySelector("[role=alert]")?.textContent).toContain("not confirmed");
    await act(async () => {
      const send = button("Confirm and send");
      send.click();
      send.click();
    });
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(host?.querySelector(".guest-draft")).toBeNull();
  });

  it("synchronizes voice, typed replies and cart timing without prompting at exactly three", async () => {
    const drinks = { ...menu, items: [{ ...menu.items[0], isDrink: true, available: true, name: "Tea" }] };
    let lines: GuestCartLine[] = [{ lineId: "tea", menuItemId: "item-hidden", quantity: 3, notes: "", modifierOptionIds: [] }];
    let handlers: GuestVoiceHandlers = {};
    let active = true;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: drinks }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => drinks,
      ask: async () => { throw new Error("Timing should not call the assistant"); },
      startVoice: async (_, __, next) => { handlers = next; },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0, unsentCart: lines }),
      saveDraftCart: async (_, next) => { lines = next; },
      loadBill: async () => ({ currency: "ILS", grossItemsMinor: 0, grossTotalMinor: 0, serviceChargeMinor: 0,
        outstandingMinor: 0, paidMinor: 0, orders: [], activeFoodCourses: active ? ["main"] : [] }),
      submitOrder: async () => ({ orderId: "next", grossTotalMinor: 9600 }),
    }} />);
    expect(host?.querySelector(".guest-quantity-check")).toBeNull();
    await act(async () => {
      host?.querySelector(".guest-chat-mic")?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    expect(handlers.reviewSubmission?.().blocked).toBe(true);
    await act(async () => { handlers.onGuestTranscript?.("With mains."); });
    expect(lines[0].drinkTiming).toBe("WITH_MAINS");
    expect(handlers.reviewSubmission?.().drinkTiming).toBe("WITH_MAINS");
    expect(button("Confirm and send").disabled).toBe(false);
    const input = host?.querySelector("textarea");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, "Now");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input?.form?.requestSubmit(); });
    expect(lines[0].drinkTiming).toBe("NOW");
    await click("With mains");
    active = false;
    await click("Edit");
    expect(button("Confirm and send").disabled).toBe(true);
    await click("Now");
    expect(button("Confirm and send").disabled).toBe(false);
  });

  it("refreshes before retrying ambiguous payment and retains a confirmed receipt if balance loading fails", async () => {
    let offline = false;
    let paid = 0;
    const attempts: string[] = [];
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, viewerId: () => "dana",
      loadBill: async () => {
        if (offline) throw new Error("offline");
        return {
          currency: "ILS", grossItemsMinor: 3200, grossTotalMinor: 3200, serviceChargeMinor: 0,
          outstandingMinor: 3200 - paid, paidMinor: paid, checkout: { providerId: "demo", mode: "demo_card" },
          orders: [{ orderId: "mine", guestId: "dana", status: "SUBMITTED", subtotalMinor: 3200,
            lines: [{ lineId: "meal", name: "Hummus", quantity: 1, unitPriceMinor: 3200,
              availableQuantity: paid ? 0 : 1, lock: paid ? "paid" : "open", modifiers: [] }] }],
        };
      },
      completeCheckout: async (_, __, key) => {
        attempts.push(key);
        offline = true;
        if (attempts.length === 1) throw Error("ambiguous");
        paid = 3200;
      },
    }} />);
    await act(async () => { host!.querySelector<HTMLButtonElement>(".guest-order-toggle")!.click(); });
    await click("Pay my share");
    await click("Demo Card — simulated payment");
    await click("Simulate payment");
    const submit = () => host?.querySelector<HTMLButtonElement>(".guest-card-form [type=submit]");
    expect(submit()?.disabled).toBe(true);
    expect(host?.textContent).toContain("Payment not confirmed");
    offline = false;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(submit()?.disabled).toBe(false);
    await act(async () => { submit()?.click(); submit()?.click(); });
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toBe(attempts[1]);
    expect(host?.querySelector(".guest-receipt")).not.toBeNull();
    expect(host?.textContent).not.toContain("This table is paid");
    offline = false;
    await click("Try again");
    expect(host?.textContent).toContain("This table is paid");
    expect(attempts).toHaveLength(2);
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
    const buttonText = (label: string) => [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === label);
    await act(async () => { buttonText("Add")?.click(); });
    expect(host?.querySelector('[role="dialog"]')).toBeTruthy();
    await act(async () => { buttonText("Medium")?.click(); });
    const confirm = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Add to order"));
    await act(async () => { confirm?.click(); });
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
    expect(host?.querySelector('[role="dialog"]')).toBeTruthy();
    const confirm = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Add to order"));
    await act(async () => { confirm?.click(); });
    expect(host?.querySelector('[role="dialog"]')).toBeNull();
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
    const confirm = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Add to order"));
    await act(async () => { confirm?.click(); });
    expect(added).toBe(0);
    expect(host?.textContent).toContain("Choose the required options");
    expect(host?.querySelector('[role="dialog"]')).toBeTruthy();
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
    expect(host?.textContent).not.toContain("Request the bill");
    expect(host?.textContent).not.toContain("Report to the team");
    expect(host?.textContent).not.toContain("Missing item");
    expect(host?.textContent).not.toContain("Return the dish");
    expect(host?.textContent).toContain("Something else");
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
    expect(host?.textContent).not.toContain("When should the drinks arrive?");
    const send = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Confirm and send");
    await act(async () => { send?.click(); });
    expect(submitted).toBe(true);
    expect(host?.textContent).toContain("Table bill");
    expect(host?.textContent).toContain("1 × Hummus");
    expect(host?.textContent).not.toContain("Not sent yet");
  });

  it.each(["ITEM_UNAVAILABLE", "STATION_PAUSED", "ORDERING_UNAVAILABLE", "UNKNOWN"])(
    "IMP-27 explains %s and retries the same draft with its original key", async reason => {
      const keys: string[] = [];
      let refreshes = 0;
      const full = { ...menu, items: [{ ...menu.items[0], name: "חומוס", localizedNames: { en: "Hummus" }, available: true }] };
      await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: full }} services={{
        ensureAnonymous: async () => undefined, join: async () => visit,
        loadMenu: async () => {
          refreshes++;
          return { ...full, items: [{ ...full.items[0], available: reason !== "ITEM_UNAVAILABLE" }] };
        },
        ask: async () => { throw Error(); },
        loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", subtotal: 0, items: [],
          unsentCart: [{ lineId: "draft", menuItemId: "item-hidden", quantity: 1, notes: "", modifierOptionIds: [] }] }),
        submitOrder: async (_, key) => {
          keys.push(key);
          throw Object.assign(Error("raw failure"), { details: { reason, menuItemId: "item-hidden" } });
        },
      }} />);
      await click("Review");
      await click("Confirm and send");
      const labels = guestFlowLabels("en");
      const expected = {
        ITEM_UNAVAILABLE: "Hummus · " + MESSAGES.en.guest.dishOutOfStock,
        STATION_PAUSED: labels.stationPaused, ORDERING_UNAVAILABLE: labels.orderingUnavailable,
        UNKNOWN: labels.submitFailed,
      };
      expect(host?.querySelector('[role="alert"]')?.textContent).toBe(expected[reason as keyof typeof expected]);
      expect(host?.querySelector(".guest-draft")?.textContent).toContain("1 × Hummus");
      expect(refreshes).toBe(reason === "ITEM_UNAVAILABLE" ? 1 : 0);
      await click("Confirm and send");
      expect(keys).toHaveLength(2);
      expect(keys[1]).toBe(keys[0]);
    },
  );

  it("reuses the order retry key after a failed submit and a remount", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    const keys: string[] = [];
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({
        orderId: null, status: "DRAFT" as const, currency: "ILS", subtotal: 32,
        items: [],
        unsentCart: [{ lineId: "line-1", menuItemId: "item-hidden", quantity: 1, modifierOptionIds: [], notes: "", allergyFlag: false }],
      }),
      submitOrder: async (_id: string, key: string) => {
        keys.push(key);
        throw new Error("offline");
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: available }} services={services} viewportWidth={390} />);
    await click("Review");
    await click("Confirm and send");
    expect(keys).toHaveLength(1);
    await act(async () => { root?.unmount(); });
    host?.remove();
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: available }} services={services} viewportWidth={390} />);
    await click("Review");
    await click("Confirm and send");
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it("reuses the add-line retry key after a failed add and a remount", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    const keys: string[] = [];
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      addOrderLine: async (_id: string, input: { clientMutationId: string }) => {
        keys.push(input.clientMutationId);
        throw new Error("offline");
      },
    } satisfies GuestServices;
    const addHummus = async () => {
      await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-item-main")?.click(); });
      const confirm = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Add to order"));
      await act(async () => { confirm?.click(); });
    };
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await addHummus();
    expect(keys).toHaveLength(1);
    await act(async () => { root?.unmount(); });
    host?.remove();
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await addHummus();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it("sends the chosen drink timing with the order", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], name: "Red wine", available: true, isDrink: true, modifierGroups: [] }],
    };
    let timing: string | undefined;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async () => undefined,
      submitOrder: async (_id: string, _key: string, drinkTiming?: "NOW" | "WITH_STARTERS" | "WITH_MAINS") => {
        timing = drinkTiming;
        return { orderId: "order-drink", grossTotalMinor: 3200 };
      },
      loadBill: async () => ({
        currency: "ILS",
        grossItemsMinor: 0,
        serviceChargeMinor: 0,
        grossTotalMinor: 0,
        paidMinor: 0,
        outstandingMinor: 0,
        orders: [],
        activeFoodCourses: ["main" as const],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const add = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Add");
    await act(async () => { add?.click(); });
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    expect(host?.textContent).toContain("When should the drinks arrive?");
    expect(host?.querySelector(".guest-drink-timing")?.textContent).not.toContain("With starters");
    const withMains = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "With mains");
    await act(async () => { withMains?.click(); });
    expect(withMains?.getAttribute("aria-pressed")).toBe("true");
    const send = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Confirm and send");
    await act(async () => { send?.click(); });
    expect(timing).toBe("WITH_MAINS");
  });

  it("lets each drink keep its own timing and does not rewrite a later round onto the first", async () => {
    const mixed: GuestMenuResult = {
      ...menu,
      items: [
        { ...menu.items[0], available: true, course: "main", modifierGroups: [] },
        { ...menu.items[0], id: "tea", name: "Tea", available: true, isDrink: true, modifierGroups: [] },
        { ...menu.items[0], id: "wine", name: "Wine", available: true, isDrink: true, modifierGroups: [] },
      ],
    };
    let saved: GuestCartLine[] = [
      { lineId: "hummus-1", menuItemId: "item-hidden", quantity: 1, notes: "", modifierOptionIds: [] },
      { lineId: "tea-1", menuItemId: "tea", quantity: 1, notes: "", modifierOptionIds: [] },
      { lineId: "wine-1", menuItemId: "wine", quantity: 1, notes: "", modifierOptionIds: [] },
    ];
    let submittedTiming: string | undefined;
    const firstBill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0, grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0,
      orders: [], activeFoodCourses: [],
    };
    let bill = firstBill;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: mixed }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => mixed, ask: async () => { throw Error(); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0, unsentCart: saved }),
      saveDraftCart: async (_, next) => { saved = next; },
      loadBill: async () => bill,
      submitOrder: async (_id, _key, drinkTiming) => {
        submittedTiming = drinkTiming;
        bill = {
          ...firstBill,
          orders: [{
            orderId: "round-1", status: "SUBMITTED", subtotalMinor: 6400, guestName: "Dana", guestId: "dana",
            lines: saved.filter((line) => line.menuItemId !== "item-hidden").map((line) => ({
              lineId: line.lineId, name: line.menuItemId === "tea" ? "Tea" : "Wine", quantity: 1, unitPriceMinor: 3200,
              drinkTiming: line.drinkTiming, modifiers: [], availableQuantity: 1,
            })),
          }],
        };
        saved = [];
        return { orderId: "round-1", grossTotalMinor: 6400 };
      },
    }} />);
    await click("Review");
    expect(host?.querySelector("[aria-label='Tea · When should the drinks arrive?']")).toBeTruthy();
    expect(host?.querySelector("[aria-label='Wine · When should the drinks arrive?']")).toBeTruthy();
    expect(host?.textContent).toContain("Apply one timing to every drink (optional)");
    expect(button("Confirm and send").disabled).toBe(true);
    const teaNow = [...(host?.querySelectorAll<HTMLButtonElement>("[aria-label='Tea · When should the drinks arrive?'] button") ?? [])]
      .find((node) => node.textContent === "Now");
    const wineMains = [...(host?.querySelectorAll<HTMLButtonElement>("[aria-label='Wine · When should the drinks arrive?'] button") ?? [])]
      .find((node) => node.textContent === "With mains");
    await act(async () => { teaNow?.click(); });
    expect(button("Confirm and send").disabled).toBe(true);
    await act(async () => { wineMains?.click(); });
    expect(saved.filter((line) => line.menuItemId !== "item-hidden").map((line) => line.drinkTiming)).toEqual(["NOW", "WITH_MAINS"]);
    expect(button("Confirm and send").disabled).toBe(false);
    await click("Confirm and send");
    expect(submittedTiming).toBeUndefined();
    expect(host?.textContent).toContain("Now");
    expect(host?.textContent).toContain("With mains");

    saved = [{ lineId: "tea-2", menuItemId: "tea", quantity: 1, notes: "", modifierOptionIds: [], drinkTiming: undefined }];
    bill = { ...bill, activeFoodCourses: ["main"] };
    await act(async () => { root?.unmount(); });
    host?.remove();
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: mixed }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => mixed, ask: async () => { throw Error(); },
      loadOrder: async () => ({ orderId: "round-1", status: "SUBMITTED", currency: "ILS", items: [], subtotal: 0, unsentCart: saved }),
      saveDraftCart: async (_, next) => { saved = next; },
      loadBill: async () => bill,
      submitOrder: async (_id, _key, drinkTiming) => {
        submittedTiming = drinkTiming;
        return { orderId: "round-2", grossTotalMinor: 9600 };
      },
    }} />);
    await click("Review");
    await click("Now");
    await click("Confirm and send");
    expect(submittedTiming).toBe("NOW");
    expect(bill.orders[0]?.lines.map((line) => line.drinkTiming)).toEqual(["NOW", "WITH_MAINS"]);
  });

  it("shows the recorded rejection reason on held chat items", async () => {
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu, ask: async () => { throw Error(); },
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0, grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, orders: [],
        heldItems: [{ name: "Hummus", menuItemId: "item-hidden", approvalPending: false, approvalRejected: true, rejectedReason: "Cannot confirm ingredients" }],
      }),
    }} />);
    expect(host?.textContent).toContain("Hummus declined by the manager");
    expect(host?.textContent).toContain("Not approved: Cannot confirm ingredients");
    expect(host?.textContent).toContain("This item was not approved. You can ask staff.");
    expect(host?.textContent).not.toContain("From the menu:");
    expect(host?.querySelector(".guest-chat-held")?.textContent).toContain("Not approved: Cannot confirm ingredients");
    expect(host?.querySelector(".guest-chat-held")?.textContent).toContain("This item was not approved. You can ask staff.");
    expect(host?.querySelector(".guest-log")?.textContent).not.toContain("Not approved: Cannot confirm ingredients");
    expect(host?.querySelector(".guest-bubble.is-assistant")).toBeNull();
  });

  it("reassures the affected guest once the approval reminder is due", async () => {
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu, ask: async () => { throw Error(); },
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0, grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, orders: [],
        heldItems: [{ name: "Hummus", menuItemId: "item-hidden", approvalPending: true, approvalReminderDue: true }],
      }),
    }} />);
    expect(host?.querySelector(".guest-log")?.textContent).toContain("We are still waiting for the manager's approval.");
  });

  it("does not count a fully rejected line on the Bill badge or Bill screen", async () => {
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu, ask: async () => { throw Error(); },
      loadOrder: async () => ({
        orderId: "order-hummus", status: "CANCELLED", currency: "ILS", subtotal: 0,
        items: [{ lineId: "line-hummus", menuItemId: "item-hidden", name: "Hummus", quantity: 1, unitPrice: 32, lineTotal: 32, modifiers: [], participantAuthUid: "dana" }],
      }),
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0, grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0,
        orders: [{
          orderId: "order-hummus", status: "CANCELLED", subtotalMinor: 0,
          lines: [{ lineId: "line-hummus", name: "Hummus", quantity: 1, availableQuantity: 0, unitPriceMinor: 3200, extrasMinor: 0, modifiers: [] }],
        }],
        heldItems: [{ name: "Hummus", menuItemId: "item-hidden", approvalPending: false, approvalRejected: true, rejectedReason: "Cannot confirm ingredients" }],
        rejectedItems: [{ name: "Hummus", menuItemId: "item-hidden", notCharged: true, rejectedReason: "Cannot confirm ingredients" }],
      }),
    }} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const billTab = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
    expect(billTab?.querySelector(".guest-tab-count")).toBeNull();
    expect(billTab?.textContent).not.toMatch(/Bill\s*1/);
    await act(async () => { billTab?.click(); });
    expect(host?.querySelector("#guest-order")?.textContent).toContain("Not charged");
    expect(host?.querySelector("#guest-order")?.textContent).toContain("Hummus");
    expect(host?.querySelector("#guest-order")?.textContent).not.toContain("1 × Hummus");
    expect(host?.textContent).not.toContain("Pay remaining");
  });

  it("shows per-drink timing in chat when more than one drink still needs a choice", async () => {
    const mixed: GuestMenuResult = {
      ...menu,
      items: [
        { ...menu.items[0], available: true, course: "main", modifierGroups: [] },
        { ...menu.items[0], id: "tea", name: "Tea", available: true, isDrink: true, modifierGroups: [] },
        { ...menu.items[0], id: "wine", name: "Wine", available: true, isDrink: true, modifierGroups: [] },
      ],
    };
    const saved: GuestCartLine[] = [
      { lineId: "hummus-1", menuItemId: "item-hidden", quantity: 1, notes: "", modifierOptionIds: [] },
      { lineId: "tea-1", menuItemId: "tea", quantity: 1, notes: "", modifierOptionIds: [] },
      { lineId: "wine-1", menuItemId: "wine", quantity: 1, notes: "", modifierOptionIds: [] },
    ];
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: mixed }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => mixed, ask: async () => { throw Error(); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0, unsentCart: saved }),
      saveDraftCart: async () => undefined,
      submitOrder: async () => ({ orderId: "round", grossTotalMinor: 9600 }),
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0, grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, orders: [],
      }),
    }} />);
    expect(host?.textContent).toContain("Choose timing for each drink");
    expect(host?.querySelector("[aria-label='Tea · When should the drinks arrive?']")).toBeTruthy();
    expect(host?.querySelector("[aria-label='Wine · When should the drinks arrive?']")).toBeTruthy();
    expect(host?.querySelector(".guest-chat-order-timing")).toBeTruthy();
    expect(host?.querySelector(".guest-chat-confirm")).toBeTruthy();
    expect(host?.querySelector(".guest-chat-composer")).toBeTruthy();
    expect(host?.querySelector("#guest-question")).toBeTruthy();
    expect(host?.querySelector(".guest-chat-actions")?.textContent).toContain("More");
    expect(button("Confirm and send").disabled).toBe(true);
  });

  it("does not let one typed or spoken chip label overwrite every drink that still needs a choice", async () => {
    const mixed: GuestMenuResult = {
      ...menu,
      items: [
        { ...menu.items[0], available: true, course: "main", modifierGroups: [] },
        { ...menu.items[0], id: "tea", name: "Tea", available: true, isDrink: true, modifierGroups: [] },
        { ...menu.items[0], id: "wine", name: "Wine", available: true, isDrink: true, modifierGroups: [] },
      ],
    };
    let saved: GuestCartLine[] = [
      { lineId: "hummus-1", menuItemId: "item-hidden", quantity: 1, notes: "", modifierOptionIds: [] },
      { lineId: "tea-1", menuItemId: "tea", quantity: 1, notes: "", modifierOptionIds: [] },
      { lineId: "wine-1", menuItemId: "wine", quantity: 1, notes: "", modifierOptionIds: [] },
    ];
    let handlers: GuestVoiceHandlers = {};
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: mixed }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => mixed, ask: async () => { throw Error(); },
      startVoice: async (_, __, next) => { handlers = next; },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0, unsentCart: saved }),
      saveDraftCart: async (_, next) => { saved = next; },
      submitOrder: async () => ({ orderId: "round", grossTotalMinor: 9600 }),
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0, grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, orders: [],
      }),
    }} />);
    const drinkTimings = () => saved.filter((line) => line.menuItemId === "tea" || line.menuItemId === "wine").map((line) => line.drinkTiming ?? null);
    const lineChip = (drink: string, label: string) => [...(host?.querySelectorAll<HTMLButtonElement>(`[aria-label='${drink} · When should the drinks arrive?'] button`) ?? [])]
      .find((node) => node.textContent === label);
    const input = host?.querySelector("textarea");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, "With mains");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input?.form?.requestSubmit(); });
    expect(drinkTimings()).not.toEqual(["WITH_MAINS", "WITH_MAINS"]);
    expect(drinkTimings()).toEqual([null, null]);
    expect(lineChip("Tea", "With mains")?.getAttribute("aria-pressed")).toBe("false");
    expect(lineChip("Wine", "With mains")?.getAttribute("aria-pressed")).toBe("false");
    expect(button("Confirm and send").disabled).toBe(true);

    await act(async () => {
      host?.querySelector(".guest-chat-mic")?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    });
    await act(async () => { handlers.onGuestTranscript?.("With mains."); });
    expect(drinkTimings()).toEqual([null, null]);
    expect(button("Confirm and send").disabled).toBe(true);

    await act(async () => { lineChip("Tea", "Now")?.click(); });
    expect(saved.find((line) => line.menuItemId === "tea")?.drinkTiming).toBe("NOW");
    expect(button("Confirm and send").disabled).toBe(true);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, "With mains");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input?.form?.requestSubmit(); });
    expect(saved.find((line) => line.menuItemId === "tea")?.drinkTiming).toBe("NOW");
    expect(saved.find((line) => line.menuItemId === "wine")?.drinkTiming).toBe("WITH_MAINS");
    expect(button("Confirm and send").disabled).toBe(false);

    saved = [
      { lineId: "hummus-1", menuItemId: "item-hidden", quantity: 1, notes: "", modifierOptionIds: [] },
      { lineId: "tea-1", menuItemId: "tea", quantity: 1, notes: "", modifierOptionIds: [] },
      { lineId: "wine-1", menuItemId: "wine", quantity: 1, notes: "", modifierOptionIds: [] },
    ];
    await act(async () => { root?.unmount(); });
    host?.remove();
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: mixed }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => mixed, ask: async () => { throw Error(); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0, unsentCart: saved }),
      saveDraftCart: async (_, next) => { saved = next; },
      submitOrder: async () => ({ orderId: "round", grossTotalMinor: 9600 }),
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0, grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, orders: [],
      }),
    }} />);
    const applyAll = [...(host?.querySelectorAll<HTMLButtonElement>("[aria-label='Apply one timing to every drink (optional)'] button") ?? [])]
      .find((node) => node.textContent === "With mains");
    await act(async () => { applyAll?.click(); });
    expect(saved.filter((line) => line.menuItemId === "tea" || line.menuItemId === "wine").map((line) => line.drinkTiming)).toEqual(["WITH_MAINS", "WITH_MAINS"]);
    expect(button("Confirm and send").disabled).toBe(false);
  });

  it("sends a drinks-only cart immediately when this guest has no open food course", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], name: "Red wine", available: true, isDrink: true, modifierGroups: [] }],
    };
    let timing: string | undefined;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async () => undefined,
      submitOrder: async (_id: string, _key: string, drinkTiming?: "NOW" | "WITH_STARTERS" | "WITH_MAINS") => {
        timing = drinkTiming;
        return { orderId: "order-drink", grossTotalMinor: 3200 };
      },
      loadBill: async () => ({
        currency: "ILS",
        grossItemsMinor: 0,
        serviceChargeMinor: 0,
        grossTotalMinor: 0,
        paidMinor: 0,
        outstandingMinor: 0,
        orders: [],
        activeFoodCourses: [],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const add = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Add");
    await act(async () => { add?.click(); });
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    expect(host?.querySelector(".guest-drink-timing")).toBeNull();
    const send = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Confirm and send");
    await act(async () => { send?.click(); });
    expect(timing).toBe("NOW");
  });

  const timingMenu: GuestMenuResult = {
    ...menu,
    items: [
      { ...menu.items[0], id: "salad", name: "Salad", available: true, course: "starter", modifierGroups: [] },
      { ...menu.items[0], id: "pasta", name: "Pasta", available: true, course: "main", modifierGroups: [] },
      { ...menu.items[0], id: "sorbet", name: "Sorbet", available: true, modifierGroups: [] },
      { ...menu.items[0], id: "lemonade", name: "Lemonade", available: true, isDrink: true, modifierGroups: [] },
      { ...menu.items[0], id: "tea", name: "Tea", available: true, isDrink: true, modifierGroups: [] },
    ],
  };
  const timingBill = (activeFoodCourses: Array<"starter" | "main">): GuestTableBill => ({
    currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0, grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0,
    orders: [], activeFoodCourses,
  });
  async function renderTimingCart(ids: string[], options: {
    bill?: () => GuestTableBill;
    drink?: Partial<GuestCartLine>;
    submit?: GuestServices["submitOrder"];
  } = {}) {
    const state = { saved: ids.map((menuItemId): GuestCartLine => ({
      lineId: menuItemId, menuItemId, quantity: 1, notes: "", modifierOptionIds: [],
      ...(menuItemId === "lemonade" ? options.drink : {}),
    })) };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: timingMenu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => timingMenu, ask: async () => { throw Error(); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0, unsentCart: state.saved }),
      saveDraftCart: async (_, next) => { state.saved = next; },
      loadBill: async () => options.bill?.() ?? timingBill([]),
      submitOrder: options.submit ?? (async () => ({ orderId: "round", grossTotalMinor: 6400 })),
    }} />);
    await click("Review");
    return state;
  }
  const timingChips = () => [...(host?.querySelectorAll(".guest-drink-timing button") ?? [])].map((node) => node.textContent);

  it.each([
    ["a main and a lemonade", ["pasta", "lemonade"], [], ["Now", "With mains"]],
    ["a starter and a drink", ["salad", "lemonade"], [], ["Now", "With starters"]],
    ["a starter, a main and a drink", ["salad", "pasta", "lemonade"], [], ["Now", "With starters", "With mains"]],
    ["a main, a drink and an earlier active starter", ["pasta", "lemonade"], ["starter"], ["Now", "With starters", "With mains"]],
    ["a dessert and a drink", ["sorbet", "lemonade"], [], []],
  ] as const)("offers only available drink timing for %s", async (_name, ids, active, expected) => {
    await renderTimingCart([...ids], { bill: () => timingBill([...active]) });
    expect(timingChips()).toEqual(expected);
  });

  async function answerTiming(text: string) {
    await click("Chat");
    const input = host!.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input.form!.requestSubmit(); });
  }

  it("accepts a natural answer for a shared drink with a personal starter", async () => {
    const state = await renderTimingCart(["salad", "lemonade"], {
      drink: { shared: true, allocationMode: "ALL", allocationParticipantIds: [] },
    });
    expect(timingChips()).toEqual(["Now", "With starters"]);
    await answerTiming("with the starters please");
    expect(state.saved[1].drinkTiming).toBe("WITH_STARTERS");
  });

  it("asks which drink before changing either unresolved timing", async () => {
    const state = await renderTimingCart(["pasta", "lemonade", "tea"]);
    await answerTiming("with the mains please");
    expect(host!.textContent).toContain("Which drink do you mean?");
    expect(state.saved.every(line => !line.drinkTiming)).toBe(true);
  });

  it.each(["not with starters", "maybe with the starters", "with starters?", "with starters or now"])(
    "does not choose a timing for %s", async text => {
      const state = await renderTimingCart(["salad", "lemonade"]);
      await answerTiming(text);
      expect(state.saved[1].drinkTiming).toBeUndefined();
    },
  );

  it("explains a stale drink timing and keeps the cart until the guest chooses again", async () => {
    let active: Array<"starter" | "main"> = ["main"];
    const sent: Array<string | undefined> = [];
    const state = await renderTimingCart(["lemonade"], {
      bill: () => timingBill(active),
      drink: { drinkTiming: "WITH_MAINS" },
      submit: async (_id, _key, timing) => {
        sent.push(timing);
        if (timing === "WITH_MAINS") {
          active = [];
          throw Object.assign(new Error("That course is unavailable. Review drink timing."), { code: "functions/failed-precondition" });
        }
        return { orderId: "round", grossTotalMinor: 3200 };
      },
    });
    await click("Confirm and send");
    expect(host?.querySelector("[role=alert]")?.textContent).toContain("The course chosen for your drink is no longer available.");
    expect(state.saved[0].drinkTiming).toBe("WITH_MAINS");
    expect(timingChips()).toEqual(["Now"]);
    expect(button("Confirm and send").disabled).toBe(true);
    await click("Now");
    await click("Confirm and send");
    expect(sent).toEqual(["WITH_MAINS", "NOW"]);
  });

  it("asks again when a saved course reference is no longer active", async () => {
    const state = await renderTimingCart(["lemonade"], {
      bill: () => ({ ...timingBill(["main"]), activeCourseTargets: [{ orderId: "newer", course: "main" }] }),
      drink: { drinkTiming: "WITH_MAINS", serviceOrderId: "served" },
    });
    expect(host?.querySelector(".guest-drink-timing")?.textContent).toContain("no longer available");
    expect(button("Confirm and send").disabled).toBe(true);
    await click("With mains");
    expect(state.saved[0].serviceOrderId).toBeUndefined();
    expect(button("Confirm and send").disabled).toBe(false);
  });

  it("keeps the chosen drink timing when the guest confirms in chat", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], name: "Red wine", available: true, isDrink: true, modifierGroups: [] }],
    };
    let timing: string | undefined;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => ({
        reply: "Send this wine with the mains?",
        groundingStatus: "GROUNDED" as const,
        menuInformationUnavailable: false,
        orderingUnavailable: false,
        assistantUnavailable: false,
        sessionClosed: false,
        orderConfirmationRequested: true,
      }),
      saveDraftCart: async () => undefined,
      submitOrder: async (_id: string, _key: string, drinkTiming?: "NOW" | "WITH_STARTERS" | "WITH_MAINS") => {
        timing = drinkTiming;
        return { orderId: "order-drink", grossTotalMinor: 3200 };
      },
      loadBill: async () => ({
        currency: "ILS",
        grossItemsMinor: 0,
        serviceChargeMinor: 0,
        grossTotalMinor: 0,
        paidMinor: 0,
        outstandingMinor: 0,
        orders: [],
        activeFoodCourses: ["main" as const],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const add = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === "Add");
    await act(async () => { add?.click(); });
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    const withMains = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "With mains");
    await act(async () => { withMains?.click(); });
    const chat = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Chat");
    await act(async () => { chat?.click(); });
    const input = host?.querySelector("textarea");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(input, "Yes");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { host?.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    const confirm = host?.querySelector<HTMLButtonElement>(".guest-chat-confirm");
    expect(confirm?.textContent).toBe("Confirm and send");
    await act(async () => { confirm?.click(); });
    expect(timing).toBe("WITH_MAINS");
  });

  it("flags an unsent dish, reloads that flag, and lets the guest remove it", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    const flags: boolean[] = [];
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async (_id: string, lines: Array<{ allergyFlag?: boolean }>) => {
        flags.push(lines[0]?.allergyFlag === true);
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const dish = host?.querySelector<HTMLButtonElement>(".guest-item-main");
    await act(async () => { dish?.click(); });
    const flag = host?.querySelector<HTMLButtonElement>('[role="switch"]');
    expect(flag?.getAttribute("aria-checked")).toBe("false");
    await act(async () => { flag?.click(); });
    expect(flag?.getAttribute("aria-checked")).toBe("true");
    const add = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Add to order"));
    await act(async () => { add?.click(); });
    expect(flags.at(-1)).toBe(true);
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    expect(host?.querySelector("#guest-order")?.textContent).toContain("1 × Hummus");
    const orderFlag = host?.querySelector<HTMLButtonElement>("#guest-order .guest-allergy-flag");
    expect(orderFlag?.getAttribute("aria-pressed")).toBe("true");
    expect(host?.querySelector(".guest-allergy-notice")?.textContent).toContain("Allergy items go to the manager for approval");
    await act(async () => { orderFlag?.click(); });
    const sheet = host?.querySelector('[role="dialog"]');
    expect(sheet?.querySelector('[role="switch"]')?.getAttribute("aria-checked")).toBe("true");
    expect(sheet?.querySelector(".guest-dish-allergen")).not.toBeNull();
    await act(async () => { sheet?.querySelector<HTMLButtonElement>('[role="switch"]')?.click(); });
    const save = [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Update dish"));
    await act(async () => { save?.click(); });
    expect(flags.at(-1)).toBe(false);
    expect(host?.querySelector(".guest-allergy-notice")).toBeNull();
    expect(host?.querySelector(".guest-allergy-guidance")?.textContent).toContain("manager for approval");
  });

  it("saves the named allergens on the cart line and still sends that cart for approval", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    let saved: Array<{ allergyFlag?: boolean; guestAllergens?: string[]; allergyText?: string }> = [];
    let submitted = false;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async (_id: string, lines: Array<{ allergyFlag?: boolean; guestAllergens?: string[]; allergyText?: string }>) => {
        saved = lines;
      },
      submitOrder: async () => {
        submitted = true;
        return { orderId: "order-1", grossTotalMinor: 1000 };
      },
      loadBill: async () => ({
        currency: "ILS",
        grossItemsMinor: 1000,
        serviceChargeMinor: 0,
        grossTotalMinor: 1000,
        paidMinor: 0,
        outstandingMinor: 1000,
        orders: [],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-item-main")?.click(); });
    const sheet = host?.querySelector('[role="dialog"]');
    await act(async () => { sheet?.querySelector<HTMLButtonElement>('[role="switch"]')?.click(); });
    await act(async () => { [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Egg")?.click(); });
    await act(async () => { [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Gluten")?.click(); });
    const allergyText = Array.from(sheet?.querySelectorAll("label") ?? []).find((label) => label.textContent?.includes("Other allergy (unverified)"))?.querySelector("input");
    expect(allergyText).toBeTruthy();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(allergyText, "Poppy <seed>");
      allergyText?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Add to order"))?.click(); });
    expect(saved[0]?.allergyFlag).toBe(true);
    expect(saved[0]?.guestAllergens).toEqual(["gluten", "egg"]);
    expect(saved[0]?.allergyText).toBe("Poppy <seed>");
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    expect(host?.querySelector("#guest-order")?.textContent).toContain("Gluten, Egg");
    expect(host?.querySelector("#guest-order")?.textContent).toContain("Other allergy (unverified): Poppy <seed>");
    const send = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Confirm and send");
    await act(async () => { send?.click(); });
    expect(submitted).toBe(true);
    expect(saved[0]?.guestAllergens).toEqual(["gluten", "egg"]);
    expect(saved[0]?.allergyFlag).toBe(true);
  });

  it("keeps a reloaded allergy flag on the unsent order", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    let unflagged: boolean | null = null;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({
        orderId: null,
        status: "DRAFT",
        currency: "ILS",
        items: [],
        subtotal: 0,
        unsentCart: [{
          lineId: "line-hummus",
          menuItemId: "item-hidden",
          quantity: 1,
          modifierOptionIds: [],
          notes: "",
          allergyFlag: true,
        }],
      }),
      saveDraftCart: async (_id: string, lines: Array<{ allergyFlag?: boolean }>) => {
        unflagged = lines[0]?.allergyFlag === true;
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: available }} services={services} viewportWidth={390} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    const orderFlag = host?.querySelector<HTMLButtonElement>("#guest-order .guest-allergy-flag");
    expect(orderFlag?.getAttribute("aria-pressed")).toBe("true");
    await act(async () => { orderFlag?.click(); });
    const sheet = host?.querySelector('[role="dialog"]');
    expect(sheet?.querySelector(".guest-dish-allergen")).not.toBeNull();
    expect(sheet?.querySelector("input[maxlength='160'], input[maxLength='160']")).not.toBeNull();
    await act(async () => { sheet?.querySelector<HTMLButtonElement>('[role="switch"]')?.click(); });
    const save = [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Update dish"));
    await act(async () => { save?.click(); });
    expect(unflagged).toBe(false);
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
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { orderButton?.click(); });
    expect(host?.textContent).toContain("Not sent yet");
    expect(host?.textContent).toContain("1 × Hummus");
    expect(host?.textContent).not.toContain("Table bill");
  });

  it("IMP-47 and IMP-50 select a whole diner and offer direct payment", async () => {
    const paid: Array<{ orderId: string; lineId: string; quantity: number }> = [];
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
          guestId: "ben", guestName: "Ben",
          orderId: "order-1",
          status: "SUBMITTED",
          subtotalMinor: 5000,
          lines: [
            { lineId: "hummus", name: "Hummus", quantity: 2, availableQuantity: 2, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [] },
            { lineId: "pepsi", name: "Pepsi", quantity: 1, availableQuantity: 1, unitPriceMinor: 1400, extrasMinor: 0, modifiers: [] },
          ],
        }],
      }),
      viewerId: () => "ada",
      requestPayment: async (_, __, ___, ____, selections) => { paid.push(...(selections ?? [])); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(host?.querySelector(".guest-cartbar")?.textContent).toContain("Your order is empty");
    expect(host?.querySelector(".guest-cartbar")?.textContent).not.toContain("3 items");
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
    await act(async () => { orderButton?.click(); });
    expect(host?.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    const others = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Pay for others");
    await act(async () => { others?.click(); });
    const diner = host!.querySelector<HTMLInputElement>("label.guest-pay-line input")!;
    expect(diner.parentElement?.textContent).toContain("Ben");
    await act(async () => { diner.click(); });
    expect(host?.textContent).toContain("Bill for the selected items");
    expect(host?.textContent).toContain("2 × Hummus");
    expect(host?.textContent).toContain("1 × Pepsi");
    expect(host?.textContent).not.toContain("Save this separate bill");
    const amount = formatMenuPrice(50, "ILS", "en");
    await click(`Pay ${amount}`);
    expect(paid).toHaveLength(0);
    await click(`Call runner for Cash (${amount})`);
    expect(paid).toEqual([
      { orderId: "order-1", lineId: "hummus", quantity: 2 },
      { orderId: "order-1", lineId: "pepsi", quantity: 1 },
    ]);
  });

  it("IMP-47 cancels an existing separate-bill hold", async () => {
    let cancelled = "";
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, viewerId: () => "ada",
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 1800, grossTotalMinor: 1800, serviceChargeMinor: 0,
        paidMinor: 0, outstandingMinor: 1800, sharedPayableMinor: 0, orders: [{ orderId: "one", status: "SUBMITTED", subtotalMinor: 1800, guestId: "ada",
          lines: [{ lineId: "soup", name: "Soup", quantity: 1, unitPriceMinor: 1800, modifiers: [], lock: "reserved" }] }],
        accounts: [{ accountId: "legacy", participantAuthUid: "ada", billAmountMinor: 1800, fullSelectionPriceMinor: 1800, status: "RESERVED", lines: [] }],
      }),
      cancelReservation: async id => { cancelled = id; },
    }} />);
    await act(async () => { host!.querySelector<HTMLButtonElement>(".guest-order-toggle")!.click(); });
    await click("Cancel this hold");
    expect(cancelled).toBe("legacy");
  });

  it("IMP-50 replaces the share action with the receipt until another order arrives", async () => {
    const bill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 1800, grossTotalMinor: 1800, serviceChargeMinor: 0,
      paidMinor: 1800, outstandingMinor: 0, sharedPayableMinor: 0,
      orders: [{ orderId: "first", guestId: "ada", status: "SUBMITTED", subtotalMinor: 1800,
        lines: [{ lineId: "soup", name: "Soup", quantity: 1, availableQuantity: 0, unitPriceMinor: 1800, modifiers: [], lock: "paid" }] }],
      payments: [{ paymentId: "paid", method: "CASH", payerId: "ada", payerName: "Ada", amountMinor: 1800,
        coverage: [{ orderId: "first", lineId: "soup", name: "Soup", quantity: 1, guestId: "ada", amountMinor: 1800 }] }],
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, viewerId: () => "ada", loadBill: async () => bill,
      requestPayment: async () => undefined,
    }} />);
    await act(async () => { host!.querySelector<HTMLButtonElement>(".guest-order-toggle")!.click(); });
    expect(host?.querySelector('[data-pay-action="receipt"]')?.textContent).toBe("View receipt");
    await click("View receipt");
    await click("Back to the bill");
    bill.orders.push({ ...bill.orders[0], orderId: "next", lines: [{ ...bill.orders[0].lines[0], lock: "open", availableQuantity: 1 }] });
    bill.grossItemsMinor = bill.grossTotalMinor = 3600;
    bill.outstandingMinor = bill.sharedPayableMinor = 1800;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host?.querySelector('[data-pay-action="receipt"]')).toBeNull();
    expect(button("Pay my share")).toBeTruthy();
    await click(`Pay remaining balance (${formatMenuPrice(18, "ILS", "en")})`);
    expect(host?.querySelector(".guest-pay-method")).toBeTruthy();
  });

  it("IMP-09 replaces the live visit with a read-only payment summary", async () => {
    const bill: GuestTableBill = {
      sessionStatus: "OPEN", currency: "ILS", grossItemsMinor: 1800, grossTotalMinor: 1800,
      serviceChargeMinor: 0, paidMinor: 1800, outstandingMinor: 0, sharedPayableMinor: 0, orders: [],
      payments: [{ paymentId: "paid", method: "CASH", payerId: "ada", payerName: "Ada", amountMinor: 1800, coverage: [] }],
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, viewerId: () => "ada", loadBill: async () => ({ ...bill }),
    }} />);
    expect(button("Review")).toBeTruthy();
    bill.sessionStatus = "CLOSED";
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host?.textContent).toContain(MESSAGES.en.guest.visitEnded);
    expect(host?.textContent).toContain(formatMenuPrice(18, "ILS", "en"));
    expect(host?.querySelector("button, input, textarea")).toBeNull();
  });

  it("shows open, reserved, paid, and runner locks and cancels a cash hold", async () => {
    let cancelled = "";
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
        paidMinor: 1800,
        outstandingMinor: 3200,
        sharedPayableMinor: 1400,
        orders: [{
          orderId: "order-1",
          status: "SUBMITTED",
          subtotalMinor: 5000,
          lines: [
            { lineId: "paid", name: "Hummus", quantity: 1, availableQuantity: 0, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "paid" as const },
            { lineId: "held", name: "Pepsi", quantity: 1, availableQuantity: 0, unitPriceMinor: 1400, extrasMinor: 0, modifiers: [], lock: "reserved" as const },
            { lineId: "runner", name: "Water", quantity: 1, availableQuantity: 1, unitPriceMinor: 0, extrasMinor: 0, modifiers: [], lock: "waiting_for_runner" as const },
            { lineId: "open", name: "Salad", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "open" as const },
          ],
        }],
        cashRequests: [{ intentId: "intent-1", billAmountMinor: 1400, accountId: null }],
      }),
      cancelCashRequest: async (intentId: string) => {
        cancelled = intentId;
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { await Promise.resolve(); });
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
    await act(async () => { orderButton?.click(); });
    expect(host?.textContent).toContain("Total");
    expect(host?.textContent).toContain("Left");
    expect(host?.querySelector("[role='progressbar']")?.getAttribute("aria-valuenow")).toBe("36");
    expect(host?.textContent).toContain("Paid");
    expect(host?.textContent).toContain("Reserved");
    expect(host?.textContent).toContain("Waiting for runner");
    expect(host?.textContent).toContain("Open");
    expect(host?.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    const others = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Pay for others");
    await act(async () => { others?.click(); });
    const boxes = [...(host?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])];
    expect(boxes).toHaveLength(1);
    expect(boxes[0]?.getAttribute("aria-label")).toContain("Salad");
    const cancel = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Cancel cash request");
    await act(async () => { cancel?.click(); });
    expect(cancelled).toBe("intent-1");
  });

  it("checks out exact shares, excludes held dishes, and shows cash coverage to the beneficiary", async () => {
    const bill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 2201, grossTotalMinor: 2201, outstandingMinor: 2201, serviceChargeMinor: 0,
      paidMinor: 0, checkout: { providerId: "demo", mode: "demo_card" },
      orders: [{
        orderId: "shared", status: "SUBMITTED", subtotalMinor: 1201, shared: true,
        lines: [{ lineId: "bread", name: "Bread", modifiers: [], quantity: 2, availableQuantity: 2, lock: "open",
          shares: [{ participantId: "a", amountMinor: 601, status: "OPEN" }, { participantId: "b", amountMinor: 600, status: "OPEN" }] }],
      }, {
        orderId: "held", status: "SUBMITTED", subtotalMinor: 1000, guestId: "a", guestName: "Ada",
        lines: [{ lineId: "wine", name: "Wine", modifiers: [], quantity: 1, unitPriceMinor: 1000, lock: "held" }],
      }],
    };
    const paid: PaySelection[] = [];
    const services: GuestServices = {
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, viewerId: () => "a", loadBill: async () => structuredClone(bill),
      loadTableView: async () => ({
        sessionId, tableLabel: "12", currency: "ILS", sharedItems: [],
        course: { course: "main", phase: "open", startersFired: false, mainsReady: false },
        participants: ["Ada", "Ben"].map((displayName, i) => ({ id: i ? "b" : "a", displayName, dishes: [], status: "SENT" })),
      }),
      completeCheckout: async (_id, payment) => {
        paid.push(...payment.selections ?? []);
        return { paymentId: "demo" };
      },
      requestPayment: async (_id, amount, zero, _key, selections) => {
        expect(zero).toBe(0);
        expect(amount).toBe(600);
        paid.push(...selections ?? []);
      },
    };
    await renderGuest(<GuestExperience joinedVisit={visit} services={services} viewportWidth={390} />);
    await act(async () => { host!.querySelector<HTMLButtonElement>(".guest-order-toggle")!.click(); });
    expect(host?.querySelector('[data-pay-action="remainder"]')).toBeNull();
    const split = [...host!.querySelectorAll(".guest-pay-line")].find(row => row.querySelector("strong") && row.textContent?.includes("Split 2 ways"));
    expect(split?.textContent).toContain(formatMenuPrice(12.01, "ILS", "en"));
    await click("Pay my share");
    expect(host?.querySelector(".guest-pay-method")?.textContent).toContain(formatMenuPrice(6.01, "ILS", "en"));
    expect(host?.querySelector(".guest-pay-method")?.textContent).not.toContain("Wine");
    await click("Demo Card — simulated payment");
    await click("Simulate payment");
    expect(paid).toEqual([{ orderId: "shared", lineId: "bread", quantity: 1, shareParticipantId: "a" }]);
    await click("Back to the bill");
    await click("Pay for others");
    const boxes = host!.querySelectorAll<HTMLInputElement>("li.guest-pay-line input");
    expect(boxes).toHaveLength(2);
    expect(boxes[1].getAttribute("aria-label")).toContain("Ben");
    await act(async () => { boxes[1].click(); });
    const amount = formatMenuPrice(6, "ILS", "en");
    await click(`Pay ${amount}`);
    await click(`Call runner for Cash (${amount})`);
    expect(paid[1]).toEqual({ orderId: "shared", lineId: "bread", quantity: 1, shareParticipantId: "b" });
    bill.payments = [{ paymentId: "cash", method: "CASH", payerId: "b", payerName: "Ben", amountMinor: 601,
      coverage: [{ orderId: "shared", lineId: "bread", quantity: 1, name: "Bread", guestId: "a", amountMinor: 601 }] }];
    const refresh = () => act(async () => { window.dispatchEvent(new Event("online")); });
    await refresh();
    expect(host?.textContent).toContain("Ben paid");
    expect(host?.textContent).toContain("covering Ada");
    await refresh();
    expect([...host?.querySelectorAll('[role="status"]') ?? []].filter((node) => node.textContent?.includes("Ben paid"))).toHaveLength(1);
    await click("View receipt");
    expect(host?.textContent).toContain("Cash collected");
    expect(host?.textContent).toContain("Paid by: Ben");
    expect(host?.textContent).toContain("For: Ada");
    await click("Back to the bill");
    await click("View receipt");
    bill.payments = [{ paymentId: "demo", method: "DEMO_CARD", payerId: "a", payerName: "Ada", amountMinor: 601, coverage: [] }];
    await refresh();
    expect(host?.querySelector(".guest-receipt")).toBeNull();
    expect(host?.textContent).not.toContain("Ben paid");
    await click("Chat");
    expect((host?.textContent?.match(/Thank you for visiting\. See you again!/g) ?? [])).toHaveLength(2);
  });

  it.each(["text", "voice"] as const)("takes an explicit cash intent from %s to a reviewed runner request", async (channel) => {
    const requests: Array<{ amount: number; selections?: PaySelection[] }> = [];
    let handlers: GuestVoiceHandlers = {};
    const bill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 1800, serviceChargeMinor: 0, grossTotalMinor: 1800,
      paidMinor: 0, outstandingMinor: 1800, sharedPayableMinor: 1800, cashEnabled: true,
      orders: [{ orderId: "order", guestId: "diner", guestName: "Ada", status: "SUBMITTED", subtotalMinor: 1800,
        lines: [{ lineId: "soup", name: "Soup", quantity: 1, availableQuantity: 1,
          unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "open" }] }],
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("A cash payment request should not be inferred by the assistant"); },
      startVoice: async (_, __, next) => { handlers = next; },
      loadBill: async () => bill,
      viewerId: () => "diner",
      requestPayment: async (_, amount, __, ___, selections) => { requests.push({ amount, selections }); },
    }} />);
    if (channel === "voice") {
      await act(async () => { host?.querySelector(".guest-chat-mic")?.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true })); });
      await act(async () => { handlers.onGuestTranscript?.("I’d like to pay in cash."); });
    } else {
      const input = host?.querySelector("textarea");
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, "Could I pay in cash?");
        input?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { input?.form?.requestSubmit(); });
    }
    await click("Review cash payment");
    expect(requests).toHaveLength(0);
    const amount = formatMenuPrice(18, "ILS", "en");
    await click(`Call runner for Cash (${amount})`);
    expect(requests).toEqual([{ amount: 1800, selections: [{ lineId: "soup", orderId: "order", quantity: 1 }] }]);
  });

  it("IMP-24 pushes stock and bill changes and keeps payment off until reconnected", async () => {
    let push!: Parameters<NonNullable<GuestServices["subscribeGuestUpdates"]>>[1];
    let available = true;
    let bill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 1800, serviceChargeMinor: 0, grossTotalMinor: 1800,
      paidMinor: 0, outstandingMinor: 1800, sharedPayableMinor: 1800, cashEnabled: true,
      orders: [{ orderId: "order-1", status: "SUBMITTED", subtotalMinor: 1800, lines: [
        { lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800,
          extrasMinor: 0, modifiers: [], lock: "open" },
      ] }],
    };
    const initial = { ...menu, items: [{ ...menu.items[0], available: true }] };
    let pending: Promise<GuestTableBill> | undefined;
    const services: GuestServices = {
      ensureAnonymous: async () => "existing", join: async () => visit,
      ask: async () => { throw new Error("no"); },
      loadMenu: async () => ({ ...initial, items: [{ ...initial.items[0], available }] }),
      saveDraftCart: async () => undefined,
      loadBill: async () => pending ?? bill, requestPayment: async () => undefined,
      subscribeGuestUpdates: (_session, callback) => {
        push = callback;
        return () => undefined;
      },
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: initial }} services={services} viewportWidth={390} />);
    await act(async () => push("sync"));
    expect(host?.querySelector(".guest-add")).not.toBeNull();
    available = false;
    await act(async () => push("menu"));
    expect(host?.querySelector('.guest-item[data-stock="out"]')).not.toBeNull();
    await act(async () => host!.querySelector<HTMLButtonElement>(".guest-order-toggle")!.click());
    const pay = () => host!.querySelector<HTMLButtonElement>('[data-pay-action="remainder"]');
    expect(pay()?.disabled).toBe(false);
    const stale = deferred<GuestTableBill>();
    pending = stale.promise;
    await act(async () => push("bill"));
    await act(async () => push("offline"));
    await act(async () => stale.resolve(bill));
    expect(pay()?.disabled).toBe(true);
    const fresh = deferred<GuestTableBill>();
    pending = fresh.promise;
    await act(async () => push("sync"));
    expect(pay()?.disabled).toBe(true);
    await act(async () => fresh.resolve(bill));
    expect(pay()?.disabled).toBe(false);
    await act(async () => pay()!.click());
    bill = { ...bill, cashEnabled: false };
    pending = undefined;
    await act(async () => push("bill"));
    expect(host?.textContent).not.toContain("Pay cash");
    expect(host?.textContent).toContain(guestFlowLabels("en").noMethods);
  });

  it("turns payment off when a later bill refresh fails", async () => {
    let opened = false;
    let requested = false;
    const bill = {
      currency: "ILS",
      grossItemsMinor: 1800,
      serviceChargeMinor: 0,
      grossTotalMinor: 1800,
      paidMinor: 0,
      outstandingMinor: 1800,
      sharedPayableMinor: 1800,
      cashEnabled: true,
      orders: [{
        orderId: "order-1",
        status: "SUBMITTED",
        subtotalMinor: 1800,
        lines: [
          { lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "open" as const },
        ],
      }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      loadBill: async () => {
        if (opened) throw new Error("offline");
        return bill;
      },
      requestPayment: async () => { requested = true; },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    opened = true;
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.classList.contains("guest-order-toggle"));
    await act(async () => { review?.click(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(host?.textContent).toContain("The bill could not be refreshed. Payment stays off until it loads.");
    const cash = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Pay remaining balance"));
    expect(cash?.hasAttribute("disabled")).toBe(true);
    await act(async () => { cash?.click(); });
    expect(requested).toBe(false);
    opened = false;
    const retry = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Try again");
    await act(async () => { retry?.click(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(host?.textContent).not.toContain("The bill could not be refreshed. Payment stays off until it loads.");
    const cashAfter = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Pay remaining balance"));
    expect(cashAfter?.hasAttribute("disabled")).toBe(false);
    await act(async () => { window.dispatchEvent(new Event("offline")); });
    expect(cashAfter?.hasAttribute("disabled")).toBe(true);
    opened = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(cashAfter?.hasAttribute("disabled")).toBe(true);
    opened = false;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(cashAfter?.hasAttribute("disabled")).toBe(false);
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
      completeCheckout: async (_sessionId: string, payment: { last4: string; simulateFailure?: boolean; billAmountMinor: number; selections?: Array<{ lineId: string; quantity: number }> }) => {
        payments.push(payment);
        if (payment.simulateFailure) throw new Error("Simulated payment declined. Retry Demo Card or choose another enabled method.");
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"));
    await act(async () => { orderButton?.click(); });
    const others = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Pay for others");
    await act(async () => { others?.click(); });
    const box = host?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    await act(async () => { box?.click(); });
    const amount = formatMenuPrice(18, "ILS", "en") ?? "";
    const openMethod = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === `Pay ${amount}`);
    await act(async () => { openMethod?.click(); });
    expect(host?.querySelector(".guest-pay-method")?.textContent).toContain(`Pay ${amount} (selected items)`);
    expect(host?.querySelector(".guest-pay-method")?.textContent).toContain("1 × Hummus");
    expect(host?.querySelector(".guest-pay-method input")).toBeNull();
    const openPay = button("Demo Card — simulated payment");
    await act(async () => { openPay?.click(); });
    expect(host?.querySelector(".guest-pay-method")).toBeNull();
    await click("Back");
    await click("Demo Card — simulated payment");
    await click("Cancel");
    expect(host?.querySelector(".guest-bill-summary")).not.toBeNull();
    expect(payments).toHaveLength(0);
    await click(`Pay ${amount}`);
    await click("Demo Card — simulated payment");
    const form = host?.querySelector<HTMLFormElement>("form.guest-card-form");
    expect(form?.textContent).toContain("Demo Card — simulated payment");
    expect(form?.querySelectorAll("input")).toHaveLength(0);
    await click("Simulate decline");
    expect(form?.textContent).toContain("Nothing was charged");
    expect(form?.textContent).toContain(`Left ${amount}`);
    expect(payments).toEqual([expect.objectContaining({ simulateFailure: true, billAmountMinor: 1800 })]);
    expect(button("Try again").disabled).toBe(false);
    await act(async () => { form?.requestSubmit(); });
    expect(payments.slice(1)).toEqual([{
      providerId: "demo",
      last4: "4242",
      billAmountMinor: 1800,
      selections: [{ orderId: "order-1", lineId: "hummus", quantity: 1 }],
      accountId: undefined,
    }]);
    expect(host?.textContent).toContain("Simulated payment successful. No real charge.");
    expect(host?.querySelector(".guest-receipt")?.textContent).toContain("Thank you");
    expect(host?.querySelector(".guest-receipt")?.textContent).toContain("Demo card ···· 4242");
    expect(host?.querySelector(".guest-receipt")?.textContent).toContain("1 × Hummus");
    expect(host?.querySelector(".guest-receipt")?.textContent).toContain("The table still has an outstanding balance");
    const backToBill = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Back to the bill");
    await act(async () => { backToBill?.click(); });
    expect(host?.querySelector(".guest-receipt")).toBeNull();
    expect(host?.textContent).toContain("Total");
    expect(host?.textContent).not.toContain("4242424242424242");
  });

  it("labels PayPlus sandbox and live checkout and opens a PayPlus receipt", async () => {
    const checkoutCalls: Array<{ environment?: string }> = [];
    const bill: GuestTableBill = {
      currency: "ILS",
      grossItemsMinor: 1800,
      serviceChargeMinor: 0,
      grossTotalMinor: 1800,
      paidMinor: 0,
      outstandingMinor: 1800,
      sharedPayableMinor: 1800,
      checkout: { providerId: "payplus", mode: "hosted", environment: "sandbox" },
      orders: [{
        orderId: "order-1",
        status: "SUBMITTED",
        subtotalMinor: 1800,
        guestId: "dana",
        guestName: "Dana",
        lines: [{ lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [] }],
      }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      viewerId: () => "dana",
      loadBill: async () => bill,
      payplusCheckout: async () => {
        checkoutCalls.push({ environment: bill.checkout?.environment });
        return { pending: true };
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={visit} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((node) => node.textContent?.includes("Bill"));
    await act(async () => { orderButton?.click(); });
    await click("Pay my share");
    expect(button("Test card payment · PayPlus")).toBeTruthy();
    expect(host?.textContent).not.toContain("Demo Card");
    bill.checkout = { providerId: "payplus", mode: "hosted", environment: "production" };
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(button("Pay by card · PayPlus")).toBeTruthy();
    expect(host?.textContent).not.toContain("Test card payment");
    bill.paidMinor = 1800;
    bill.outstandingMinor = 0;
    bill.sharedPayableMinor = 0;
    bill.orders[0].lines[0].availableQuantity = 0;
    bill.orders[0].lines[0].lock = "paid";
    bill.payments = [{
      paymentId: "payplus-1",
      method: "PAYPLUS_CARD",
      recordingSource: "PAYPLUS_SANDBOX",
      payerId: "dana",
      payerName: "Dana",
      amountMinor: 1800,
      coverage: [{ orderId: "order-1", lineId: "hummus", quantity: 1, name: "Hummus", guestId: "dana", amountMinor: 1800 }],
    }];
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host?.textContent).toContain("PayPlus card");
    expect(host?.querySelector(".guest-payment-record")?.textContent).toContain("Sandbox PayPlus payment");
    await click("View receipt");
    const receipt = host?.querySelector(".guest-receipt")?.textContent ?? "";
    expect(receipt).toContain("PayPlus card");
    expect(receipt).toContain("Paid by: Dana");
    expect(receipt).toContain("Hummus");
    expect(receipt).toContain("Sandbox PayPlus payment");
    expect(receipt).not.toContain("4242");
    expect(receipt).not.toContain("Demo card");
    expect(checkoutCalls).toHaveLength(0);
  });

  it("treats missing checkout environment as test wording and hides sandbox receipt copy for unknown PayPlus source", async () => {
    const bill: GuestTableBill = {
      currency: "ILS",
      grossItemsMinor: 1800,
      serviceChargeMinor: 0,
      grossTotalMinor: 1800,
      paidMinor: 0,
      outstandingMinor: 1800,
      sharedPayableMinor: 1800,
      checkout: { providerId: "payplus", mode: "hosted" },
      orders: [{
        orderId: "order-1",
        status: "SUBMITTED",
        subtotalMinor: 1800,
        guestId: "dana",
        guestName: "Dana",
        lines: [{ lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [] }],
      }],
      payments: [{
        paymentId: "payplus-unknown",
        method: "PAYPLUS_CARD",
        payerId: "dana",
        payerName: "Dana",
        amountMinor: 1800,
        coverage: [{ orderId: "order-1", lineId: "hummus", quantity: 1, name: "Hummus", guestId: "dana", amountMinor: 1800 }],
      }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      viewerId: () => "dana",
      loadBill: async () => bill,
      payplusCheckout: async () => ({ pending: true }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={visit} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((node) => node.textContent?.includes("Bill"));
    await act(async () => { orderButton?.click(); });
    await click("Pay my share");
    expect(button("Test card payment · PayPlus")).toBeTruthy();
    expect(host?.textContent).not.toContain("Pay by card · PayPlus");
    bill.paidMinor = 1800;
    bill.outstandingMinor = 0;
    bill.sharedPayableMinor = 0;
    bill.orders[0].lines[0].availableQuantity = 0;
    bill.orders[0].lines[0].lock = "paid";
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await click("View receipt");
    const receipt = host?.querySelector(".guest-receipt")?.textContent ?? "";
    expect(receipt).toContain("Sandbox PayPlus payment");
    expect(receipt).toContain("This is not a live charge");
    expect(receipt).not.toContain("PayPlus card payment recorded");
    expect(receipt).not.toContain("4242");
  });

  it("keeps Check, Continue, and Cancel on a reserved PayPlus account after new hosted checkout is hidden", async () => {
    const calls: Array<{ accountId?: string; resumeLink?: boolean; cancelLink?: boolean }> = [];
    const reservedAccount = {
      accountId: "payplus-reserved",
      hosted: true,
      status: "RESERVED",
      participantAuthUid: "dana",
      billAmountMinor: 1800,
      fullSelectionPriceMinor: 1800,
      lines: [{ name: "Hummus", quantity: 1, orderId: "order-1", lineId: "hummus", amountMinor: 1800 }],
    };
    const bill: GuestTableBill = {
      currency: "ILS",
      grossItemsMinor: 1800,
      serviceChargeMinor: 0,
      grossTotalMinor: 1800,
      paidMinor: 0,
      outstandingMinor: 1800,
      sharedPayableMinor: 1800,
      cashEnabled: true,
      checkout: { providerId: "payplus", mode: "hosted", environment: "sandbox" },
      orders: [{
        orderId: "order-1",
        status: "SUBMITTED",
        subtotalMinor: 1800,
        guestId: "dana",
        guestName: "Dana",
        lines: [{ lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 0, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "reserved" }],
      }],
      accounts: [reservedAccount],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      viewerId: () => "dana",
      loadBill: async () => bill,
      requestPayment: async () => undefined,
      payplusCheckout: async (input) => {
        calls.push({ accountId: input.accountId, resumeLink: input.resumeLink, cancelLink: input.cancelLink });
        return { pending: true };
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={visit} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((node) => node.textContent?.includes("Bill"));
    await act(async () => { orderButton?.click(); });
    expect(button("Check payment status · PayPlus")).toBeTruthy();
    expect(button("Continue payment")).toBeTruthy();
    expect(button("Request payment cancellation")).toBeTruthy();
    bill.checkout = { providerId: "none", mode: "none" };
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host?.textContent).toContain("Reserved items");
    expect(button("Check payment status · PayPlus")).toBeTruthy();
    expect(button("Continue payment")).toBeTruthy();
    expect(button("Request payment cancellation")).toBeTruthy();
    expect([...(host?.querySelectorAll("button") ?? [])].some((node) => node.textContent?.includes("PayPlus") && node.textContent?.includes("card"))).toBe(false);
    expect(host?.textContent).not.toContain("Test card payment · PayPlus");
    expect(host?.textContent).not.toContain("Pay by card · PayPlus");
    expect(host?.textContent).not.toContain("Pay the remaining bill");
    const amount = formatMenuPrice(18, "ILS", "en") ?? "";
    expect(button(`Pay remaining balance (${amount})`)).toBeTruthy();
    await click("Check payment status · PayPlus");
    await click("Continue payment");
    await click("Request payment cancellation");
    expect(calls).toEqual([
      { accountId: "payplus-reserved", resumeLink: false, cancelLink: false },
      { accountId: "payplus-reserved", resumeLink: true, cancelLink: false },
      { accountId: "payplus-reserved", resumeLink: false, cancelLink: true },
    ]);
    bill.accounts = [{ ...reservedAccount, cancelPending: true }];
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(button("Check payment status · PayPlus")).toBeTruthy();
    expect([...(host?.querySelectorAll("button") ?? [])].some((node) => node.textContent === "Continue payment")).toBe(false);
    expect([...(host?.querySelectorAll("button") ?? [])].some((node) => node.textContent === "Request payment cancellation")).toBe(false);
    expect(host?.textContent).toContain("Waiting for payment provider to confirm cancellation");
    bill.accounts = [{ ...reservedAccount, participantAuthUid: "other" }];
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect([...(host?.querySelectorAll("button") ?? [])].some((node) => node.textContent === "Check payment status · PayPlus")).toBe(false);
  });

  it("hides reserved PayPlus actions when PayPlus checkout service is unavailable", async () => {
    const bill: GuestTableBill = {
      currency: "ILS",
      grossItemsMinor: 1800,
      serviceChargeMinor: 0,
      grossTotalMinor: 1800,
      paidMinor: 0,
      outstandingMinor: 1800,
      sharedPayableMinor: 1800,
      checkout: { providerId: "none", mode: "none" },
      orders: [{
        orderId: "order-1",
        status: "SUBMITTED",
        subtotalMinor: 1800,
        guestId: "dana",
        guestName: "Dana",
        lines: [{ lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 0, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "reserved" }],
      }],
      accounts: [{
        accountId: "payplus-reserved",
        hosted: true,
        status: "RESERVED",
        participantAuthUid: "dana",
        billAmountMinor: 1800,
        fullSelectionPriceMinor: 1800,
        lines: [{ name: "Hummus", quantity: 1, orderId: "order-1", lineId: "hummus", amountMinor: 1800 }],
      }],
    };
    await renderGuest(<GuestExperience joinedVisit={visit} services={{
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      viewerId: () => "dana",
      loadBill: async () => bill,
    }} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((node) => node.textContent?.includes("Bill"));
    await act(async () => { orderButton?.click(); });
    expect(host?.textContent).toContain("Reserved items");
    expect([...(host?.querySelectorAll("button") ?? [])].some((node) => node.textContent === "Check payment status · PayPlus")).toBe(false);
    expect([...(host?.querySelectorAll("button") ?? [])].some((node) => node.textContent === "Continue payment")).toBe(false);
    expect([...(host?.querySelectorAll("button") ?? [])].some((node) => node.textContent === "Request payment cancellation")).toBe(false);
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
    const others = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Pay for others");
    await act(async () => { others?.click(); });
    const box = host?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    await act(async () => { box?.click(); });
    expect(host?.querySelector("form.guest-card-form")).toBeNull();
    expect(host?.textContent).not.toContain("Demo Card");
    expect([...(host?.querySelectorAll("button") ?? [])].some((button) => button.textContent === "Pay the remaining bill")).toBe(false);
    const amount = formatMenuPrice(18, "ILS", "en") ?? "";
    const openMethod = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === `Pay ${amount}`);
    await act(async () => { openMethod?.click(); });
    expect(host?.querySelector(".guest-pay-method")).not.toBeNull();
    expect(host?.textContent).not.toContain("Demo Card");
    expect(host?.textContent).not.toContain("Tabit");
  });

  it("opens the payment step for the viewer's share and returns to the bill", async () => {
    localStorage.setItem("voice-iot-locale", "he");
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0 }),
      viewerId: () => "dana",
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
          guestId: "dana",
          guestName: "Dana",
          lines: [
            { lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "open" as const },
          ],
        }],
      }),
      requestPayment: async () => undefined,
      completeCheckout: async () => undefined,
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const orderButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("חשבון"));
    await act(async () => { orderButton?.click(); });
    const mine = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "תשלום על החלק שלי");
    await act(async () => { mine?.click(); });
    const step = host?.querySelector(".guest-pay-method");
    expect(step?.textContent).toContain("החלק שלי");
    expect(step?.textContent).toContain("Hummus");
    expect(step?.textContent).toContain("תשלום בכרטיס");
    expect(step?.textContent).toContain("קריאה לרץ למזומן");
    expect(document.documentElement.dir).toBe("rtl");
    const back = [...(step?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "חזרה");
    await act(async () => { back?.click(); });
    expect(host?.querySelector(".guest-pay-method")).toBeNull();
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
    expect(host?.textContent).toContain("Remaining unverified or empty allergen dishes are not proven safe.");
    expect(Object.keys(localStorage).sort()).toEqual(stored);
  });

  it("shows dish allergen tags and unverified notices on the dish sheet before add", async () => {
    const dishes: GuestMenuResult = {
      ...menu,
      items: [
        { ...menu.items[0], id: "item-hummus", name: "Hummus", available: true, allergens: ["sesame"], allergenDataStatus: "VERIFIED" },
        { ...menu.items[0], id: "item-partial", name: "Salad", available: true, allergens: ["gluten"], allergenDataStatus: "PARTIAL" },
        { ...menu.items[0], id: "item-unknown", name: "Soup", available: true, allergenDataStatus: "UNKNOWN" },
      ],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => dishes,
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const open = async (name: string) => {
      await act(async () => { [...(host?.querySelectorAll(".guest-item") ?? [])].find((card) => card.textContent?.includes(name))?.querySelector<HTMLButtonElement>(".guest-item-main")?.click(); });
    };
    await open("Hummus");
    expect(host?.querySelector('[role="dialog"]')?.textContent).toContain("Dish allergens: Sesame");
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-dish-close")?.click(); });
    await open("Salad");
    expect(host?.querySelector('[role="dialog"]')?.textContent).toContain("Allergen list may be incomplete — check with staff");
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-dish-close")?.click(); });
    await open("Soup");
    expect(host?.querySelector('[role="dialog"]')?.textContent).toContain("Allergens not verified — check with staff");
  });

  it("IMP-26 separates the editable draft and locked personal items from the shared bill", async () => {
    const full = { ...menu, items: [{ ...menu.items[0], available: true }] };
    const bill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 5300, grossTotalMinor: 5300, serviceChargeMinor: 0,
      paidMinor: 0, outstandingMinor: 5300, orders: ["ada", "ben"].map((guestId, index) => ({
        guestId, orderId: guestId, status: "SUBMITTED", subtotalMinor: 2650,
        lines: [{ lineId: guestId, name: index ? "Cake" : "Soup", quantity: 1, unitPriceMinor: 2650, modifiers: [] }],
      })),
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: full }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => full,
      ask: async () => { throw Error(); }, viewerId: () => "ada", loadBill: async () => bill,
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", subtotal: 0, items: [],
        unsentCart: [{ lineId: "draft", menuItemId: "item-hidden", quantity: 1, notes: "", modifierOptionIds: [] }] }),
      saveDraftCart: async () => { throw Error("rejected"); },
    }} />);
    await click("Review");
    const review = host!.querySelector("#guest-order")!;
    expect(review.textContent).toContain("My order");
    expect(review.textContent).toContain("Not sent yet");
    expect(review.textContent).toContain("1 × Soup");
    expect(review.textContent).toContain("Sent · Locked");
    expect(review.textContent).toContain("Ask the manager");
    expect(review.querySelector('[data-status="sent"] button')).toBeNull();
    expect(review.textContent).not.toContain("Cake");
    await act(async () => { review.querySelector<HTMLButtonElement>('[aria-label="Increase quantity"]')!.click(); });
    expect(review.textContent).toContain("1 × Hummus");
    expect(review.querySelector('[role="alert"]')?.textContent).toContain(MESSAGES.en.guest.orderFailed);
    await act(async () => { host!.querySelector<HTMLButtonElement>(".guest-order-toggle")!.click(); });
    expect(review.textContent).toContain("Table bill");
    expect(review.textContent).toContain("Cake");
    expect(review.querySelector(".guest-draft")).toBeNull();
  });

  it("IMP-23 searches outside Starters and restores it on clear", async () => {
    const full = { ...menu, categories: [...menu.categories, { id: "dessert", name: "Desserts", sortOrder: 2 }],
      items: [...menu.items, { ...menu.items[0], id: "cake", categoryId: "dessert", name: "Cake", available: true }] };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: full }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => full,
      ask: async () => { throw Error(); },
    }} />);
    const input = host!.querySelector<HTMLInputElement>("#guest-menu-search")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Cake");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host?.textContent).toContain("Cake");
    await click("Clear");
    expect(host?.textContent).toContain("Hummus");
    expect(host?.textContent).not.toContain("Cake");
  });

  it.each([false, true])("IMP-23 counts only unsent items with extras, draft=%s", async draft => {
    const full = { ...menu, items: [{ ...menu.items[0], available: true, modifierGroups: [{
      id: "extras", name: "Extras", required: false, minSelections: 0, maxSelections: 1,
      options: [{ id: "extra", name: "Tahini", priceDelta: 3, available: true }],
    }] }] };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: full }} services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => full,
      ask: async () => { throw Error(); },
      loadOrder: async () => ({ orderId: "sent", status: "SUBMITTED", currency: "ILS", subtotal: 90,
        items: [{ lineId: "old", menuItemId: "item-hidden", name: "Hummus", quantity: 3, unitPrice: 30,
          lineTotal: 90, modifiers: [], participantAuthUid: "ada" }],
        unsentCart: draft ? [{ lineId: "new", menuItemId: "item-hidden", quantity: 2, modifierOptionIds: ["extra"], notes: "" }] : [] }),
      loadBill: async () => ({ currency: "ILS", grossItemsMinor: 9000, grossTotalMinor: 9000, serviceChargeMinor: 0,
        paidMinor: 0, outstandingMinor: 9000, orders: [{ orderId: "sent", status: "SUBMITTED", subtotalMinor: 9000,
          lines: [{ quantity: 3, name: "Hummus", modifiers: [] }] }] }),
    }} />);
    expect(host?.querySelector(".guest-cartbar-summary")?.textContent).toBe(draft
      ? MESSAGES.en.guest.cartSummary(2, formatMenuPrice(70, "ILS", "en")!) : MESSAGES.en.guest.cartEmptyBar);
  });

  it("IMP-13 lists only selected modifiers on the unsent card", async () => {
    const available = { ...menu, items: [{ ...menu.items[0], available: true, modifierGroups: [{
      id: "side", name: "Side", required: true, minSelections: 1, maxSelections: 1,
      options: [
        { id: "one", name: "טחינה", localizedNames: { en: "Tahini" }, priceDelta: 0, available: true },
        { id: "two", name: "Salad", priceDelta: 0, available: true },
      ],
    }] }] };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: available }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => available,
      ask: async () => { throw Error(); },
      loadOrder: async () => ({ orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0,
        unsentCart: [{ lineId: "line", menuItemId: "item-hidden", quantity: 1, notes: "", modifierOptionIds: ["one"] }] }),
    }} />);
    const card = host?.querySelector(".guest-chat-order");
    expect(card?.textContent).toContain("Tahini");
    expect(card?.textContent).not.toContain("Salad");
  });

  it("IMP-13 shows a cancelled drink instead of waiting for timing", async () => {
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); },
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0, grossTotalMinor: 0,
        paidMinor: 0, outstandingMinor: 0, orders: [],
        heldItems: [{ name: "Tea", approvalPending: false, courseCancelled: true }],
      }),
    }} />);
    expect(host?.querySelector(".guest-chat-held")?.textContent).toContain("Tea · cancelled");
    expect(host?.textContent).not.toContain("waiting for timing");
  });

  it("IMP-13 shows Order sent only for the viewer's shared order", async () => {
    const ticket = { orderId: "shared", guestId: "ben", shared: true, status: "SUBMITTED", subtotalMinor: 3200,
      lines: [{ name: "Hummus", quantity: 1, modifiers: [] }] };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, viewerId: () => "ada",
      loadBill: async () => ({
        currency: "ILS", grossItemsMinor: 3200, serviceChargeMinor: 0, grossTotalMinor: 3200,
        paidMinor: 0, outstandingMinor: 3200, orders: [{ ...ticket }],
      }),
    }} />);
    expect(host?.textContent).not.toContain("Order sent");
    ticket.guestId = "ada";
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host?.textContent).toContain("Order sent");
  });

  it("shows an unsent chat allergy hold without guest allergen names", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({
        orderId: null, status: "DRAFT" as const, currency: "ILS", items: [], subtotal: 0,
        unsentCart: [{
          lineId: "line-hummus", menuItemId: "item-hidden", quantity: 1, modifierOptionIds: [], notes: "",
          allergyFlag: true, guestAllergens: ["sesame"], allergyText: "sesame oil",
        }],
      }),
      loadBill: async () => ({
        sharedDraftsEnabled: true, currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0,
        grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, orders: [],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} openChatOnEntry services={services} viewportWidth={390} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const card = host?.querySelector(".guest-chat-order");
    expect(card?.textContent).toContain("Hummus");
    expect(card?.textContent).toContain("Allergy items go to the manager for approval");
    expect(card?.textContent).not.toContain("sesame oil");
    expect(card?.textContent).not.toContain("Sesame");
  });

  it("IMP-25 remembers custom allergies only for the current visit", async () => {
    const services: GuestServices = {
      ensureAnonymous: async () => "existing", join: async () => visit,
      loadMenu: async () => menu, ask: async () => { throw Error(); },
    };
    const open = async () => click("Hide my allergens");
    const input = () => host!.querySelector<HTMLInputElement>(".guest-other-allergy input")!;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={services} viewportWidth={390} />);
    await open();
    expect(host!.querySelectorAll("#guest-allergen-options input[type=checkbox]")).toHaveLength(17);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), "kiwi, mango");
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await open();
    await open();
    expect(input().value).toBe("kiwi, mango");
    expect(host!.textContent).toContain(MESSAGES.en.guest.allergenFilterHint);
    expect(host!.textContent).toContain("Allergens not verified");
    expect(JSON.stringify([sessionStorage, localStorage])).not.toContain("kiwi");
    act(() => root!.unmount());
    host!.remove();
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, session: { ...visit.session, id: "new" }, menu }} services={services} />);
    await open();
    expect(input().value).toBe("");
  });

  it("resets hide-my-allergens when the visit changes", async () => {
    const filtered: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], id: "item-hummus", name: "Hummus", available: true, allergens: ["sesame"], allergenDataStatus: "VERIFIED" }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => filtered,
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Hide my allergens")?.click(); });
    await act(async () => { [...(host?.querySelectorAll("label") ?? [])].find((label) => label.textContent === "Sesame")?.querySelector("input")?.click(); });
    expect(host?.querySelector(".guest-dish-list")?.textContent).not.toContain("Hummus");
    await act(async () => { root?.unmount(); });
    host?.remove();
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, session: { ...visit.session, id: "session-next" } }} services={services} viewportWidth={390} />);
    expect(host?.querySelector(".guest-dish-list")?.textContent).toContain("Hummus");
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

  it("writes every unsent order change into the chat", async () => {
    const stocked: GuestMenuResult = {
      ...menu,
      items: [
        { ...menu.items[0], id: "item-hummus", name: "Hummus", available: true, price: 32, modifierGroups: [] },
      ],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => stocked,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async () => undefined,
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const hummusCard = () => [...(host?.querySelectorAll(".guest-item") ?? [])].find((card) => card.textContent?.includes("Hummus"));
    await act(async () => { hummusCard()?.querySelector<HTMLButtonElement>(".guest-add")?.click(); });
    await act(async () => { hummusCard()?.querySelector<HTMLButtonElement>('button[aria-label="Increase quantity"]')?.click(); });
    await act(async () => { hummusCard()?.querySelector<HTMLButtonElement>('button[aria-label="Decrease quantity"]')?.click(); });
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    const remove = [...(host?.querySelectorAll<HTMLButtonElement>("#guest-order button") ?? [])].find((button) => button.textContent === "Remove");
    await act(async () => { remove?.click(); });
    const chat = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Chat");
    await act(async () => { chat?.click(); });
    const log = host?.querySelector(".guest-log")?.textContent ?? "";
    expect(log).toContain("Hummus was added to your order.");
    expect(log).toContain("Hummus quantity is now 2.");
    expect(log).toContain("Hummus quantity is now 1.");
    expect(log).toContain("Hummus was removed from your order.");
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

  it("closes the dish sheet without adding", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    let added = 0;
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async () => { added += 1; },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    const opener = host?.querySelector<HTMLButtonElement>(".guest-item-main");
    opener?.focus();
    await act(async () => { opener?.click(); });
    expect(document.activeElement).toBe(host?.querySelector('[role="dialog"] h2'));
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-dish-close")?.click(); });
    expect(host?.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
    await act(async () => { opener?.click(); });
    await act(async () => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.activeElement).toBe(opener);
    expect(added).toBe(0);
  });

  it("prices required choices, paid extras, free removals, and blocks a selection past the limit", async () => {
    const priced: GuestMenuResult = {
      ...menu,
      items: [{
        ...menu.items[0],
        available: true,
        price: 118,
        modifierGroups: [
          {
            id: "doneness",
            name: "Doneness",
            required: true,
            minSelections: 1,
            maxSelections: 1,
            options: [
              { id: "mr", name: "Medium rare", priceDelta: 0, available: true },
              { id: "sold", name: "Sold out", priceDelta: 0, available: false },
            ],
          },
          {
            id: "extras",
            name: "Paid extras",
            required: false,
            minSelections: 0,
            maxSelections: 2,
            options: [
              { id: "pepper", name: "Pepper sauce", priceDelta: 8, available: true },
              { id: "mushroom", name: "Mushrooms", priceDelta: 12, available: true },
              { id: "butter", name: "Butter", priceDelta: 6, available: true },
            ],
          },
          {
            id: "remove",
            name: "Remove",
            required: false,
            minSelections: 0,
            maxSelections: 1,
            options: [{ id: "no-salt", name: "No salt", priceDelta: 0, available: true }],
          },
        ],
      }],
    };
    let saved: Array<{ modifierOptionIds: string[]; notes: string; allergyFlag?: boolean; quantity: number }> = [];
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => priced,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async (_id: string, lines: Array<{ modifierOptionIds: string[]; notes: string; allergyFlag?: boolean; quantity: number }>) => {
        saved = lines;
      },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-add")?.click(); });
    const sheet = () => host?.querySelector('[role="dialog"]');
    expect(sheet()?.textContent).toContain("Required · choose 1");
    expect(sheet()?.textContent).toContain("Optional");
    const buttons = () => [...(sheet()?.querySelectorAll("button") ?? [])];
    const sold = buttons().find((button) => button.textContent?.includes("Sold out"));
    expect(sold?.hasAttribute("disabled")).toBe(true);
    await act(async () => { buttons().find((button) => button.textContent?.includes("Pepper sauce"))?.click(); });
    await act(async () => { buttons().find((button) => button.textContent?.includes("Mushrooms"))?.click(); });
    await act(async () => { buttons().find((button) => button.textContent?.includes("Butter"))?.click(); });
    expect(sheet()?.textContent).toContain("You can't choose more options in that group.");
    expect(buttons().find((button) => button.textContent?.includes("Butter"))?.getAttribute("aria-checked")).toBe("false");
    expect(buttons().find((button) => button.textContent?.includes("Pepper sauce"))?.getAttribute("aria-checked")).toBe("true");
    await act(async () => { buttons().find((button) => button.textContent?.includes("No salt"))?.click(); });
    await act(async () => { buttons().find((button) => button.textContent?.includes("Medium rare"))?.click(); });
    const note = sheet()?.querySelector(".guest-dish-note-row > input");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(note, "no salt");
      note?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(sheet()?.textContent).toContain(formatMenuPrice(138, "ILS", "en"));
    const confirm = buttons().find((button) => button.textContent?.startsWith("Add to order"));
    await act(async () => { confirm?.click(); });
    expect(saved[0]).toEqual(expect.objectContaining({
      quantity: 1,
      modifierOptionIds: ["mr", "pepper", "mushroom", "no-salt"],
      notes: "no salt",
      allergyFlag: false,
    }));
  });

  it("updates an existing cart line from the dish sheet and keeps its quantity", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{
        ...menu.items[0],
        available: true,
        modifierGroups: [{
          id: "doneness",
          name: "Doneness",
          required: true,
          minSelections: 1,
          maxSelections: 1,
          options: [
            { id: "mr", name: "Medium rare", priceDelta: 0, available: true },
            { id: "m", name: "Medium", priceDelta: 0, available: true },
          ],
        }],
      }],
    };
    let saved: Array<{ quantity: number; modifierOptionIds: string[]; notes: string; allergyFlag?: boolean }> = [];
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      loadOrder: async () => ({
        orderId: null,
        status: "DRAFT",
        currency: "ILS",
        items: [],
        subtotal: 0,
        unsentCart: [{
          lineId: "line-steak",
          menuItemId: "item-hidden",
          quantity: 2,
          modifierOptionIds: ["mr"],
          notes: "",
          allergyFlag: true,
        }],
      }),
      saveDraftCart: async (_id: string, lines: typeof saved) => { saved = lines; },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: available }} services={services} viewportWidth={390} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const review = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Review");
    await act(async () => { review?.click(); });
    expect(host?.querySelector("#guest-order .guest-allergy-flag")?.getAttribute("aria-pressed")).toBe("true");
    const edit = [...(host?.querySelectorAll<HTMLButtonElement>("#guest-order button") ?? [])].find((button) => button.textContent === "Edit");
    await act(async () => { edit?.click(); });
    const sheet = host?.querySelector('[role="dialog"]');
    expect(sheet?.textContent).toContain("Medium rare");
    const medium = [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Medium") && !button.textContent?.includes("rare"));
    await act(async () => { medium?.click(); });
    const note = sheet?.querySelector(".guest-dish-note-row > input");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(note, "well done side");
      note?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const update = [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Update dish"));
    await act(async () => { update?.click(); });
    expect(saved[0]).toEqual(expect.objectContaining({
      quantity: 2,
      modifierOptionIds: ["m"],
      notes: "well done side",
      allergyFlag: true,
    }));
    const chat = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Chat");
    await act(async () => { chat?.click(); });
    expect(host?.querySelector(".guest-log")?.textContent).toContain("Hummus was updated in your order.");
  });

  it("uses Hebrew RTL and Russian LTR on the dish sheet", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: true, modifierGroups: [] }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async () => undefined,
    } satisfies GuestServices;
    localStorage.setItem("voice-iot-locale", "he");
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-item-main")?.click(); });
    const hebrew = host?.querySelector('[role="dialog"]');
    expect(hebrew?.getAttribute("dir")).toBe("rtl");
    expect(hebrew?.textContent).toContain("שאלו את גאיה");
    expect(hebrew?.textContent).toContain("לשולחן");
    expect(hebrew?.textContent).toContain("סימון אלרגיה למנה זו");
    await act(async () => { hebrew?.querySelector<HTMLButtonElement>('[role="switch"]')?.click(); });
    expect(hebrew?.getAttribute("dir")).toBe("rtl");
    expect(hebrew?.textContent).toContain("גלוטן");
    expect(hebrew?.querySelector("[aria-label='אילו אלרגנים?']")).not.toBeNull();
    await act(async () => { root?.unmount(); });
    localStorage.setItem("voice-iot-locale", "ru");
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-item-main")?.click(); });
    const russian = host?.querySelector('[role="dialog"]');
    expect(russian?.getAttribute("dir")).toBe("ltr");
    expect(russian?.textContent).toContain("Спросить Гайю");
    expect(russian?.textContent).toContain("На стол");
    await act(async () => { russian?.querySelector<HTMLButtonElement>('[role="switch"]')?.click(); });
    expect(russian?.getAttribute("dir")).toBe("ltr");
    expect(russian?.textContent).toContain("Глютен");
    expect(russian?.querySelector("[aria-label='Какие аллергены?']")).not.toBeNull();
  });

  it("keeps personal ordering available when the server cannot persist a shared draft", async () => {
    const available = { ...menu, items: [{ ...menu.items[0], available: true }] };
    const services: GuestServices = {
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => available,
      ask: async () => { throw Error(); }, saveDraftCart: async () => undefined,
      loadBill: async () => ({ sharedDraftsEnabled: false, currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0,
        grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, orders: [] }),
    };
    await renderGuest(<GuestExperience joinedVisit={visit} services={services} />);
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-item-main")?.click(); });
    expect(host?.querySelector(".guest-dish-table")).toBeNull();
    expect(host?.querySelector<HTMLButtonElement>(".guest-dish-submit")?.disabled).toBe(false);
  });

  it("shares even a legacy restricted dish, restores it and submits only after confirmation", async () => {
    let saved: GuestCartLine[] = [];
    let sends = 0;
    const available: GuestMenuResult = {
      ...menu,
      items: [{
        ...menu.items[0],
        ...{ shareable: false, isShareable: false },
        available: true,
        modifierGroups: [{
          id: "doneness",
          name: "Doneness",
          required: true,
          minSelections: 1,
          maxSelections: 1,
          options: [{ id: "mr", name: "Medium rare", priceDelta: 0, available: true }],
        }],
      }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async (_id, lines) => { saved = lines; },
      loadBill: async () => ({ sharedDraftsEnabled: true, currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0,
        grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, orders: [] }),
      loadOrder: async () => ({ orderId: null, currency: "ILS", status: "DRAFT", items: [], subtotal: 0, unsentCart: saved }),
      submitOrder: async () => { sends++; saved = []; return { orderId: "confirmed", grossTotalMinor: 3200 }; },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-item-main")?.click(); });
    const sheet = host?.querySelector('[role="dialog"]');
    await act(async () => { sheet?.querySelector<HTMLButtonElement>('[role="switch"]')?.click(); });
    await act(async () => { [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("For the table"))?.click(); });
    await act(async () => { [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Medium rare"))?.click(); });
    const note = sheet?.querySelector(".guest-dish-note-row > input");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(note, "for the table");
      note?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { [...(sheet?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.startsWith("Add to order"))?.click(); });
    expect(saved[0]).toEqual(expect.objectContaining({
      shared: true,
      notes: "for the table",
      allergyFlag: true,
      modifierOptionIds: ["mr"],
    }));
    expect(saved[0]?.allocationMode).toBeUndefined();
    expect(host?.querySelector(".guest-allocation")?.textContent).toContain("Who shares this dish?");
    expect(host?.querySelector(".guest-allocation")?.getAttribute("role")).toBe("region");
    await act(async () => { host?.querySelectorAll<HTMLInputElement>(".guest-allocation input[type=radio]")[0]?.click(); });
    await act(async () => { [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Save split")?.click(); });
    expect(saved[0]).toEqual(expect.objectContaining({ shared: true, allocationMode: "ALL" }));
    expect(sends).toBe(0);
    await act(async () => { root?.unmount(); });
    host?.remove();
    await renderGuest(<GuestExperience joinedVisit={visit} services={services} viewportWidth={390} />);
    await click("Review");
    expect(host?.querySelector(".guest-draft")?.textContent).toContain("For the table · All guests");
    await click(MESSAGES.en.guest.submitOrder);
    expect(sends).toBe(1);
    expect(host?.querySelector(".guest-draft")).toBeNull();
  });

  it("greys out a dish that is already out of stock and asks Gaia in the chat draft", async () => {
    const available: GuestMenuResult = {
      ...menu,
      items: [{ ...menu.items[0], available: false, modifierGroups: [] }],
    };
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => available,
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={await services.join()} services={services} viewportWidth={390} />);
    await act(async () => { host?.querySelector<HTMLButtonElement>(".guest-item-main")?.click(); });
    const sheet = host?.querySelector('[role="dialog"]');
    expect(sheet?.getAttribute("data-stock")).toBe("out");
    expect(sheet?.textContent).toContain("This dish is out of stock.");
    expect(sheet?.querySelector(".guest-dish-submit")?.hasAttribute("disabled")).toBe(true);
    await act(async () => { sheet?.querySelector<HTMLButtonElement>(".guest-dish-ask")?.click(); });
    expect(host?.querySelector('[role="dialog"]')).toBeNull();
    expect(host?.querySelector<HTMLTextAreaElement>("#guest-question")?.value).toBe("Tell me about Hummus");
  });

  it("keeps allergen filter chips wrapping and readable", async () => {
    localStorage.setItem("voice-iot-locale", "he");
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={services} viewportWidth={320} />);
    const filters = host?.querySelector(".guest-filter-row");
    expect(filters?.textContent).toContain("הסתרת האלרגנים שלי");
    expect(filters?.textContent).toContain("צמחוני / טבעוני");
    await act(async () => { root?.unmount(); });
    localStorage.setItem("voice-iot-locale", "ru");
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={services} viewportWidth={390} />);
    expect(host?.querySelector(".guest-filter-row")?.textContent).toContain("Скрыть мои аллергены");
  });

  it("uses a short high-contrast composer placeholder and hides the voice hint when voice is off", async () => {
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => menu,
      ask: async () => { throw new Error("no"); },
      startVoice: async () => undefined,
      stopVoice: async () => undefined,
      loadBill: async () => ({
        voiceEnabled: false, currency: "ILS", grossItemsMinor: 0, serviceChargeMinor: 0,
        grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0, orders: [],
      }),
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} services={services} viewportWidth={360} />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const chat = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Chat");
    await act(async () => { chat?.click(); });
    expect(host?.querySelector(".guest-chat-mic")).toBeNull();
    expect(host?.querySelector("#guest-question")?.getAttribute("placeholder")).toBe("Write a message");
    expect(host?.querySelector("#guest-question")?.getAttribute("placeholder")).not.toMatch(/hold to talk/i);
  });

  it("restores shared draft fields from the menu order and refreshes availability without dropping the draft", async () => {
    let available = true;
    const stocked = (): GuestMenuResult => ({
      ...menu,
      items: [{ ...menu.items[0], id: "item-hummus", name: "Hummus", available, price: 32 }],
      order: {
        orderId: null, status: "DRAFT", currency: "ILS", items: [], subtotal: 0,
        unsentCart: [{
          lineId: "shared-hummus", menuItemId: "item-hummus", quantity: 1, modifierOptionIds: [], notes: "for the table",
          shared: true, allocationMode: "ALL", allocationParticipantIds: [],
        }],
      },
    });
    const services = {
      ensureAnonymous: async () => "existing" as const,
      join: async () => visit,
      loadMenu: async () => stocked(),
      ask: async () => { throw new Error("no"); },
      saveDraftCart: async () => undefined,
    } satisfies GuestServices;
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu: stocked() }} services={services} viewportWidth={390} />);
    expect(host?.querySelector(".guest-cartbar")?.textContent).toContain("1 item");
    const chat = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Chat");
    await act(async () => { chat?.click(); });
    const input = host?.querySelector<HTMLTextAreaElement>("#guest-question");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(input, "keep this draft");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    available = false;
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(host?.querySelector<HTMLTextAreaElement>("#guest-question")?.value).toBe("keep this draft");
    const menuTab = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Menu");
    await act(async () => { menuTab?.click(); });
    expect(host?.querySelector('.guest-item[data-stock="out"]')?.textContent).toContain("Hummus");
    expect(host?.querySelector(".guest-cartbar")?.textContent).toContain("1 item");
    await click("Review");
    expect(host?.textContent).toContain("For the table");
  });

  it.each(["PAYPLUS_CARD", "DEMO_CARD", "CASH"])("IMP-54 greets the payer and covered guests once per %s payment", async method => {
    const payment = {
      paymentId: "paid", method, amountMinor: 1800, payerId: "ben", payerName: "Ben",
      coverage: [{ orderId: "first", lineId: "soup", name: "Soup", quantity: 1, guestId: "ada", amountMinor: 1800 }],
    };
    const bill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 3600, grossTotalMinor: 3600, serviceChargeMinor: 0,
      paidMinor: 1800, outstandingMinor: 1800, orders: [], payments: [payment],
    };
    const viewer = "ada";
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry services={{
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, viewerId: () => viewer, loadBill: async () => structuredClone(bill),
    }} />);
    const count = () => [...host!.querySelectorAll(".guest-log .is-assistant")]
      .filter(node => node.textContent === guestFlowLabels("en").goodbye).length;
    const refresh = () => act(async () => { window.dispatchEvent(new Event("online")); });
    expect(count()).toBe(1);
    await refresh();
    expect(count()).toBe(1);
    bill.payments = [...bill.payments!, { ...payment, paymentId: "other", payerId: "cara", coverage: [] }];
    await refresh();
    expect(count()).toBe(1);
    bill.payments.push({ ...payment, paymentId: "second", payerId: "ada", coverage: [] });
    await refresh();
    await refresh();
    expect(count()).toBe(2);
  });

  it("IMP-46 keeps distinct notices across refreshes and removes reversed payments", async () => {
    const bill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 3200, grossTotalMinor: 3200, outstandingMinor: 3200, serviceChargeMinor: 0, paidMinor: 0,
      participants: [{ id: "a", displayName: "Ada" }, { id: "b", displayName: "Ben" }, { id: "c", displayName: "Cara" }],
      orders: [{ orderId: "ada", status: "SUBMITTED", subtotalMinor: 3200, guestId: "a", guestName: "Ada",
        lines: [
          { lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, modifiers: [], lock: "open" },
          { lineId: "tea", name: "Tea", quantity: 1, availableQuantity: 1, unitPriceMinor: 900, modifiers: [], lock: "open" },
          { lineId: "cake", name: "Cake", quantity: 1, availableQuantity: 1, unitPriceMinor: 500, modifiers: [], lock: "open" },
        ] }],
      payments: [],
    };
    const services: GuestServices = {
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, viewerId: () => "c", loadBill: async () => structuredClone(bill),
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, displayName: "Cara", menu }} services={services} viewportWidth={390} />);
    const refresh = () => act(async () => { window.dispatchEvent(new Event("online")); });
    const notices = () => [...host!.querySelectorAll('.guest-note[role="status"]')].map(node => node.textContent);
    bill.payments = [
      { paymentId: "one", method: "DEMO_CARD", amountMinor: 1800, payerId: "b", payerName: "Ben",
        coverage: [{ orderId: "ada", lineId: "hummus", name: "Hummus", quantity: 1, guestId: "a", amountMinor: 1800 }] },
      { paymentId: "two", method: "CASH", amountMinor: 900, payerId: null, payerName: null, recordingSource: "STAFF_RECORDED",
        coverage: [{ orderId: "ada", lineId: "tea", name: "Tea", quantity: 1, guestId: "a", amountMinor: 900 }] },
    ];
    bill.paidMinor = 2700;
    bill.outstandingMinor = 500;
    for (const line of bill.orders[0].lines.slice(0, 2)) {
      line.lock = "paid";
      line.availableQuantity = 0;
    }
    await refresh();
    expect(notices()).toEqual([expect.stringMatching(/Ben paid .* covering Ada/), expect.stringMatching(/Staff recorded .* covering Ada/)]);
    bill.payments.push({ paymentId: "three", method: "CASH", amountMinor: 500, payerId: "c", payerName: "Cara", coverage: [] });
    bill.orders[0].lines[2].lock = "paid";
    bill.orders[0].lines[2].availableQuantity = 0;
    bill.paidMinor = 3200;
    bill.outstandingMinor = 0;
    await refresh();
    await refresh();
    expect(notices()).toHaveLength(3);
    expect(notices()[2]).toContain("Cara paid");
    await act(async () => { [...host!.querySelectorAll("button")].find(node => node.textContent?.includes("Bill"))?.click(); });
    const card = [...host!.querySelectorAll(".guest-bill-card")].find(node => node.querySelector("summary")?.textContent?.includes("Ada"))!;
    const summary = card.querySelector("summary")!;
    await act(async () => summary.click());
    const rows = [...card.querySelectorAll(".guest-pay-line")];
    expect(rows[0].textContent).toContain("Ben");
    expect(rows[0].textContent).toContain("Demo Card");
    expect(rows[1].textContent).toContain("Recorded by staff");
    expect(rows[1].textContent).not.toContain("Ben");
    expect(rows[2].textContent).toContain("Payment details unavailable");
    expect(rows[2].textContent).not.toContain("Cara");
    await act(async () => summary.click());
    expect(card.querySelector("details")?.open).toBe(false);
    bill.payments = bill.payments.filter(payment => payment.paymentId !== "two");
    bill.orders[0].lines[1].lock = "open";
    bill.orders[0].lines[1].availableQuantity = 1;
    bill.paidMinor = 2300;
    bill.outstandingMinor = 900;
    await refresh();
    expect(notices()).toHaveLength(2);
    expect(notices().join(" ")).not.toContain("Staff recorded");
  });

  it("shows the same expandable diner cards and notifies every table participant", async () => {
    const bill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 3200, grossTotalMinor: 3200, outstandingMinor: 3200, serviceChargeMinor: 0, paidMinor: 0,
      participants: [{ id: "a", displayName: "Ada" }, { id: "b", displayName: "Ben" }, { id: "c", displayName: "Cara" }],
      orders: [
        { orderId: "ada", status: "SUBMITTED", subtotalMinor: 1800, guestId: "a", guestName: "Ada",
          lines: [{ lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "open" }] },
        { orderId: "ben", status: "SUBMITTED", subtotalMinor: 1400, guestId: "b", guestName: "Ben",
          lines: [{ lineId: "pepsi", name: "Pepsi", quantity: 1, availableQuantity: 1, unitPriceMinor: 1400, extrasMinor: 0, modifiers: [], lock: "waiting_for_runner" }] },
      ],
    };
    const servicesFor = (viewerId: string): GuestServices => ({
      ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
      ask: async () => { throw Error(); }, viewerId: () => viewerId, loadBill: async () => structuredClone(bill),
      loadTableView: async () => ({
        sessionId, tableLabel: "12", currency: "ILS", sharedItems: [],
        course: { course: "main", phase: "open", startersFired: false, mainsReady: false },
        participants: bill.participants!.map((person) => ({ id: person.id, displayName: person.displayName, dishes: [], status: "SENT" })),
      }),
    });
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, displayName: "Cara", menu }} services={servicesFor("c")} viewportWidth={390} />);
    await act(async () => { [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"))?.click(); });
    const cards = [...(host?.querySelectorAll(".guest-bill-card") ?? [])];
    expect(cards).toHaveLength(3);
    expect(host?.textContent).toContain("Amounts include 18% VAT.");
    const ada = cards.find((card) => card.textContent?.includes("Ada"));
    expect(ada?.querySelector("summary")?.textContent).toContain("Ada");
    expect(ada?.querySelector("summary")?.textContent).toContain("Open");
    expect(ada?.querySelector("details")?.open).toBe(false);
    await act(async () => { ada?.querySelector("summary")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(ada?.querySelector("details")?.open).toBe(true);
    expect(ada?.textContent).toContain("1 × Hummus");
    expect(host?.textContent).toContain("Waiting for runner");

    bill.paidMinor = 1800;
    bill.outstandingMinor = 1400;
    bill.orders[0].lines[0] = { ...bill.orders[0].lines[0], availableQuantity: 0, lock: "paid" };
    bill.payments = [{
      paymentId: "pay-ada", method: "DEMO_CARD", amountMinor: 1800, payerId: "b", payerName: "Ben",
      coverage: [{ orderId: "ada", lineId: "hummus", name: "Hummus", quantity: 1, guestId: "a", guestName: "Ada", amountMinor: 1800 }],
    }];
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host?.textContent).toContain("Ben paid");
    expect(host?.textContent).toContain("covering Ada");
    expect(host?.textContent).toContain("Paid by");
    expect(host?.textContent).toContain("Demo Card");
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect([...host?.querySelectorAll('[role="status"]') ?? []].filter((node) => node.textContent?.includes("Ben paid"))).toHaveLength(1);

    act(() => { root?.unmount(); });
    host?.remove();
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, displayName: "Ada", menu }} services={servicesFor("a")} viewportWidth={390} />);
    await act(async () => { [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"))?.click(); });
    expect(host?.querySelectorAll(".guest-bill-card")).toHaveLength(3);
    expect(host?.textContent).toContain("Ada");
    expect(host?.textContent).toContain("Ben");
    expect(host?.textContent).toContain("Cara");
    expect(host?.textContent).toContain("Paid by");
  });

  it("does not notify a participant from another table", async () => {
    const otherBill: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 900, grossTotalMinor: 900, outstandingMinor: 900, serviceChargeMinor: 0, paidMinor: 0,
      participants: [{ id: "z", displayName: "Zoe" }],
      orders: [{ orderId: "two", status: "SUBMITTED", subtotalMinor: 900, guestId: "z", guestName: "Zoe",
        lines: [{ lineId: "tea", name: "Tea", quantity: 1, availableQuantity: 1, unitPriceMinor: 900, extrasMinor: 0, modifiers: [], lock: "open" }] }],
    };
    const services: GuestServices = {
      ensureAnonymous: async () => undefined, join: async () => ({ ...visit, session: { ...visit.session, id: "session-other", tableLabel: "7" } }),
      loadMenu: async () => menu, ask: async () => { throw Error(); }, viewerId: () => "z",
      loadBill: async (id) => {
        expect(id).toBe("session-other");
        return structuredClone(otherBill);
      },
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, displayName: "Zoe", session: { ...visit.session, id: "session-other", tableLabel: "7" }, menu }} services={services} viewportWidth={390} />);
    await act(async () => { [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"))?.click(); });
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host?.textContent).toContain("Zoe");
    expect(host?.textContent).toContain("Tea");
    expect(host?.textContent).not.toContain("Ben paid");
    expect(host?.textContent).not.toContain("covering Ada");
    expect(host?.textContent).not.toContain("Hummus");
  });

  it("does not keep another table or previous session bill on screen", async () => {
    const first: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 1800, grossTotalMinor: 1800, outstandingMinor: 1800, serviceChargeMinor: 0, paidMinor: 0,
      participants: [{ id: "a", displayName: "Ada" }],
      orders: [{ orderId: "one", status: "SUBMITTED", subtotalMinor: 1800, guestId: "a", guestName: "Ada",
        lines: [{ lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "open" }] }],
      payments: [{ paymentId: "old-pay", method: "CASH", amountMinor: 1800, payerId: "a", payerName: "Ada",
        coverage: [{ orderId: "one", lineId: "hummus", name: "Hummus", quantity: 1, guestId: "a", guestName: "Ada", amountMinor: 1800 }] }],
    };
    const second: GuestTableBill = {
      currency: "ILS", grossItemsMinor: 900, grossTotalMinor: 900, outstandingMinor: 900, serviceChargeMinor: 0, paidMinor: 0,
      participants: [{ id: "z", displayName: "Zoe" }],
      orders: [{ orderId: "two", status: "SUBMITTED", subtotalMinor: 900, guestId: "z", guestName: "Zoe",
        lines: [{ lineId: "tea", name: "Tea", quantity: 1, availableQuantity: 1, unitPriceMinor: 900, extrasMinor: 0, modifiers: [], lock: "open" }] }],
    };
    let current = first;
    let session = "session-a";
    const services: GuestServices = {
      ensureAnonymous: async () => undefined,
      join: async () => ({ ...visit, session: { ...visit.session, id: session } }),
      loadMenu: async () => menu, ask: async () => { throw Error(); }, viewerId: () => "a",
      loadBill: async (id) => {
        expect(id).toBe(session);
        return structuredClone(current);
      },
    };
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, session: { ...visit.session, id: "session-a" }, menu }} services={services} viewportWidth={390} />);
    await act(async () => { [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"))?.click(); });
    expect(host?.textContent).toContain("Ada");
    expect(host?.textContent).toContain("Hummus");
    current = second;
    session = "session-b";
    act(() => { root?.unmount(); });
    host?.remove();
    await renderGuest(<GuestExperience joinedVisit={{ ...visit, session: { ...visit.session, id: "session-b" }, menu }} services={services} viewportWidth={390} />);
    await act(async () => { [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Bill"))?.click(); });
    expect(host?.textContent).toContain("Zoe");
    expect(host?.textContent).toContain("Tea");
    expect(host?.textContent).not.toContain("Hummus");
    expect(host?.textContent).not.toContain("Ada paid");
  });
});
