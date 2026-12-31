import { randomUUID } from "node:crypto";
import { test, expect } from "../fixtures";
import { code, diner, entry, line, open, phone, stationActor, task, visit } from "../journey";

test.use({ dishes: ["starter", "main", "dessert", "drink"] });

test("02 R06 closed scan and join never create a party", async ({ gaia }) => {
  const guest = await gaia.actor();
  const data = entry(gaia, "Dana");
  expect(await guest.call("getGuestTablePreview", data)).toMatchObject({ status: "CLOSED", joinedGuests: [] });
  await expect(guest.call("joinOrCreateTableSession", data)).rejects.toMatchObject(code("failed-precondition"));
  expect((await gaia.table.get()).get("activeTableSessionId")).toBeNull();
  expect((await gaia.rows("tableSessions").get()).size).toBe(0);
});

test("03 R05 R08 concurrent opens and two phones converge on one visit", async ({ gaia }) => {
  const managers = await Promise.all([gaia.actor("manager"), gaia.actor("manager")]);
  const opened = await Promise.all(managers.map(m => m.call("openTableSession", { tableId: gaia.tableId, guestLimit: 4 })));
  expect(opened.filter(o => o.sessionCreated)).toHaveLength(1);
  const [first, second] = await Promise.all([diner(gaia), diner(gaia, "Mia")]);
  expect(new Set([...opened.map(o => o.sessionId), first.sessionId, second.sessionId]).size).toBe(1);
  expect(first.uid).not.toBe(second.uid);
  expect((await gaia.rows("tableSessions").get()).size).toBe(1);
});

test("04 R07 R08 full party allows same phone rejoin but no additional guest", async ({ gaia }) => {
  const { session } = await open(gaia, 1);
  const guest = await diner(gaia);
  const retry = await guest.call("joinOrCreateTableSession", entry(gaia, "Dana"));
  expect(retry.participantCreated).toBe(false);
  await expect(diner(gaia, "Mia")).rejects.toMatchObject({ code: expect.stringMatching(/^functions\/(failed-precondition|resource-exhausted)$/) });
  expect((await session.collection("participants").get()).docs.map(doc => doc.id)).toEqual([guest.uid]);
});

test("05 R21 drink alone needs no timing answer; mixed order honors Now", async ({ gaia }) => {
  const { guest } = await visit(gaia);
  const alone = await guest.order(["drink"]);
  const mixed = await guest.order(["main", "drink"], "NOW");
  for (const { orderId } of [alone, mixed]) {
    const drink = await task(gaia, orderId, "drink");
    expect((await drink.get()).data()).toMatchObject({ preparationStationId: gaia.stations.bar, status: "PENDING", serviceTiming: "NOW" });
  }
});

for (const [id, course, timing] of [["06", "starter", "WITH_STARTERS"], ["07", "main", "WITH_MAINS"]] as const) {
  test(`${id} R21–23 ${timing} waits for the exact guest, order and course Ready`, async ({ gaia }) => {
    const { manager, guest } = await visit(gaia);
    const other = await diner(gaia, "Mia");
    const kitchen = await stationActor(gaia, manager, "KITCHEN");
    const earlier = await guest.order([course]);
    const unrelated = await other.order([course]);
    const current = await guest.order(["starter", "main", "drink"], timing);
    const drink = await task(gaia, current.orderId, "drink");
    const ready = async (orderId: string, kind: "starter" | "main") =>
      kitchen.call("advancePreparationTask", { taskId: (await task(gaia, orderId, kind)).id, status: "READY" });
    expect((await drink.get()).data()).toMatchObject({ status: "HELD", serviceTiming: timing, serviceOrderId: current.orderId });
    for (const order of [earlier, unrelated]) {
      await ready(order.orderId, course);
      expect((await drink.get()).get("status")).toBe("HELD");
    }
    await ready(current.orderId, course === "starter" ? "main" : "starter");
    expect((await drink.get()).get("status")).toBe("HELD");
    await ready(current.orderId, course);
    expect((await drink.get()).data()).toMatchObject({ status: "PENDING", serviceTiming: timing });
  });
}

test("08 R22 R23 later round links to that guest's earlier food only", async ({ gaia }) => {
  const { manager, guest } = await visit(gaia);
  const food = await guest.order(["main"]);
  const later = await guest.order(["drink"], "WITH_MAINS");
  const drink = await task(gaia, later.orderId, "drink");
  expect((await drink.get()).data()).toMatchObject({ status: "HELD", serviceOrderId: food.orderId, serviceTiming: "WITH_MAINS" });
  const main = await task(gaia, food.orderId, "main");
  await manager.call("advancePreparationTask", { taskId: main.id, status: "READY" });
  expect((await drink.get()).get("status")).toBe("PENDING");
});

test("70 R21 mixed cart hides unavailable courses and explains a stale choice", async ({ gaia }) => {
  const { manager } = await open(gaia);
  const page = await phone(gaia);
  const nav = page.getByRole("navigation");
  const add = async (name: string, category: string) => {
    await nav.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: category, exact: true }).click();
    const card = page.locator(".guest-item").filter({ hasText: name });
    await card.getByRole("button", { name: /Add$/ }).click();
    await expect(card.getByRole("group", { name: "Quantity" })).toBeVisible();
  };
  const chips = page.locator(".guest-drink-timing button");
  const confirm = page.getByRole("button", { name: "Confirm and send" });

  await add("Pasta", "Mains");
  await add("Lemonade", "Drinks");
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await expect(chips).toHaveText(["Now", "With mains"]);
  await gaia.capture(page, "r21-main-and-drink");
  await chips.filter({ hasText: "Now" }).click();
  await confirm.click();
  await expect.poll(async () => (await gaia.rows("orders").get()).size).toBe(1);
  const first = (await gaia.rows("orders").get()).docs[0];

  await add("Lemonade", "Drinks");
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await expect(chips).toHaveText(["Now", "With mains"]);
  await chips.filter({ hasText: "With mains" }).click();
  await expect(confirm).toBeEnabled();
  const main = await task(gaia, first.id, "main");
  await manager.call("advancePreparationTask", { taskId: main.id, status: "READY" });
  await manager.call("advancePreparationTask", { taskId: main.id, status: "SERVED" });
  await expect(page.locator(".guest-drink-timing")).toContainText("The course chosen for your drink is no longer available.", { timeout: 15_000 });
  await expect(chips).toHaveText(["Now"]);
  await expect(confirm).toBeDisabled();
  await gaia.capture(page, "r21-stale-choice");
  await chips.filter({ hasText: "Now" }).click();
  await confirm.click();
  await expect.poll(async () => (await gaia.rows("orders").get()).size).toBe(2);
});

test("71 R21 Hebrew mixed cart shows only available drink timing", async ({ gaia }) => {
  await open(gaia);
  const page = await gaia.scan("he");
  await gaia.join(page, "דנה", "עברית");
  await expect(page.locator("main")).toHaveAttribute("dir", "rtl");
  const cart = gaia.rows("draftCarts");
  const session = (await gaia.rows("tableSessions").get()).docs[0];
  const guest = (await session.ref.collection("participants").get()).docs[0];
  await cart.firestore.doc(`draftCarts/${session.id}_${guest.id}`).set({
    restaurantId: gaia.restaurantId, branchId: gaia.branchId, tableSessionId: session.id, tableId: gaia.tableId, authUid: guest.id,
    lines: [line(gaia, "main"), line(gaia, "drink")],
  });
  await page.reload();
  await page.locator("#guest-display-name, #guest-chat").first().waitFor();
  if (await page.locator("#guest-display-name").isVisible()) await page.locator('.guest-join-card button[type="submit"]').click();
  await expect(page.locator(".guest-drink-timing button")).toHaveText(["עכשיו", "עם המנות העיקריות"]);
  await gaia.capture(page, "r21-hebrew");
});

test("09 R20 R24 all food courses release while another diner is choosing", async ({ gaia }) => {
  const { guest } = await visit(gaia);
  await diner(gaia, "Mia");
  const { orderId } = await guest.order(["starter", "main", "dessert"]);
  for (const course of ["starter", "main", "dessert"] as const) {
    const food = await task(gaia, orderId, course);
    expect((await food.get()).data()).toMatchObject({ guestDisplayName: "Dana", status: "PENDING", preparationStationId: gaia.stations.kitchen });
  }
});

test("10 R16 R19 edit quantity, add option and remove a line before send", async ({ gaia }) => {
  const { guest } = await visit(gaia);
  const pasta = line(gaia, "main");
  await guest.save([pasta, line(gaia, "starter")]);
  await guest.save([{ ...pasta, quantity: 2, notes: "No salt", modifierOptionIds: ["cheese"] }]);
  expect((await gaia.rows("orders").get()).empty).toBe(true);
  await guest.submit();
  const order = (await gaia.rows("orders").get()).docs[0];
  expect(order.get("lines")).toEqual([expect.objectContaining({ quantity: 2, notes: "No salt", menuItemId: gaia.items.main })]);
  expect(order.get("subtotalMinor")).toBe(10600);
  await guest.save([]);
  expect((await guest.bill()).grossTotalMinor).toBe(10600);
});

test("11 R17 R25 named allergy holds dish and extra, preserves attribution", async ({ gaia }) => {
  const { manager, guest, sessionId } = await visit(gaia);
  await guest.save([line(gaia, "main", { guestAllergens: ["gluten"], modifierOptionIds: ["cheese"] })]);
  const { orderId } = await guest.submit();
  const primary = await task(gaia, orderId, "main");
  const tasks = await gaia.rows("preparationTasks").get();
  expect(tasks.size).toBe(2);
  for (const t of tasks.docs) expect(t.data()).toMatchObject({ status: "HELD", allergyFlag: true, guestAllergens: ["gluten"] });
  await manager.call("approveTableOrderLine", { taskId: primary.id, sessionId, decision: "APPROVE" });
  for (const t of tasks.docs) expect((await t.ref.get()).data()).toMatchObject({
    status: "PENDING", guestDisplayName: "Dana", approvedByName: "QA Manager", allergyFlag: true,
  });
});

test("12 R17 R25 free-text declaration is private and cannot be prepared before review", async ({ gaia }) => {
  const { manager, guest, sessionId } = await visit(gaia);
  const other = await diner(gaia, "Mia");
  const allergyText = "Poppy seed";
  await guest.save([line(gaia, "starter", { allergyText })]);
  const ref = await task(gaia, (await guest.submit()).orderId);
  expect((await ref.get()).get("status")).toBe("HELD");
  expect(JSON.stringify(await other.bill())).not.toContain(allergyText);
  await expect(manager.call("advancePreparationTask", { taskId: ref.id, status: "READY" })).rejects.toMatchObject(code("failed-precondition"));
  await manager.call("approveTableOrderLine", { sessionId, taskId: ref.id, decision: "APPROVE" });
  expect((await ref.get()).data()).toMatchObject({ allergyText, allergyFlag: true, status: "PENDING" });
});

test("13 R25 R28 unspecified allergy rejection removes charge and prevents reversal", async ({ gaia }) => {
  const { manager, guest, sessionId } = await visit(gaia);
  await guest.save([line(gaia, "starter", { allergyFlag: true })]);
  const ref = await task(gaia, (await guest.submit()).orderId);
  expect((await ref.get()).get("status")).toBe("HELD");
  const decision = { taskId: ref.id, sessionId, decision: "REJECT", reason: "Cannot confirm ingredients" };
  await manager.call("approveTableOrderLine", decision);
  await manager.call("approveTableOrderLine", decision);
  await expect(manager.call("approveTableOrderLine", { ...decision, decision: "APPROVE" })).rejects.toMatchObject(code("failed-precondition"));
  expect((await ref.get()).get("status")).toBe("CANCELLED");
  expect((await guest.bill()).grossTotalMinor).toBe(0);
});

test("14 R32 R33 staff order creates a separately billed diner once", async ({ gaia }) => {
  const { manager, guest, session, sessionId } = await visit(gaia);
  const data = { sessionId, displayName: "Sam", lines: [line(gaia, "starter")], idempotencyKey: randomUUID() };
  const order = await manager.call("submitStaffOrder", data);
  expect((await manager.call("submitStaffOrder", data)).orderId).toBe(order.orderId);
  const members = await session.collection("participants").get();
  expect(members.size).toBe(2);
  expect(members.docs.find(row => row.id !== guest.uid)?.data()).toMatchObject({ displayName: "Sam", source: "STAFF_ENTRY" });
  expect((await guest.bill()).grossTotalMinor).toBe(3200);
  expect((await gaia.rows("auditLogs").where("action", "==", "STAFF_ORDER_SUBMITTED").get()).size).toBe(1);
});
