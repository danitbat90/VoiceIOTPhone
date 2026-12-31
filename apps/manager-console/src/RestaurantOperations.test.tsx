import type { RestaurantProfile } from "@voice-iot-waiter/firebase-data";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RestaurantOperations } from "./RestaurantOperations";
import { platformLabels } from "./platformLabels";

const mocks = vi.hoisted(() => ({
  reorderMenuCategories: vi.fn(async () => undefined),
  cacheMenuCatalogTranslations: vi.fn(async () => ({ data: { ok: true } })),
  subscribeMenuData: vi.fn(),
  createMenuItem: vi.fn(async () => "item-new"),
  updateMenuItemDetails: vi.fn(async () => undefined),
  updateModifierGroup: vi.fn(async () => undefined),
  setMenuItemPreparationStation: vi.fn(async () => ({ data: { ok: true } })),
  listPreparationStations: vi.fn(async () => ({ data: { stations: [{ id: "grill", name: "Grill", status: "ACTIVE" }] } })),
}));

vi.mock("./firebase", () => ({
  getDb: () => ({}),
  getFirebaseFunctions: () => ({}),
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => {
    if (name === "listPreparationStations") return mocks.listPreparationStations;
    if (name === "setMenuItemPreparationStation") return mocks.setMenuItemPreparationStation;
    return mocks.cacheMenuCatalogTranslations;
  },
}));

vi.mock("@voice-iot-waiter/firebase-data", async () => {
  const actual = await vi.importActual<typeof import("@voice-iot-waiter/firebase-data")>("@voice-iot-waiter/firebase-data");
  return {
    ...actual,
    subscribeMenuData: mocks.subscribeMenuData,
    subscribeMenuStock: (...args: unknown[]) => { (args[5] as (live: boolean) => void)(true); return () => undefined; },
    reorderMenuCategories: mocks.reorderMenuCategories,
    createMenuItem: mocks.createMenuItem,
    updateMenuItemDetails: mocks.updateMenuItemDetails,
    updateModifierGroup: mocks.updateModifierGroup,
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
    mocks.createMenuItem.mockClear();
    mocks.setMenuItemPreparationStation.mockClear();
    mocks.listPreparationStations.mockReset();
    mocks.listPreparationStations.mockResolvedValue({ data: { stations: [{ id: "grill", name: "Grill", status: "ACTIVE" }] } });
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

  it("assigns a preparation station when creating a dish", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <RestaurantOperations mode="menu" restaurant={restaurant} branches={[{ id: "branch-a", name: "Main" } as never]} locale="en" />,
      );
    });
    await act(async () => { [...host!.querySelectorAll("button")].find((button) => button.textContent === "New dish")!.click(); });
    const form = host!.querySelector("form.operations-form.wide")!;
    const set = (name: string, value: string) => {
      const field = form.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement;
      const proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    };
    set("categoryId", "mains");
    set("name", "Test dish");
    set("price", "42");
    set("course", "starter");
    for (const id of ["fish", "soy", "peanuts", "shellfish"]) {
      form.querySelector<HTMLInputElement>(`[name="allergens"][value="${id}"]`)!.checked = true;
    }
    form.querySelector<HTMLInputElement>('[name="dietary"][value="vegetarian"]')!.checked = true;
    set("preparationStationId", "grill");
    await act(async () => { form.querySelector("button.primary-action")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await act(async () => { await Promise.resolve(); });
    expect(mocks.createMenuItem).toHaveBeenCalledWith({}, expect.objectContaining({ preparationStationId: "grill", kitchenStation: "Grill", courseType: "starter", dietaryTags: ["vegetarian"], allergens: ["fish", "soy", "peanuts", "shellfish"] }));
    expect(mocks.setMenuItemPreparationStation).toHaveBeenCalledWith({ menuItemId: "item-new", stationId: "grill" });
  });

  it("edits a dish and preserves legacy values until the owner corrects them", async () => {
    const seed = mocks.subscribeMenuData.getMockImplementation()!;
    mocks.subscribeMenuData.mockImplementationOnce((db, id, onChange, error, branch, live) =>
      seed(db, id, (data: Record<string, unknown>) => onChange({
        ...data,
        items: [{ id: "dish", restaurantId: id, menuId: "menu-a", categoryId: "mains", name: "Soup",
          price: 20, currency: "ILS", available: true, allergens: ["old allergy"], dietaryTags: ["old tag"],
          courseType: "old course", preparationTimeMin: 5, preparationTimeMax: 10 }],
        modifiers: [{ id: "group", menuItemId: "dish", name: "Extras", required: false, minSelections: 0, maxSelections: 1,
          options: [{ id: "extra", name: "Cheese", priceDelta: 2, available: true }, { id: "remove", name: "Sauce", priceDelta: 1, available: true }] }],
      }), error, branch, live));
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(<RestaurantOperations mode="menu" restaurant={restaurant} branches={[]} locale="en" />);
    });
    await act(async () => { host!.querySelector<HTMLButtonElement>(".menu-dish-select")!.click(); });
    const details = host!.querySelector<HTMLFormElement>('form:has([name="course"])')!;
    expect(details.textContent).toContain("old course");
    expect(details.textContent).toContain("old tag");
    expect(details.textContent).toContain("old allergy");
    await act(async () => { details.requestSubmit(); });
    expect(mocks.updateMenuItemDetails).toHaveBeenLastCalledWith({}, "dish", expect.objectContaining({
      courseType: "old course", dietaryTags: ["old tag"], allergens: ["old allergy"],
    }));
    details.querySelector<HTMLInputElement>('[name="price"]')!.value = "45";
    details.querySelector<HTMLSelectElement>('[name="course"]')!.value = "starter";
    details.querySelector<HTMLSelectElement>('[name="categoryId"]')!.value = "starters";
    for (const id of ["old allergy", "old tag", "vegan", "fish"]) {
      const field = details.querySelector<HTMLInputElement>(`input[value="${id}"]`)!;
      field.checked = !field.checked;
    }
    await act(async () => { details.requestSubmit(); });
    expect(mocks.updateMenuItemDetails).toHaveBeenLastCalledWith({}, "dish", expect.objectContaining({
      price: 45, categoryId: "starters", courseType: "starter", dietaryTags: ["vegan"], allergens: ["fish"],
    }));
    const group = host!.querySelector<HTMLFormElement>('form:has([name="option-extra"])')!;
    group.querySelector<HTMLInputElement>('[name="price-extra"]')!.value = "4";
    await act(async () => { group.querySelectorAll<HTMLButtonElement>("fieldset button")[1].click(); });
    await act(async () => { group.requestSubmit(); });
    expect(mocks.updateModifierGroup).toHaveBeenCalledWith({}, "group", expect.objectContaining({
      options: [{ id: "extra", name: "Cheese", priceDelta: 4, available: true }],
    }));
  });

  it("blocks dish creation and explains when no active preparation station exists", async () => {
    mocks.listPreparationStations.mockResolvedValue({ data: { stations: [{ id: "grill", name: "Grill", status: "PAUSED" }] } });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <RestaurantOperations mode="menu" restaurant={restaurant} branches={[{ id: "branch-a", name: "Main" } as never]} locale="en" />,
      );
    });
    await act(async () => { [...host!.querySelectorAll("button")].find((button) => button.textContent === "New dish")!.click(); });
    await act(async () => { await Promise.resolve(); });
    const form = host!.querySelector("form.operations-form.wide")!;
    const add = form.querySelector<HTMLButtonElement>("button.primary-action")!;
    expect(add.disabled).toBe(true);
    expect(form.querySelector("[name=preparationStationId]")?.querySelectorAll("option[value='grill']")).toHaveLength(0);
    expect(form.querySelector("[role=status], [role=alert]")?.textContent ?? "").toMatch(/station/i);
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(mocks.createMenuItem).not.toHaveBeenCalled();
  });

  it("shows Arabic create-dish chrome instead of English fallbacks", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <RestaurantOperations mode="menu" restaurant={restaurant} branches={[{ id: "branch-a", name: "Main" } as never]} locale="ar" />,
      );
    });
    await act(async () => { [...host!.querySelectorAll("button")].find((button) => button.textContent === "طبق جديد")!.click(); });
    const form = host!.querySelector("form.operations-form.wide")!;
    expect(form.textContent).toContain("طبق جديد");
    expect(form.textContent).toContain("محطة التحضير");
    expect(form.textContent).toContain("إضافة طبق");
    expect(form.textContent).not.toContain("New dish");
    expect(form.textContent).not.toContain("Preparation station");
    expect(form.textContent).not.toContain("Add dish");
    expect(form.textContent).not.toContain("Category");
  });

  it("shows Arabic archive and station labels", async () => {
    mocks.subscribeMenuData.mockImplementationOnce((_db, _restaurantId, onChange, _error, _branch, live) => {
      live(true);
      onChange({
        menus: [{ id: "menu-a", restaurantId: "restaurant-a", name: "Main", currency: "ILS", language: "he", branchIds: [], version: 1, isDefault: true, active: true }],
        categories: [{ id: "mains", restaurantId: "restaurant-a", menuId: "menu-a", name: "עיקריות", sortOrder: 0, parentCategoryId: null, active: true }],
        items: [{
          id: "dish-1", restaurantId: "restaurant-a", menuId: "menu-a", categoryId: "mains", name: "Soup",
          price: 10, currency: "ILS", available: true, preparationStationId: "grill", allergens: [],
          preparationTimeMin: 10, preparationTimeMax: 15,
        } as never],
        modifiers: [],
        branchSettings: [],
      });
      return () => undefined;
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <RestaurantOperations mode="menu" restaurant={restaurant} branches={[{ id: "branch-a", name: "Main" } as never]} locale="ar" />,
      );
    });
    await act(async () => { host!.querySelector<HTMLButtonElement>(".menu-dish-select")?.click(); });
    expect(host.textContent).toContain("محطة التحضير");
    expect(host.textContent).toContain("أرشفة الطبق");
    expect(host.textContent).toContain("طبق جديد");
    expect(host.textContent).toContain("البحث عن الأطباق");
    expect(host.textContent).toContain("قائمة جديدة");
    expect(host.textContent).toContain("تحديث المخزون");
    expect(host.textContent).toContain("القوائم والأطباق");
    expect(host.textContent).toContain("עיקריות");
    expect(host.textContent).toContain("Soup");
    expect(host.textContent).not.toContain("New dish");
    expect(host.textContent).not.toContain("Search dishes");
    expect(host.textContent).not.toContain("New menu");
    expect(host.textContent).not.toContain("Update stock");
    expect(host.textContent).not.toContain("Create demo menu");
    expect(host.textContent).not.toContain("إنشاء قائمة تجريبية");
  });

  it("keeps demo-menu recovery only when the restaurant has no menus", async () => {
    mocks.subscribeMenuData.mockImplementationOnce((_db, _restaurantId, onChange, _error, _branch, live) => {
      live(true);
      onChange({
        menus: [],
        categories: [],
        items: [],
        modifiers: [],
        branchSettings: [],
      });
      return () => undefined;
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <RestaurantOperations mode="menu" restaurant={restaurant} branches={[{ id: "branch-a", name: "Main" } as never]} locale="en" />,
      );
    });
    expect(host.textContent).toContain("Create demo menu");
    expect(host.textContent).toContain("No menus yet");
  });

  it("shows Arabic owner navigation and platform chrome", () => {
    const labels = platformLabels("ar");
    expect(labels.logout).toBe("تسجيل الخروج");
    expect(labels.ownerTitle).toBe("إدارة المطعم");
    expect(labels.tables).toBe("الطاولات");
    expect(labels.addTable).toBe("إضافة طاولة");
    expect(labels.create).toBe("إنشاء");
    expect(labels.cancel).toBe("إلغاء");
    expect(labels.emptyRestaurants).toBe("لا توجد مطاعم بعد. أنشئ المطعم الأول.");
    expect(labels.logout).not.toBe(platformLabels("en").logout);
    expect(platformLabels("he").logout).toBe("התנתקות");
    expect(platformLabels("en").logout).toBe("Sign out");
    expect(platformLabels("ru").resetPassword).toBe("Отправить сброс пароля");
    expect(platformLabels("ru").resetPassword).not.toBe(platformLabels("en").resetPassword);
    expect(platformLabels("ru").logout).toBe("Выйти");
    expect(platformLabels("ru").table).toBe("Стол");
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
