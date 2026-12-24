import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { GuestComplaintInput, GuestServiceRequestRow, GuestServices, GuestTableBill } from "./entryFlow";
import { GuestServiceScreen } from "./GuestServiceScreen";

let host: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => { root?.unmount(); });
  host?.remove();
  host = null;
  root = null;
});

async function renderGuest(node: ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root?.render(<I18nProvider><ThemeProvider>{node}</ThemeProvider></I18nProvider>);
  });
}

describe("guest service screen", () => {
  it("sends a request and lists what is waiting or done", async () => {
    const sent: string[] = [];
    const complaints: GuestComplaintInput[] = [];
    const cancelled: string[] = [];
    let publish: (rows: GuestServiceRequestRow[]) => void = () => undefined;
    const services = {
      requestService: async (_sessionId: string, kind: string, note?: string) => { sent.push(note ? `${kind}:${note}` : kind); },
      requestComplaint: async (_sessionId: string, input: GuestComplaintInput) => { complaints.push(input); },
      cancelService: async (_sessionId: string, kind: string) => { cancelled.push(kind); },
      subscribeServiceRequests: (_sessionId: string, onRows: (rows: GuestServiceRequestRow[]) => void) => {
        publish = onRows;
        onRows([
          { kind: "WATER", status: "PENDING", requestedAtMs: Date.now() - 2 * 60000 },
          { kind: "NAPKINS", status: "COMPLETED", requestedAtMs: Date.now() - 9 * 60000 },
        ]);
        return () => undefined;
      },
    } as unknown as GuestServices;
    const t = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(<GuestServiceScreen sessionId="session-1" services={services} t={t} locale="en" onBack={() => undefined} />);
    expect(host?.textContent).toContain("How can we help?");
    expect(host?.textContent).toContain("Cutlery");
    expect(host?.textContent).toContain("Sent");
    expect(host?.textContent).toContain("My requests (2)");
    expect(host?.textContent).toContain("High chair");
    expect(host?.textContent).toContain("Water");
    const cutlery = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Cutlery");
    await act(async () => { cutlery?.click(); });
    expect(sent).toEqual(["CUTLERY"]);
    const missing = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Missing item"));
    await act(async () => { missing?.click(); });
    const note = host?.querySelector<HTMLTextAreaElement>("#guest-service-note");
    await act(async () => {
      if (note) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(note, "Wi-Fi");
        note.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    const sendNote = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Send request");
    await act(async () => { sendNote?.click(); });
    expect(sent).toEqual(["CUTLERY"]);
    expect(complaints).toEqual([{ kind: "MISSING_ITEM", note: "Wi-Fi", remakeRequested: false }]);
    expect(host?.textContent).toContain("Sent");
    expect(host?.textContent).toContain("Done");
    expect(host?.textContent).toContain("2 min ago");
    const cancel = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Cancel");
    await act(async () => { cancel?.click(); });
    expect(cancelled).toEqual(["WATER"]);
    await act(async () => { publish([]); });
    expect(host?.textContent).not.toContain("Cancel");
    expect(host?.textContent).toContain("You have no requests yet.");
  });

  it("opens chat from Something else without creating a request", async () => {
    const sent: string[] = [];
    let opened = false;
    let back = false;
    const services = {
      requestService: async (_sessionId: string, kind: string) => { sent.push(kind); },
      subscribeServiceRequests: () => () => undefined,
    } as unknown as GuestServices;
    const t = (await import("@voice-iot-waiter/i18n")).MESSAGES.he;
    await renderGuest(
      <div dir="rtl">
        <GuestServiceScreen
          sessionId="session-1"
          services={services}
          t={t}
          locale="he"
          onBack={() => { back = true; }}
          onOpenChat={() => { opened = true; }}
        />
      </div>,
    );
    const elseButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "משהו אחר");
    await act(async () => { elseButton?.click(); });
    expect(opened).toBe(true);
    expect(sent).toEqual([]);
    const backButton = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "חזרה");
    await act(async () => { backButton?.click(); });
    expect(back).toBe(true);
    expect(host?.querySelector(".guest-service")?.closest("[dir]")?.getAttribute("dir")).toBe("rtl");
  });

  it("shows a failure and does not list a request that the server rejected", async () => {
    const services = {
      requestService: async () => { throw new Error("nope"); },
      subscribeServiceRequests: (_sessionId: string, onRows: (rows: GuestServiceRequestRow[]) => void) => {
        onRows([]);
        return () => undefined;
      },
    } as unknown as GuestServices;
    const t = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(<GuestServiceScreen sessionId="session-1" services={services} t={t} locale="en" onBack={() => undefined} />);
    const water = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Water");
    await act(async () => { water?.click(); });
    expect(host?.querySelector("[role='alert']")?.textContent).toContain("Could not send your request");
    expect(host?.textContent).not.toContain("Sent");
  });

  it("sends return and missing reports as complaints and requires a bill dish for a remake", async () => {
    const sent: string[] = [];
    const complaints: GuestComplaintInput[] = [];
    const bill = {
      currency: "ILS",
      grossItemsMinor: 6400,
      grossTotalMinor: 6400,
      serviceChargeMinor: 0,
      outstandingMinor: 6400,
      paidMinor: 0,
      orders: [{
        orderId: "order-1",
        status: "SUBMITTED",
        subtotalMinor: 6400,
        lines: [
          { lineId: "line-salmon", name: "Salmon", quantity: 1, modifiers: [] },
          { lineId: "line-hummus", name: "Hummus", quantity: 2, modifiers: [] },
        ],
      }],
    } as GuestTableBill;
    const services = {
      requestService: async (_sessionId: string, kind: string) => { sent.push(kind); },
      requestComplaint: async (_sessionId: string, input: GuestComplaintInput) => { complaints.push(input); },
      subscribeServiceRequests: () => () => undefined,
    } as unknown as GuestServices;
    const t = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(<GuestServiceScreen sessionId="session-1" services={services} t={t} locale="en" bill={bill} onBack={() => undefined} />);
    const returned = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("Return the dish"));
    await act(async () => { returned?.click(); });
    expect(host?.textContent).toContain("Ask for a remake");
    const note = host?.querySelector<HTMLTextAreaElement>("#guest-service-note");
    await act(async () => {
      if (note) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(note, "cold");
        note.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    const remake = host?.querySelector<HTMLInputElement>(".guest-service-remake input");
    await act(async () => { remake?.click(); });
    const sendButton = () => [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Send request");
    expect(sendButton()?.disabled).toBe(true);
    const salmon = [...(host?.querySelectorAll("label") ?? [])].find((label) => label.textContent?.includes("Salmon"));
    await act(async () => { salmon?.querySelector("input")?.click(); });
    expect(sendButton()?.disabled).toBe(false);
    await act(async () => { sendButton()?.click(); });
    expect(sent).toEqual([]);
    expect(complaints).toEqual([{
      kind: "RETURN_DISH",
      note: "cold",
      remakeRequested: true,
      orderId: "order-1",
      lineId: "line-salmon",
    }]);
  });

  it("reuses the same service retry key after the screen remounts", async () => {
    sessionStorage.clear();
    const keys: string[] = [];
    const services = {
      requestService: async (_sessionId: string, _kind: string, _note?: string, idempotencyKey?: string) => {
        keys.push(idempotencyKey ?? "");
        throw new Error("nope");
      },
      subscribeServiceRequests: (_sessionId: string, onRows: (rows: GuestServiceRequestRow[]) => void) => {
        onRows([]);
        return () => undefined;
      },
    } as unknown as GuestServices;
    const t = (await import("@voice-iot-waiter/i18n")).MESSAGES.en;
    await renderGuest(<GuestServiceScreen sessionId="session-1" services={services} t={t} locale="en" onBack={() => undefined} />);
    const water = () => [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Water");
    await act(async () => { water()?.click(); });
    act(() => { root?.unmount(); });
    host?.remove();
    host = null;
    root = null;
    await renderGuest(<GuestServiceScreen sessionId="session-1" services={services} t={t} locale="en" onBack={() => undefined} />);
    await act(async () => { water()?.click(); });
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    sessionStorage.clear();
  });
});
