import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { diner, line, open, phone, task, visit } from "../journey";

async function approvals(page: Page) {
  await page.getByRole("button", { name: /^Approvals/ }).click();
  return page.locator(".station-job");
}

async function reject(page: Page, reason: string) {
  const row = await approvals(page);
  await row.getByLabel("Rejection reason").fill(reason);
  await row.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(row).toHaveCount(0);
}

async function declareAllergy(page: Page, dish: string, allergen: string) {
  const nav = page.getByRole("navigation");
  await nav.getByRole("button", { name: "Menu", exact: true }).click();
  await page.locator(".guest-item").getByRole("button", { name: dish, exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("switch", { name: /Allergy flag for this dish/ }).click();
  await sheet.getByRole("checkbox", { name: allergen, exact: true }).click();
  await sheet.getByRole("button", { name: /Add to order/ }).click();
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: "Confirm and send" }).click();
  await nav.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator(".guest-chat-held").filter({ hasText: dish })).toContainText("waiting for manager approval");
}

test.describe("QA-09 allergy and reminders", () => {
  test.use({ dishes: ["starter", "shared", "main"] });

  test("R25 Kitchen sees the diner and approver only after approval", async ({ gaia }) => {
    const { guest } = await visit(gaia);
    await guest.save([line(gaia, "starter", { guestAllergens: ["sesame"] })]);
    await guest.submit();
    const manager = await gaia.staff();
    const row = await approvals(manager);
    await expect(row).toContainText("Dana");
    const kitchen = await gaia.station("kitchen");
    await expect(kitchen.locator(".station-job")).toHaveCount(0);
    await row.getByRole("button", { name: "Approve", exact: true }).click();
    const warning = kitchen.locator(".station-job").filter({ has: kitchen.locator(".prep-allergy") });
    await expect(warning).toContainText("Dana");
    await expect(warning).toContainText("QA Manager");
  });

  test("R28 Chat offers only an alternative safe for the guest's earlier declarations", async ({ gaia }) => {
    const db = gaia.table.firestore;
    const starter = await db.doc("menuItems/" + gaia.items.starter).get();
    await db.doc("menuItems/" + gaia.items.shared).update({ allergens: ["peanuts"] });
    await db.doc("menuItems/" + gaia.items.main).update({ categoryId: starter.get("categoryId") });
    await open(gaia);
    const dana = await phone(gaia);
    const manager = await gaia.staff();
    await declareAllergy(dana, "Fries", "Peanuts");
    await reject(manager, "Cannot verify ingredients");
    await expect(dana.locator(".guest-chat-held").filter({ hasText: "Fries" })).toContainText("Cannot verify ingredients");
    await declareAllergy(dana, "Hummus", "Sesame");
    await reject(manager, "Cannot verify sesame");
    const rejected = dana.locator(".guest-chat-held").filter({ hasText: "Hummus" });
    await expect(rejected).toContainText("Cannot verify sesame");
    await expect(rejected).toContainText("From the menu: Pasta");
    await expect(rejected).not.toContainText("Fries");
  });

  test("R29 a five-minute reminder appears on both screens and stops after resolution", async ({ gaia }) => {
    await gaia.table.firestore.doc("restaurants/" + gaia.restaurantId).update({ approvalReminderMinutes: 5 });
    await open(gaia);
    const dana = await phone(gaia);
    await declareAllergy(dana, "Hummus", "Sesame");
    const held = (await gaia.rows("preparationTasks").get()).docs[0].ref;
    const age = (minutes: number) => held.update({ createdAt: new Date(Date.now() - minutes * 60_000) });
    await age(4);
    const manager = await gaia.staff();
    const row = await approvals(manager);
    await expect(row).toContainText("4 min");
    const banner = manager.getByText(/Approvals are still waiting/);
    const message = dana.locator(".guest-chat-notice").filter({ hasText: "still waiting" });
    await expect(banner).toHaveCount(0);
    await expect(message).toHaveCount(0);
    await age(5);
    await expect(banner).toBeVisible();
    await expect(message).toBeVisible();
    const firstBanner = await banner.elementHandle();
    const firstMessage = await message.elementHandle();
    await expect(row).toContainText("5 min");
    await expect.poll(() => firstBanner.evaluate(node => node.isConnected)).toBe(true);
    await expect.poll(() => firstMessage.evaluate(node => node.isConnected)).toBe(true);
    await age(10);
    await expect.poll(() => firstBanner.evaluate(node => node.isConnected)).toBe(false);
    await expect.poll(() => firstMessage.evaluate(node => node.isConnected)).toBe(false);
    await expect(banner).toBeVisible();
    await expect(message).toBeVisible();
    await row.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(banner).toHaveCount(0);
    await expect(message).toHaveCount(0);
  });
});

test.describe("QA-09 first alcohol", () => {
  test.use({ dishes: ["alcohol"], extraTable: true });

  test("R26 rejection keeps the gate and a new visit resets approval", async ({ gaia }) => {
    const { manager, guest } = await visit(gaia);
    const page = await gaia.staff();
    const wine = async (person: typeof guest) => {
      const ref = await task(gaia, (await person.order(["alcohol"])).orderId, "drink");
      expect((await ref.get()).data()).toMatchObject({ status: "HELD", alcoholApproval: true });
      return ref;
    };
    const first = await wine(guest);
    await reject(page, "Age not verified");
    expect((await first.get()).get("status")).toBe("CANCELLED");
    const second = await wine(guest);
    const row = page.locator(".station-job");
    await expect(row).toContainText("First alcohol");
    await row.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(async () => (await second.get()).get("status")).toBe("PENDING");
    await manager.call("openTableSession", { tableId: gaia.extraTableId, guestLimit: 2 });
    await wine(await diner({ ...gaia, guestUrl: gaia.extraGuestUrl }, "Ben"));
    await expect(row).toContainText("First alcohol");
    await expect(row).toContainText("Ben");
  });
});

test.describe("QA-09 mixed quantities", () => {
  test.use({ dishes: ["shared"] });

  test("R27 two personal and two shared units trigger approval together", async ({ gaia }) => {
    const { guest, sessionId } = await visit(gaia);
    await diner(gaia, "Ben");
    await guest.save([
      line(gaia, "shared", { quantity: 2 }),
      line(gaia, "shared", { quantity: 2, shared: true, allocationMode: "ALL" }),
    ]);
    await guest.call("submitGuestOrder", { sessionId, idempotencyKey: crypto.randomUUID(), quantityConfirmed: true });
    const tasks = await gaia.rows("preparationTasks").get();
    expect(tasks.size).toBe(2);
    for (const dish of tasks.docs) {
      expect(dish.data()).toMatchObject({ status: "HELD", quantityApproval: true, quantity: 2 });
    }
    const rows = await approvals(await gaia.staff());
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "Quantity over 3" })).toHaveCount(2);
  });
});
