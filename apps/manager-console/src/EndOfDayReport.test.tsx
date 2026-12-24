import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EndOfDayReport } from "./EndOfDayReport";

const { read, save } = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_: unknown, name: string) => name === "getEndOfDayReport" ? read : save,
}));

const data = {
  date: "2026-11-24", shift: "ALL", timeZone: "Asia/Jerusalem", availableShifts: ["ALL", "DINNER"],
  salesMinor: 3200, vatMinor: 488, cashMinor: 3200, gaiaMinor: 0, payplusMinor: 0, historicalCardMinor: 0,
  guestCount: 1, tableCount: 1, averagePerGuestMinor: 3200,
  expectedCashMinor: 3200, varianceMinor: null, countedMinor: null, dishes: [], cashCount: null,
  adjustments: [
    { kind: "VOID", managerName: "Noa", reason: "Wrong dish", amountMinor: -250, atMs: 0, subject: "Soup" },
    { kind: "COMP", managerName: "Noa", reason: "Guest complaint", amountMinor: -800, atMs: 0, subject: "Tea" },
    { kind: "SEAT", managerName: "Noa", reason: "Left", amountMinor: -2200, atMs: 0, subject: "Dana" },
  ],
};

it("shows historical card sales without PayPlus when only terminal receipts exist", async () => {
  read.mockResolvedValue({
    data: {
      ...data,
      salesMinor: 2500,
      cashMinor: 2000,
      gaiaMinor: 500,
      payplusMinor: 0,
      historicalCardMinor: 500,
    },
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<EndOfDayReport restaurantId="r" branchId="b" locale="en" />));
    expect(host.textContent).toContain("Historical card sales");
    expect(host.textContent).not.toContain("PayPlus card sales");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

it("shows PayPlus separately when live PayPlus sales exist", async () => {
  read.mockResolvedValue({
    data: {
      ...data,
      salesMinor: 3100,
      cashMinor: 2000,
      gaiaMinor: 1100,
      payplusMinor: 1100,
      historicalCardMinor: 0,
    },
  });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<EndOfDayReport restaurantId="r" branchId="b" locale="en" />));
    expect(host.textContent).toContain("PayPlus card sales");
    expect(host.textContent).not.toContain("Historical card sales");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

it.each(["en", "ru", "he", "ar"])("shows the operating date and retains failed counts in %s", async (locale) => {
  read.mockResolvedValue({ data });
  save.mockRejectedValueOnce(new Error("Disconnected"));
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<EndOfDayReport restaurantId="r" branchId="b" locale={locale} />));
    expect(host.querySelector("section")?.dir).toBe(locale === "he" || locale === "ar" ? "rtl" : "ltr");
    expect(host.querySelector<HTMLInputElement>("[type=date]")?.value).toBe(data.date);
    expect(host.querySelector<HTMLOptionElement>("[value=MORNING]")?.disabled).toBe(true);
    expect(host.querySelector("details")?.textContent).toContain("Wrong dish");
    expect(host.querySelector("details")?.textContent).toContain("Guest complaint");
    expect(host.querySelector("details")?.textContent).toContain("Dana");
    expect(host.textContent).not.toMatch(/terminal|tabit|refund|demo card/i);
    const inputs = host.querySelectorAll<HTMLInputElement>("form input");
    const button = host.querySelector<HTMLButtonElement>("form button")!;
    expect(button.disabled).toBe(true);
    const change = async (index: number, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(inputs[index], value);
      await act(async () => { inputs[index].dispatchEvent(new Event("input", { bubbles: true })); });
    };
    await change(0, "1.999");
    expect(button.disabled).toBe(true);
    await change(0, "0,00");
    await change(1, "short");
    await act(async () => button.click());
    expect(save).toHaveBeenCalledWith({ restaurantId: "r", branchId: "b", date: data.date, shift: "ALL", countedMinor: 0, note: "short" });
    expect(host.querySelector("[role=alert]")).toBeTruthy();
    expect(inputs[0].value).toBe("0,00");
    expect(inputs[1].value).toBe("short");
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});
