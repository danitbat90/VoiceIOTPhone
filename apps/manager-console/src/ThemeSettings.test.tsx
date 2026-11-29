import type { RestaurantProfile } from "@voice-iot-waiter/firebase-data";
import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeSettings } from "./ThemeSettings";

const mocks = vi.hoisted(() => ({
  updateRestaurantProfile: vi.fn(async () => undefined),
}));

vi.mock("./firebase", () => ({
  getDb: () => ({}),
}));

vi.mock("@voice-iot-waiter/firebase-data", async () => {
  const actual = await vi.importActual<typeof import("@voice-iot-waiter/firebase-data")>("@voice-iot-waiter/firebase-data");
  return {
    ...actual,
    updateRestaurantProfile: mocks.updateRestaurantProfile,
  };
});

const restaurant = {
  id: "restaurant-a",
  name: "Harbor",
  currency: "ILS",
  themeId: "gaia-bronze",
} as RestaurantProfile;

describe("theme settings", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("voice-iot-locale", "en");
    mocks.updateRestaurantProfile.mockClear();
  });

  afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
  });

  async function renderSettings(node: ReactNode) {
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

  it("previews a theme on the document, cancels it, and saves the restaurant choice", async () => {
    await renderSettings(<ThemeSettings restaurant={restaurant} role="RESTAURANT_OWNER" />);
    const navy = [...host!.querySelectorAll("button")].find((button) => button.textContent?.includes("Navy & Champagne"));
    const cancel = [...host!.querySelectorAll("button")].find((button) => button.textContent === "Cancel");
    const save = [...host!.querySelectorAll("button")].find((button) => button.textContent === "Save theme");
    expect(navy).toBeTruthy();
    expect(document.documentElement.dataset.palette).toBe("gaia-bronze");

    await act(async () => {
      navy?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(document.documentElement.dataset.palette).toBe("navy-champagne");
    expect(navy?.getAttribute("aria-pressed")).toBe("true");
    expect(save?.hasAttribute("disabled")).toBe(false);

    await act(async () => {
      cancel?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(document.documentElement.dataset.palette).toBe("gaia-bronze");

    await act(async () => {
      navy?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      save?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(mocks.updateRestaurantProfile).toHaveBeenCalledWith({}, "restaurant-a", { themeId: "navy-champagne" });
  });

  it("applies an added theme through the same cards and color strips", async () => {
    await renderSettings(<ThemeSettings restaurant={restaurant} role="RESTAURANT_OWNER" />);
    const petrol = [...host!.querySelectorAll(".theme-card")].find((button) => button.textContent?.includes("Petrol & Copper"));
    const swatches = [...(petrol?.querySelectorAll(".theme-swatches i") ?? [])];
    expect(swatches).toHaveLength(4);
    expect(swatches.map((swatch) => swatch.getAttribute("style"))).toEqual([
      "background: rgb(21, 62, 67);",
      "background: rgb(40, 98, 103);",
      "background: rgb(184, 117, 82);",
      "background: rgb(244, 235, 221);",
    ]);

    await act(async () => {
      petrol?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(document.documentElement.dataset.palette).toBe("petrol-copper");
    expect(document.documentElement.style.getPropertyValue("--color-primary").toLowerCase()).toBe("#153e43");
    expect(document.documentElement.style.getPropertyValue("--color-page").toLowerCase()).toBe("#f4ebdd");
  });

  it("keeps theme controls disabled for a shift manager and preserves RTL", async () => {
    localStorage.setItem("voice-iot-locale", "he");
    await renderSettings(<ThemeSettings restaurant={restaurant} role="SHIFT_MANAGER" />);
    const section = host?.querySelector(".theme-settings");
    expect(section?.getAttribute("dir")).toBe("rtl");
    const cards = [...(host?.querySelectorAll(".theme-card") ?? [])];
    expect(cards.length).toBe(17);
    expect(cards.every((card) => card.hasAttribute("disabled"))).toBe(true);
    const save = [...(host?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.includes("שמירת"));
    expect(save?.hasAttribute("disabled")).toBe(true);
  });
});
