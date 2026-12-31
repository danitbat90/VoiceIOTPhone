import { I18nProvider, MESSAGES, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GuestJoinResult, GuestMenuResult, GuestServices } from "./entryFlow";
import { GuestExperience } from "./GuestExperience";

const visit: GuestJoinResult = {
  session: { id: "s1", tableLabel: "12", restaurantName: "Harbor House", branchName: "Port Branch", status: "OPEN" },
};
const menu: GuestMenuResult = {
  restaurantName: "Harbor House", branchName: "Port Branch", tableLabel: "12", currency: "ILS", empty: true,
  categories: [], items: [], messages: [],
};
const answer = (reply: string) => ({
  reply, groundingStatus: "GROUNDED", menuInformationUnavailable: false, orderingUnavailable: false,
  assistantUnavailable: false, sessionClosed: false,
});

describe("IMP-16 guest chat voice UI", () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    sessionStorage.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  async function render(locale: keyof typeof MESSAGES, services: Partial<GuestServices>) {
    localStorage.setItem("voice-iot-locale", locale);
    await act(async () => {
      root.render(<I18nProvider><ThemeProvider>
        <GuestExperience joinedVisit={{ ...visit, menu }} openChatOnEntry viewportWidth={390} services={{
          ensureAnonymous: async () => undefined, join: async () => visit, loadMenu: async () => menu,
          ask: async () => answer("Written reply."), ...services,
        }} />
      </ThemeProvider></I18nProvider>);
    });
  }

  const mic = () => host.querySelector<HTMLButtonElement>(".guest-chat-mic")!;
  const hold = () => act(async () => { mic().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true })); });

  async function send(text: string) {
    const input = host.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input.form?.requestSubmit(); });
  }

  it.each(["text", "voice"])("IMP-40 routes a complaint once on %s and skips disabled service", async channel => {
    const requestComplaint = vi.fn<NonNullable<GuestServices["requestComplaint"]>>(async () => ({ requestId: "complaint" }));
    const requestService = vi.fn(async () => undefined);
    let handlers: import("./entryFlow").GuestVoiceHandlers = {};
    await render("en", {
      startVoice: async (_, __, next) => { handlers = next; },
      requestComplaint, requestService,
      loadBill: async () => ({ currency: "ILS", grossItemsMinor: 0, grossTotalMinor: 0, serviceChargeMinor: 0,
        paidMinor: 0, outstandingMinor: 0, orders: [], serviceButtons: { NAPKINS: false } }),
    });
    const text = "It's really noisy here";
    if (channel === "voice") {
      await hold();
      await act(async () => {
        handlers.onGuestTranscript?.(text, false, "turn-1");
        expect(requestComplaint).not.toHaveBeenCalled();
        handlers.onGuestTranscript?.(text, true, "turn-1");
        handlers.onGuestTranscript?.(text, true, "turn-1");
      });
    } else await send(text);
    expect(requestComplaint).toHaveBeenCalledTimes(1);
    expect(requestComplaint).toHaveBeenCalledWith("s1", { kind: "OTHER", note: text, remakeRequested: false }, expect.any(String));
    expect(host.textContent).toContain("I've notified the staff and shift manager");
    await send("Please help. ".repeat(25) + text);
    const note = requestComplaint.mock.calls[1][1].note;
    expect(note.length).toBeLessThanOrEqual(240);
    expect(note).toContain(text);
    await send("Could you bring us more napkins?");
    expect(requestService).not.toHaveBeenCalled();
    expect(host.textContent).toContain("This request is not available");
  });

  for (const locale of ["en", "he", "ru", "ar", "es", "fr"] as const) {
    it(`IMP-16 C4 shows the localized unavailable message when AI is disabled (${locale})`, async () => {
      let refuse!: () => void;
      const startVoice = vi.fn(() => new Promise<void>((_, reject) => {
        refuse = () => reject(new Error("AI_DISABLED: The assistant is disabled for this restaurant."));
      }));
      await render(locale, { startVoice, stopVoice: async () => undefined });
      await hold();
      expect(startVoice).toHaveBeenCalledTimes(1);
      expect(mic().getAttribute("aria-pressed")).toBe("true");
      await act(async () => { refuse(); });
      expect(mic().getAttribute("aria-pressed")).toBe("false");
      expect(host.querySelector('[role="alert"]')?.textContent).toBe(MESSAGES[locale].guest.assistantUnavailable);
      expect(host.textContent).not.toContain("AI_DISABLED");
      // The start lock is released, so another attempt reaches the service.
      await hold();
      expect(startVoice).toHaveBeenCalledTimes(2);
    });
  }

  it("allows typing and another hold after microphone denial", async () => {
    const startVoice = vi.fn(async () => { throw new DOMException("Denied", "NotAllowedError"); });
    await render("he", { startVoice });
    await hold();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(MESSAGES.he.guest.voiceFailed);
    await send("מרק");
    expect(host.textContent).toContain("Written reply.");
    await hold();
    expect(startVoice).toHaveBeenCalledTimes(2);
  });

  it("IMP-16 C5 keeps the ordinary message for other voice failures", async () => {
    await render("en", { startVoice: async () => { throw new Error("Microphone is unavailable."); }, stopVoice: async () => undefined });
    await hold();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(MESSAGES.en.guest.voiceFailed);
    expect(mic().getAttribute("aria-pressed")).toBe("false");
  });

  it("IMP-16 A6 keeps the written reply when speech fails", async () => {
    const speakReply = vi.fn(async () => { throw new Error("tts down"); });
    await render("en", { speakReply });
    await send("Do you have soup?");
    expect(speakReply).toHaveBeenCalledWith("s1");
    expect(host.textContent).toContain("Written reply.");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(MESSAGES.en.guest.voiceFailed);
  });

  it("IMP-17 F8 sends order status questions to the assistant and shows the summary", async () => {
    const summary = "Here is where your order stands:\n• Soup × 1 — ready";
    const ask = vi.fn(async () => answer(summary));
    await render("en", { ask, requestService: async () => undefined });
    const phrases = ["Where is my order?", "What did I order?", "איפה ההזמנה שלי?", "Где мой заказ?", "أين طلبي؟", "¿Dónde está mi pedido?", "Où est ma commande ?"];
    for (const phrase of phrases) {
      await send(phrase);
      expect(ask).toHaveBeenLastCalledWith("s1", phrase, "en", undefined, expect.any(String));
    }
    expect(host.textContent).toContain("Soup × 1 — ready");
  });
});
