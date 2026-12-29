import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { KitchenBoard } from "./KitchenBoard";

const api = vi.hoisted(() => ({ advance: vi.fn(), snapshot: vi.fn(), stations: vi.fn() }));
vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}), getDb: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => {
    if (name === "advancePreparationTask") return api.advance;
    if (name === "listKitchenStations") return async () => ({ data: { stations: api.stations() ?? [] } });
    throw new Error(name);
  },
}));
vi.mock("@voice-iot-waiter/firebase-data", () => ({
  DEFAULT_STATION_TIMERS: { kitchenOrange: 10, kitchenRed: 15, barOrange: 4, barRed: 7, runnersOrange: 2, runnersRed: 5 },
  subscribeRestaurantProfile: () => () => undefined,
}));
vi.mock("firebase/firestore", () => ({
  query: vi.fn(), collection: vi.fn(), where: vi.fn(),
  onSnapshot: (_query: unknown, _options: unknown, receive: (data: unknown) => void) => {
    receive(api.snapshot());
    return () => undefined;
  },
}));

const now = Math.floor(Date.now() / 1000);

function docs(rows: Array<Record<string, unknown> & { id: string }>) {
  return {
    metadata: { fromCache: false },
    docs: rows.map(({ id, ...data }) => ({ id, data: () => data })),
  };
}

async function renderBoard(mode: "kitchen" | "bar", locale: string) {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(
    <KitchenBoard restaurantId="r" branchId="b" locale={locale} mode={mode} canCook />,
  ));
  return { host, root };
}

it("shows kitchen guest, quantity, options, notes, remake pin and allergy identity", async () => {
  api.stations.mockReturnValue([{ id: "k", name: "Kitchen" }]);
  api.snapshot.mockReturnValue(docs([
    { id: "late", status: "PENDING", tableSessionId: "s1", tableLabel: "7", course: "main", nameSnapshot: "סטייק",
      quantity: 2, notes: "no salt", createdAt: { seconds: now - 40 }, preparationStationId: "k", preparationStationNameSnapshot: "Grill" },
    { id: "option", status: "PENDING", tableSessionId: "s1", tableLabel: "7", course: "main", nameSnapshot: "ציפס",
      quantity: 2, orderId: "o1", orderComponentId: "steak:side", parentNameSnapshot: "סטייק",
      createdAt: { seconds: now - 40 }, preparationStationId: "k" },
    { id: "held", status: "HELD", tableSessionId: "s1", tableLabel: "7", course: "main", nameSnapshot: "מרק",
      quantity: 1, allergyFlag: true, createdAt: { seconds: now - 10 }, preparationStationId: "k" },
    { id: "allergy", status: "PENDING", tableSessionId: "s2", tableLabel: "12", course: "starter", nameSnapshot: "שקשוקה",
      quantity: 1, allergyFlag: true, guestDisplayName: "Dana", guestAllergens: ["egg"], approvedByName: "Noa",
      createdAt: { seconds: now - 20 }, preparationStationId: "k" },
    { id: "again", status: "PENDING", tableSessionId: "s3", tableLabel: "3", course: "main", nameSnapshot: "דג",
      quantity: 1, remakeFlag: true, remakeReason: "cold", createdAt: { seconds: now - 5 }, preparationStationId: "k" },
  ]));
  const { host, root } = await renderBoard("kitchen", "en");
  try {
    const cards = [...host.querySelectorAll(".station-job")];
    expect(cards[0]?.textContent).toContain("REMAKE");
    expect(cards[0]?.textContent).toContain("cold");
    expect(host.textContent).toContain("2× סטייק");
    expect(host.textContent).toContain("Grill");
    expect(host.textContent).toContain("ציפס");
    expect(host.textContent).toContain("Original note: no salt");
    expect(host.textContent).toContain("Dana");
    expect(host.textContent).toContain("Noa");
    expect(host.textContent).toContain("ALLERGY");
    expect(host.textContent).not.toContain("מרק");
    expect(host.querySelector(".station-job-meta")?.textContent).toMatch(/\d/);
  } finally {
    act(() => root.unmount());
  }
});

it("groups bar cards by recorded timing and keeps Hebrew dish names after a language switch", async () => {
  api.stations.mockReturnValue([{ id: "b", name: "Bar" }]);
  api.snapshot.mockReturnValue(docs([
    { id: "wine", status: "PENDING", tableSessionId: "s1", tableLabel: "7", course: "drink", isDrink: true,
      nameSnapshot: "יין", quantity: 1, serviceTiming: "WITH_MAINS", originalTiming: "WITH_MAINS", releaseAt: "NOW",
      guestDisplayName: "Dana", createdAt: { seconds: now - 30 }, preparationStationId: "b" },
    { id: "cola", status: "PENDING", tableSessionId: "s1", tableLabel: "7", course: "drink", isDrink: true,
      nameSnapshot: "קולה", quantity: 2, serviceTiming: "NOW", releaseAt: "NOW",
      createdAt: { seconds: now - 10 }, preparationStationId: "b" },
    { id: "held", status: "HELD", tableSessionId: "s1", tableLabel: "7", course: "drink", isDrink: true,
      nameSnapshot: "בירה", quantity: 1, serviceTiming: "WITH_STARTERS", releaseAt: "WITH_STARTERS",
      preparationStationId: "b" },
  ]));
  const { host, root } = await renderBoard("bar", "he");
  try {
    expect(host.querySelector(".station-board")?.getAttribute("dir")).toBe("rtl");
    expect(host.textContent).toContain("עם העיקריות");
    expect(host.textContent).toContain("עכשיו");
    expect(host.textContent).toContain("יין");
    expect(host.textContent).toContain("קולה");
    expect(host.textContent).not.toContain("בירה");
    const english = [...host.querySelectorAll("button")].find((button) => button.textContent === "English");
    await act(async () => english?.click());
    expect(host.querySelector(".station-board")?.getAttribute("dir")).toBe("ltr");
    expect(host.querySelector(".station-board")?.getAttribute("lang")).toBe("en");
    expect(host.textContent).toContain("WITH MAINS");
    expect(host.textContent).toContain("יין");
    const arabic = [...host.querySelectorAll("button")].find((button) => button.textContent === "العربية");
    await act(async () => arabic?.click());
    expect(host.querySelector(".station-board")?.getAttribute("dir")).toBe("rtl");
    expect(host.textContent).toContain("مع الأطباق الرئيسية");
    expect(host.textContent).toContain("יין");
  } finally {
    act(() => root.unmount());
  }
});

it("titles a custom station board with the assigned station name", async () => {
  api.stations.mockReturnValue([{ id: "pastry", name: "Pastry" }]);
  api.snapshot.mockReturnValue(docs([]));
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(
    <KitchenBoard restaurantId="r" branchId="b" locale="en" mode="kitchen" canCook stationTitle="Pastry" />,
  ));
  try {
    expect(host.querySelector("h2")?.textContent).toBe("Pastry");
    expect(host.querySelector(".station-board")?.getAttribute("aria-label")).toBe("Pastry");
    expect(host.textContent).not.toContain("Kitchen");
  } finally {
    act(() => root.unmount());
  }
});

it("keeps a retrying connection as status when the station console already announces offline", async () => {
  api.stations.mockReturnValue([{ id: "k", name: "Kitchen" }]);
  api.snapshot.mockReturnValue({ ...docs([]), metadata: { fromCache: true } });
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(
    <KitchenBoard restaurantId="r" branchId="b" locale="en" mode="kitchen" canCook announceConnection={false} />,
  ));
  try {
    expect(host.textContent).toContain("Offline · retrying");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Offline · retrying");
  } finally {
    act(() => root.unmount());
  }
});

it.each(["kitchen", "bar"] as const)("IMP-38 renders and readies a separate remake card on the %s board", async (mode) => {
  const bar = mode === "bar";
  const base = { status: "PENDING", tableSessionId: "s1", tableLabel: "7", orderId: "o1", quantity: 1, course: bar ? "drink" : "main",
    isDrink: bar, serviceTiming: "NOW", releaseAt: "NOW", preparationStationId: "st", createdAt: { seconds: now - 30 } };
  const remake = { ...base, remake: true, remakeId: "Rk7mQ2xP", remakeReason: "cold", createdAt: { seconds: now - 5 },
    allergyFlag: true, allergyText: "sesame oil", approvedByName: "Noa", guestDisplayName: "Dana" };
  api.advance.mockReset();
  api.stations.mockReturnValue([{ id: "st", name: bar ? "Bar" : "Kitchen" }]);
  api.snapshot.mockReturnValue(docs([
    { ...base, id: "orig", orderComponentId: "l1", nameSnapshot: "Dish" },
    { ...remake, id: "re-opt", orderComponentId: "l1:opt:remake:Rk7mQ2xP", nameSnapshot: "Extra", parentNameSnapshot: "Dish" },
    { ...remake, id: "re", orderComponentId: "l1:remake:Rk7mQ2xP", nameSnapshot: "Dish" },
  ]));
  const { host, root } = await renderBoard(mode, "en");
  try {
    const cards = [...host.querySelectorAll<HTMLButtonElement>(".station-job")];
    expect(cards.map((card) => card.classList.contains("is-remake"))).toEqual([true, false]);
    expect(cards[0].querySelectorAll(".station-remake")).toHaveLength(1);
    expect(cards[0].querySelector(".station-remake-icon")).not.toBeNull();
    expect(cards[0].textContent).toContain("sesame oil");
    expect(cards[0].textContent).toContain("Noa");
    expect([...cards[0].querySelectorAll(".station-line")].map((line) => line.classList.contains("is-nested"))).toEqual([false, true]);
    await act(async () => cards[0].click());
    expect(api.advance).toHaveBeenCalledExactlyOnceWith({ action: "READY", sessionId: "s1", batchId: "",
      tasks: [{ taskId: "re", version: 0 }, { taskId: "re-opt", version: 0 }] });
  } finally {
    act(() => root.unmount());
  }
});
