import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { updateRestaurantProfile, type RestaurantProfile } from "@voice-iot-waiter/firebase-data";
import { AdminSettings } from "./AdminSettings";

const capabilities = vi.hoisted(() => ({ demoCheckout: false, payplusCheckout: false }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => async () => ({ data: capabilities }) }));
vi.mock("./firebase", () => ({ getDb: () => ({}), getFirebaseFunctions: () => ({}) }));
vi.mock("@voice-iot-waiter/firebase-data", async (importActual) => ({
  ...await importActual<typeof import("@voice-iot-waiter/firebase-data")>(),
  updateRestaurantProfile: vi.fn(),
}));

describe("active restaurant settings", () => {
  it.each(["he", "en", "ru", "ar"])("never shows or writes retired controls in %s", async (locale) => {
    capabilities.demoCheckout = locale === "en";
    capabilities.payplusCheckout = false;
    const restaurant = {
      id: "restaurant-a", name: "Port", supportedLanguages: ["he"], defaultLanguage: "he",
      restaurantInfo: {}, serviceButtons: {}, approvalReminderMinutes: 3, cashPaymentsEnabled: true,
      guestMemoryEnabled: true, autoOpenOnScan: true, paymentProviderId: "demo",
      storeTranscripts: true, transcriptRetentionDays: 30,
    } as unknown as RestaurantProfile;
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<AdminSettings restaurant={restaurant} locale={locale} dir={locale === "he" || locale === "ar" ? "rtl" : "ltr"} />);
      });
      expect(host.querySelector('[name="memory"], [name="autoOpen"]')).toBeNull();
      const water = host.querySelector<HTMLSelectElement>('[name="route-WATER"]')!;
      expect(water.value).toBe("RUNNERS");
      water.value = "BAR";
      expect(Boolean(host.querySelector('[name="gaiaPayments"]'))).toBe(capabilities.demoCheckout);
      expect(host.querySelector('[name="payplus"]')).toBeNull();
      await act(async () => {
        host.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      const patch = vi.mocked(updateRestaurantProfile).mock.lastCall?.[2];
      expect(host.querySelector('[name="storeTranscripts"]')).not.toBeNull();
      expect(host.querySelector('[name="retention"]')).not.toBeNull();
      expect(patch).toMatchObject({ name: "Port", cashPaymentsEnabled: true, storeTranscripts: true, transcriptRetentionDays: 30 });
      expect(patch?.serviceRoutes).toMatchObject({ WATER: "BAR", NAPKINS: "RUNNERS" });
      expect(patch).not.toHaveProperty("guestMemoryEnabled");
      expect(patch).not.toHaveProperty("autoOpenOnScan");
      expect(patch).not.toHaveProperty("payplusPaymentsEnabled");
      if (capabilities.demoCheckout) expect(patch?.paymentProviderId).toBe("demo");
      else expect(patch).not.toHaveProperty("paymentProviderId");
    } finally {
      act(() => root.unmount());
    }
  });

  it("shows Arabic settings chrome instead of English request-button codes", async () => {
    capabilities.demoCheckout = false;
    capabilities.payplusCheckout = false;
    const restaurant = {
      id: "restaurant-a", name: "Port", supportedLanguages: ["he"], defaultLanguage: "he",
      restaurantInfo: {}, serviceButtons: {}, approvalReminderMinutes: 3, cashPaymentsEnabled: true,
      guestMemoryEnabled: true, autoOpenOnScan: true, paymentProviderId: "demo",
      storeTranscripts: true, transcriptRetentionDays: 30,
    } as unknown as RestaurantProfile;
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<AdminSettings restaurant={restaurant} locale="ar" dir="rtl" />);
      });
      expect(host.textContent).toContain("الإعدادات");
      expect(host.textContent).toContain("أزرار طلبات الضيف");
      expect(host.textContent).not.toContain("Settings");
      expect(host.textContent).not.toContain("WATER");
      expect(host.textContent).not.toContain("NAPKINS");
      expect(host.querySelector('[name="payplus"]')).toBeNull();
    } finally {
      act(() => root.unmount());
    }
  });

  it.each([
    ["en", "PayPlus card"],
    ["he", "אשראי PayPlus"],
    ["ru", "Карта PayPlus"],
    ["ar", "بطاقة PayPlus"],
  ] as const)("lets the owner enable PayPlus in %s when the environment allows it", async (locale, label) => {
    capabilities.demoCheckout = false;
    capabilities.payplusCheckout = true;
    const restaurant = {
      id: "restaurant-a", name: "Port", supportedLanguages: ["he"], defaultLanguage: "he",
      restaurantInfo: {}, serviceButtons: {}, approvalReminderMinutes: 3, cashPaymentsEnabled: true,
      guestMemoryEnabled: true, autoOpenOnScan: true, paymentProviderId: "none",
      storeTranscripts: true, transcriptRetentionDays: 30,
    } as unknown as RestaurantProfile;
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<AdminSettings restaurant={restaurant} locale={locale} dir={locale === "he" || locale === "ar" ? "rtl" : "ltr"} />);
      });
      const payplus = host.querySelector<HTMLInputElement>('[name="payplus"]');
      const cash = host.querySelector<HTMLInputElement>('[name="cash"]');
      expect(payplus).not.toBeNull();
      expect(payplus?.checked).toBe(false);
      expect(cash?.checked).toBe(true);
      expect(host.textContent).toContain(label);
      payplus!.checked = true;
      await act(async () => {
        host.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      const patch = vi.mocked(updateRestaurantProfile).mock.lastCall?.[2];
      expect(patch).toMatchObject({ cashPaymentsEnabled: true, payplusPaymentsEnabled: true });
    } finally {
      act(() => root.unmount());
    }
  });

  it("keeps an explicit PayPlus off value unchecked", async () => {
    capabilities.demoCheckout = false;
    capabilities.payplusCheckout = true;
    const restaurant = {
      id: "restaurant-a", name: "Port", supportedLanguages: ["he"], defaultLanguage: "he",
      restaurantInfo: {}, serviceButtons: {}, approvalReminderMinutes: 3, cashPaymentsEnabled: false,
      payplusPaymentsEnabled: false, paymentProviderId: "none",
      storeTranscripts: true, transcriptRetentionDays: 30,
    } as unknown as RestaurantProfile;
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<AdminSettings restaurant={restaurant} locale="en" dir="ltr" />);
      });
      expect(host.querySelector<HTMLInputElement>('[name="payplus"]')?.checked).toBe(false);
      expect(host.querySelector<HTMLInputElement>('[name="cash"]')?.checked).toBe(false);
    } finally {
      act(() => root.unmount());
    }
  });
});
