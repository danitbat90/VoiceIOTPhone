import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { GuestServiceRequestRow, GuestServices } from "./entryFlow";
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
    const cancelled: string[] = [];
    let publish: (rows: GuestServiceRequestRow[]) => void = () => undefined;
    const services = {
      requestService: async (_sessionId: string, kind: string, note?: string) => { sent.push(note ? `${kind}:${note}` : kind); },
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
    await renderGuest(<GuestServiceScreen sessionId="session-1" services={services} t={t} onBack={() => undefined} />);
    expect(host?.textContent).toContain("How can we help?");
    expect(host?.textContent).toContain("Cutlery");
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
    expect(sent).toEqual(["CUTLERY", "MISSING_ITEM:Wi-Fi"]);
    const mine = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("My requests"));
    await act(async () => { mine?.click(); });
    expect(host?.textContent).toContain("Sent");
    expect(host?.textContent).toContain("Done");
    expect(host?.textContent).toContain("2 min ago");
    const cancel = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Cancel");
    await act(async () => { cancel?.click(); });
    expect(cancelled).toEqual(["WATER"]);
    await act(async () => { publish([]); });
    expect(host?.textContent).not.toContain("Cancel");
  });
});
