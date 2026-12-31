import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import type { Actor } from "./client";
import { expect, type Gaia } from "./fixtures";

export type Dish = keyof Gaia["items"];
type Timing = "NOW" | "WITH_STARTERS" | "WITH_MAINS";
type Changes = {
  quantity?: number; notes?: string; modifierOptionIds?: string[];
  allergyFlag?: boolean; allergyText?: string; guestAllergens?: string[];
  shared?: boolean; allocationMode?: "ALL" | "SUBSET"; allocationParticipantIds?: string[];
};

export const code = (name: string) => ({ code: `functions/${name}` });
export const scope = (g: Gaia) => ({ restaurantId: g.restaurantId, branchId: g.branchId });
export const entry = (g: Gaia, displayName: string) => ({
  publicToken: new URL(g.guestUrl).pathname.split("/").pop(), displayName, language: "en",
});
export function line(g: Gaia, dish: Dish, changes: Changes = {}) {
  return { lineId: randomUUID(), menuItemId: g.items[dish], quantity: 1, modifierOptionIds: [], notes: "", ...changes };
}
export async function open(g: Gaia, seats = 4) {
  const manager = await g.actor("manager");
  const { sessionId } = await manager.call("openTableSession", { tableId: g.tableId, guestLimit: seats });
  const session = g.table.firestore.doc(`tableSessions/${sessionId}`);
  expect((await session.get()).data()).toMatchObject({ ...scope(g), tableId: g.tableId, status: "OPEN" });
  return { manager, sessionId, session };
}
export async function diner(g: Gaia, name = "Dana") {
  const actor = await g.actor();
  const joined = await actor.call("joinOrCreateTableSession", entry(g, name));
  const sessionId = joined.session.id;
  const save = (lines: ReturnType<typeof line>[]) => actor.call("saveGuestDraftCart", { sessionId, lines });
  const submit = (drinkTiming?: Timing, idempotencyKey = randomUUID()) =>
    actor.call("submitGuestOrder", { sessionId, idempotencyKey, ...(drinkTiming ? { drinkTiming } : {}) });
  async function order(dishes: Dish[], timing?: Timing) {
    await save(dishes.map(dish => line(g, dish)));
    return submit(timing);
  }
  const bill = () => actor.call("getGuestTableBill", { sessionId });
  const cash = (billAmountMinor = 3200, idempotencyKey = randomUUID()) =>
    actor.call("createGuestPaymentRequest", { sessionId, idempotencyKey, billAmountMinor, tipAmountMinor: 0 });
  const demo = (billAmountMinor = 3200, idempotencyKey = randomUUID()) =>
    actor.call("completeGuestCheckout", { sessionId, providerId: "demo", last4: "4242", billAmountMinor, idempotencyKey });
  return { ...actor, sessionId, save, submit, order, bill, cash, demo };
}
export async function visit(g: Gaia) {
  const table = await open(g);
  const guest = await diner(g);
  expect(guest.sessionId).toBe(table.sessionId);
  return { ...table, guest };
}
export async function task(g: Gaia, orderId: string, course: "starter" | "main" | "drink" | "dessert" = "starter") {
  const tasks = await g.rows("preparationTasks").where("orderId", "==", orderId).get();
  const selected = tasks.docs.filter(t => t.get("primaryComponent") && t.get("course") === course);
  expect(selected, `unique primary ${course} task`).toHaveLength(1);
  return selected[0].ref;
}
export async function stationActor(g: Gaia, manager: Actor, mode: "KITCHEN" | "BAR" | "RUNNERS" | "HOSTESS") {
  const stationId = mode === "KITCHEN" ? g.stations.kitchen : mode === "BAR" ? g.stations.bar : "";
  const { secret } = await manager.call("createStationInvite", { ...scope(g), stationId, mode });
  const device = await g.actor();
  await device.call("redeemStationInvite", { secret });
  return device;
}
export function collect(actor: Actor, sessionId: string, intentId: string, billAmountMinor = 3200) {
  return actor.call("recordStaffPayment", {
    sessionId, intentId, method: "CASH", idempotencyKey: `runner-cash-${intentId}`, billAmountMinor, tipAmountMinor: 0,
  });
}
export async function clearingVisitId(g: Gaia) {
  const table = await g.table.get();
  expect(table.get("seatingStatus")).toBe("NEEDS_CLEARING");
  const clearingSessionId = table.get("clearingSessionId");
  expect(clearingSessionId).toEqual(expect.any(String));
  expect(String(clearingSessionId).trim()).not.toBe("");
  return clearingSessionId as string;
}
export async function clearSettledTable(g: Gaia, actor: Actor) {
  const clearingSessionId = await clearingVisitId(g);
  await actor.call("clearTable", { tableId: g.tableId, clearingSessionId });
  return clearingSessionId;
}
export async function deliver(g: Gaia, manager: Actor, orderId: string) {
  const kitchen = await stationActor(g, manager, "KITCHEN");
  const runner = await stationActor(g, manager, "RUNNERS");
  const food = await task(g, orderId);
  await kitchen.call("advancePreparationTask", { taskId: food.id, status: "READY" });
  expect((await food.get()).get("status")).toBe("READY");
  await runner.call("advancePreparationTask", { taskId: food.id, status: "SERVED" });
  expect((await food.get()).get("status")).toBe("SERVED");
  return runner;
}
export async function phone(g: Gaia, name = "Dana") {
  const page = await g.scan("en");
  await g.join(page, name);
  return page;
}
export async function review(page: Page) {
  const nav = page.getByRole("navigation");
  await nav.getByRole("button", { name: "Menu" }).click();
  const card = page.getByRole("listitem").filter({ hasText: "Hummus" });
  await card.getByRole("button", { name: /Add$/ }).click();
  await expect(card.getByRole("group")).toBeVisible();
  await page.getByRole("button", { name: "Review", exact: true }).click();
  const confirm = page.getByRole("button", { name: "Confirm and send" });
  await expect(confirm).toBeEnabled();
  return confirm;
}
export async function payPage(g: Gaia) {
  const visit = await open(g);
  const page = await phone(g);
  await (await review(page)).click();
  await page.getByRole("button", { name: "Pay my share" }).click();
  const method = page.locator(".guest-pay-method");
  await expect(method).toContainText("32.00");
  return { ...visit, page, method };
}
