import { test, expect } from "../fixtures";
import { createVenue } from "../emulator";
import { clearSettledTable, clearingVisitId, code, collect, diner, line, open, phone, review, scope, stationActor, task, visit } from "../journey";

test.use({ dishes: ["starter"] });

test("28 R08 R19 refresh retains unsent draft and one guest", async ({ gaia }) => {
  const { session } = await open(gaia);
  const page = await phone(gaia);
  await review(page);
  const saved = await gaia.rows("draftCarts").get();
  expect(saved.size).toBe(1);
  expect(saved.docs[0].get("lines")).toMatchObject([{ menuItemId: gaia.items.starter, quantity: 1 }]);
  await gaia.capture(page, "before-refresh");
  await page.reload();
  await page.locator("#guest-display-name, #guest-chat").first().waitFor();
  if (await page.locator("#guest-display-name").isVisible()) {
    await expect(page.locator("#guest-display-name")).toHaveValue("Dana");
    await page.locator('.guest-join-card button[type="submit"]').click();
  }
  await page.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
  await expect(page.locator("#guest-order")).toContainText("Hummus");
  await gaia.capture(page, "restored-draft");
  await expect(page.getByRole("button", { name: "Confirm and send" })).toBeEnabled();
  expect((await session.collection("participants").get()).size).toBe(1);
  expect((await gaia.rows("orders").get()).size).toBe(0);
});

test("32 R71 restaurant palette reaches guest and paired kitchen", async ({ gaia }) => {
  await gaia.restaurant.update({ themeId: "forest-gold" });
  await open(gaia);
  const guest = await phone(gaia);
  const kitchen = await gaia.station("kitchen");
  for (const page of [guest, kitchen]) await expect(page.locator("html")).toHaveAttribute("data-palette", "forest-gold");
  await gaia.capture(guest, "forest-guest");
  await gaia.capture(kitchen, "forest-kitchen");
});

for (const [id, locale, language, dir, menu] of [
  ["33", "he", "עברית", "rtl", "תפריט"], ["34", "en", "English", "ltr", "Menu"],
  ["35", "ar", "العربية", "rtl", "القائمة"],
] as const) {
  test(`${id} R07 R09 ${locale} remains selected through join and refresh`, async ({ gaia }) => {
    const { session } = await open(gaia);
    const page = await gaia.scan("fr");
    await gaia.join(page, "Dana", language);
    await expect(page.locator("main")).toHaveAttribute("dir", dir);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.locator(".guest-topnav button").nth(1)).toContainText(menu);
    await page.reload();
    await page.locator("#guest-display-name, #guest-chat").first().waitFor();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    expect(await page.evaluate(() => localStorage.getItem("voice-iot-locale"))).toBe(locale);
    expect((await session.collection("participants").get()).size).toBe(1);
  });
}

test("39 R01 foreign tenant is unavailable to owner and shift manager", async ({ gaia }) => {
  const foreign = await createVenue([]);
  try {
    for (const role of ["owner", "manager"] as const) {
      const staff = await gaia.actor(role);
      await staff.call("getBranchFloor", scope(gaia));
      await expect(staff.call("getBranchFloor", {
        restaurantId: foreign.restaurantId, branchId: foreign.branchId,
      })).rejects.toMatchObject(code("permission-denied"));
      await expect(staff.call("openTableSession", { tableId: foreign.tableId, guestLimit: 2 }))
        .rejects.toMatchObject(code("permission-denied"));
    }
    expect((await foreign.table.get()).get("activeTableSessionId")).toBeNull();
  } finally {
    await foreign.cleanup();
  }
});

test("40 R01 R08 shift manager and guest cannot cross branch/session", async ({ gaia }) => {
  const { manager, sessionId } = await visit(gaia);
  const { restaurantId } = gaia;
  const branchId = `${restaurantId}-other`;
  await gaia.table.firestore.doc(`branches/${branchId}`).create({ restaurantId, branchId, name: "Other", active: true });
  await expect(manager.call("getBranchFloor", { restaurantId, branchId })).rejects.toMatchObject(code("permission-denied"));
  const notJoined = await gaia.actor();
  await expect(notJoined.call("getGuestTableBill", { sessionId })).rejects.toMatchObject(code("permission-denied"));
  expect((await gaia.rows("orders").get()).empty).toBe(true);
});

test("42 R20 R74 delayed confirm disables resubmission until acknowledged", async ({ gaia }) => {
  await open(gaia);
  const page = await phone(gaia);
  const button = await review(page);
  let release!: () => void;
  let submissions = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/europe-west1/submitGuestOrder", async route => {
    if (route.request().method() === "POST") {
      submissions++;
      await gate;
    }
    await route.fallback();
  });
  try {
    await button.click();
    await expect.poll(() => submissions).toBe(1);
    await expect(page.getByRole("button", { name: /Sending/i })).toBeDisabled();
    expect((await gaia.rows("orders").get()).empty).toBe(true);
  } finally {
    release();
  }
  await expect.poll(async () => (await gaia.rows("orders").get()).size).toBe(1);
  expect(submissions).toBe(1);
});

test("43 R10 R13 simulated chat suggestion stays unsent until explicit review", async ({ gaia }) => {
  await open(gaia);
  const page = await phone(gaia);
  const prompt = "Add one hummus";
  const reply = "Hummus added to your draft.";
  let sent = "";
  await page.route("**/europe-west1/askGuestMenuAssistant", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    sent = route.request().postDataJSON().data.message;
    await route.fulfill({ json: { result: { reply, unsentCart: [line(gaia, "starter")], orderSubmitted: false } } });
  });
  await page.route("**/europe-west1/speakGuestMenuReply", route => route.fulfill({ json: { result: { audio: null } } }));
  await page.locator("#guest-question").fill(prompt);
  await page.locator(".guest-chat-send").click();
  await expect(page.locator("#guest-chat")).toContainText(reply);
  expect(sent).toBe(prompt);
  await expect(page.locator(".guest-chat-order")).toContainText("Hummus");
  await gaia.capture(page, "chat-draft");
  expect((await gaia.rows("orders").get()).empty).toBe(true);
});

test("44 R11 R19 voice tool simulation adds, reviews and explicitly sends", async ({ gaia }) => {
  await gaia.restaurant.firestore.doc(`restaurantAiConfigs/${gaia.restaurant.id}`).update({ enabled: true });
  const { guest, sessionId } = await visit(gaia);
  const tool = (name: string, args: object) => guest.call("executeGuestLiveVoiceTool", { sessionId, name, args, language: "en" });
  // Voice is on unless the restaurant explicitly sets voiceEnabled to false.
  expect(await tool("get_order_draft", {})).toMatchObject({ ok: true, cart: { lines: [] } });
  await gaia.restaurant.update({ voiceEnabled: false });
  await expect(tool("get_order_draft", {})).rejects.toMatchObject(code("failed-precondition"));
  await gaia.restaurant.update({ voiceEnabled: true });
  const add = (guestUtterance: string) => tool("add_order_item", {
    guestUtterance, guestConfirmed: true, menuItemId: gaia.items.starter, quantity: 1, modifierOptionIds: [],
  });
  const added = await add("Add hummus");
  expect.soft(added, "plain English imperative: Add hummus").toMatchObject({ ok: true, sentToKitchen: false });
  // Keep the failed utterance visible while also exercising review and submission.
  if (added.ok === false) {
    expect(await tool("get_order_draft", {})).toMatchObject({ cart: { lines: [] } });
    expect(await add("Add the hummus")).toMatchObject({ ok: true, sentToKitchen: false });
  }
  expect(await tool("get_order_draft", {})).toMatchObject({ cart: { lines: [expect.objectContaining({ quantity: 1 })] } });
  expect((await gaia.rows("orders").get()).empty).toBe(true);
  expect(await tool("submit_order", { guestConfirmed: true, guestUtterance: "Yes, send the order" }))
    .toMatchObject({ ok: true, sentToKitchen: true });
  expect((await gaia.rows("orders").get()).size).toBe(1);
  expect((await guest.bill()).grossTotalMinor).toBe(3200);
});

test("45 R11 R13 ambiguous speech does not submit or erase a draft", async ({ gaia }) => {
  await gaia.restaurant.firestore.doc(`restaurantAiConfigs/${gaia.restaurant.id}`).update({ enabled: true });
  await gaia.restaurant.update({ voiceEnabled: true });
  const { guest, sessionId } = await visit(gaia);
  await guest.save([line(gaia, "starter")]);
  const result = await guest.call("executeGuestLiveVoiceTool", {
    sessionId, name: "submit_order", language: "en", args: { guestConfirmed: true, guestUtterance: "I might want something else" },
  });
  expect(result).toMatchObject({ ok: false, sentToKitchen: false });
  expect((await gaia.rows("orders").get()).empty).toBe(true);
  expect((await gaia.rows("draftCarts").get()).docs[0].get("lines")).toHaveLength(1);
});

test.describe("two diners", () => {
  test.use({ dishes: ["starter", "drink"] });
  test("46 R20 R38 R42 R44 R47 multi-guest mixed settlement and turnover", async ({ gaia }) => {
    const { guest, manager, session, sessionId } = await visit(gaia);
    const other = await diner(gaia, "Mia");
    const first = await guest.order(["starter"]);
    const second = await other.order(["drink"]);
    expect((await guest.bill()).grossTotalMinor).toBe(4400);
    expect((await other.bill()).grossTotalMinor).toBe(4400);
    const runner = await stationActor(gaia, manager, "RUNNERS");
    await other.call("requestGuestService", { sessionId, kind: "WATER" });
    const water = (await session.collection("serviceRequests").get()).docs[0];
    expect(water.data()).toMatchObject({ status: "PENDING", authUid: other.uid });
    await runner.call("completeTableServiceRequest", { sessionId, requestId: water.id });
    expect((await water.ref.get()).get("status")).toBe("COMPLETED");
    for (const [order, course, mode] of [[first, "starter", "KITCHEN"], [second, "drink", "BAR"]] as const) {
      const board = await stationActor(gaia, manager, mode);
      const ref = await task(gaia, order.orderId, course);
      await board.call("advancePreparationTask", { taskId: ref.id, status: "READY" });
      await runner.call("advancePreparationTask", { taskId: ref.id, status: "SERVED" });
      expect((await ref.get()).get("status")).toBe("SERVED");
    }
    const order = (await gaia.rows("orders").get()).docs.find(row => row.id === first.orderId)!;
    await guest.call("completeGuestCheckout", {
      sessionId, providerId: "demo", last4: "4242", billAmountMinor: 3200, idempotencyKey: crypto.randomUUID(),
      selections: [{ orderId: first.orderId, lineId: order.get("lines")[0].lineId, quantity: 1 }],
    });
    expect((await other.bill()).outstandingMinor).toBe(1200);
    const { intentId } = await other.cash(1200);
    await collect(runner, sessionId, intentId, 1200);
    expect((await session.get()).data()).toMatchObject({ paidMinor: 4400, outstandingMinor: 0, reservedMinor: 0 });
    expect((await gaia.rows("payments").get()).docs.map(row => row.get("method")).sort()).toEqual(["CASH", "DEMO_CARD"]);
    expect((await gaia.table.get()).get("seatingStatus")).toBe("NEEDS_CLEARING");
    expect(await clearingVisitId(gaia)).toBe(sessionId);
    await clearSettledTable(gaia, runner);
    expect((await gaia.table.get()).get("seatingStatus")).toBe("FREE");
    const next = await open(gaia);
    expect(next.sessionId).not.toBe(sessionId);
    const arrival = await diner(gaia, "Sam");
    expect(await arrival.bill()).toMatchObject({ orders: [], grossTotalMinor: 0, paidMinor: 0 });
    expect((await next.session.collection("participants").get()).size).toBe(1);
  });
});
