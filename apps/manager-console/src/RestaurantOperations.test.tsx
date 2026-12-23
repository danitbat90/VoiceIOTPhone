import type { RestaurantProfile } from "@voice-iot-waiter/firebase-data";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RestaurantOperations } from "./RestaurantOperations";

const mocks = vi.hoisted(() => ({
  reorderMenuCategories: vi.fn(async () => undefined),
  cacheMenuCatalogTranslations: vi.fn(async () => ({ data: { ok: true } })),
  subscribeMenuData: vi.fn(),
}));

vi.mock("./firebase", () => ({
  getDb: () => ({}),
  getFirebaseFunctions: () => ({}),
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => (
    name === "listPreparationStations"
      ? async () => ({ data: { stations: [] } })
      : mocks.cacheMenuCatalogTranslations
  ),
}));

vi.mock("@voice-iot-waiter/firebase-data", async () => {
  const actual = await vi.importActual<typeof import("@voice-iot-waiter/firebase-data")>("@voice-iot-waiter/firebase-data");
  return {
    ...actual,
    subscribeMenuData: mocks.subscribeMenuData,
    subscribeMenuStock: (...args: unknown[]) => { (args[5] as (live: boolean) => void)(true); return () => undefined; },
    reorderMenuCategories: mocks.reorderMenuCategories,
  };
});

const restaurant = {
  id: "restaurant-a",
  name: "Harbor",
  currency: "ILS",
  defaultLanguage: "he",
  supportedLanguages: ["he", "en"],
} as RestaurantProfile;

describe("menu catalog owner controls", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;

  beforeEach(() => {
    mocks.reorderMenuCategories.mockClear();
    mocks.cacheMenuCatalogTranslations.mockClear();
    mocks.subscribeMenuData.mockImplementation((_db, _restaurantId, onChange, _error, _branch, live) => {
      live(true);
      onChange({
        menus: [{ id: "menu-a", restaurantId: "restaurant-a", name: "Main", currency: "ILS", language: "he", branchIds: [], version: 1, isDefault: true, active: true }],
        categories: [
          { id: "starters", restaurantId: "restaurant-a", menuId: "menu-a", name: "פתיחה", sortOrder: 0, parentCategoryId: null, active: true },
          { id: "mains", restaurantId: "restaurant-a", menuId: "menu-a", name: "עיקריות", sortOrder: 1, parentCategoryId: null, active: true },
        ],
        items: [],
        modifiers: [],
        branchSettings: [],
      });
      return () => undefined;
    });
  });

  afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    root = null;
    host = null;
  });

  it("blocks offline and stale edits until the replacement subscription is live", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<RestaurantOperations mode="menu" restaurant={restaurant} branches={[]} locale="en" />); });
    const fieldset = () => host!.querySelector("fieldset")!;
    const previous = mocks.subscribeMenuData.mock.lastCall!;
    await act(async () => { window.dispatchEvent(new Event("offline")); });
    expect(fieldset().disabled).toBe(true);
    await act(async () => { previous[5](true); });
    expect(fieldset().disabled).toBe(true);
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(fieldset().disabled).toBe(false);
    await act(async () => { mocks.subscribeMenuData.mock.lastCall![3](new Error("failed")); });
    expect(fieldset().disabled).toBe(true);
    await act(async () => { [...host!.querySelectorAll("button")].find(b => b.textContent === "Retry")!.click(); });
    expect(fieldset().disabled).toBe(false);
  });

  it("lets the owner move a category down", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <RestaurantOperations mode="menu" restaurant={restaurant} branches={[]} locale="en" />,
      );
    });
    const down = [...host.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === "Move פתיחה down");
    expect(down).toBeTruthy();
    await act(async () => { down!.click(); });
    expect(mocks.reorderMenuCategories).toHaveBeenCalledWith({}, "restaurant-a", "menu-a", ["mains", "starters"]);
  });
});
