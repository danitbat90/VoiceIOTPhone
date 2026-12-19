import { randomUUID } from "node:crypto";
import { expect, test, type Gaia } from "../fixtures";
import { clearSettledTable, clearingVisitId, code, collect, deliver, diner, line, payPage, scope, stationActor, visit } from "../journey";

test.use({ dishes: ["starter"] });

async function owing(g: Gaia) {
  const party = await visit(g);
  const { orderId } = await party.guest.order(["starter"]);
  expect((await party.guest.bill()).outstandingMinor).toBe(3200);
  return { ...party, orderId };
}

async function checkout(g: Gaia) {
  const { page, method, session } = await payPage(g);
  await method.getByRole("button", { name: /card/i }).click();
  const form = page.locator(".guest-card-form");
  await expect(form).toBeVisible();
  await expect(form.locator("input")).toHaveCount(0);
  await expect(form).toContainText(/demo|simulation|simulated/i);
  return { page, form, session, pay: form.locator('button[type="submit"]') };
}

test("01 R05 R20 R42 R47 R55 R57 open, serve, collect, auto-close and clear", async ({ gaia }) => {
  const { manager, sessionId, guest, orderId, session } = await owing(gaia);
  const runner = await deliver(gaia, manager, orderId);
  await expect(manager.call("clearTable", { tableId: gaia.tableId, clearingSessionId: sessionId })).rejects.toMatchObject(code("failed-precondition"));
  const { intentId } = await guest.cash();
  await collect(runner, sessionId, intentId);
  expect((await session.get()).data()).toMatchObject({ paidMinor: 3200, outstandingMinor: 0 });
  await expect.poll(async () => (await gaia.table.get()).get("seatingStatus"), { timeout: 6000 }).toBe("NEEDS_CLEARING");
  expect(await clearingVisitId(gaia)).toBe(sessionId);
  await clearSettledTable(gaia, runner);
  expect((await gaia.table.get()).data()).toMatchObject({ seatingStatus: "FREE", activeTableSessionId: null });
});

test("19 R39 R44 demo success settles exactly one amount with a receipt", async ({ gaia }) => {
  const { page, pay, session } = await checkout(gaia);
  await pay.click();
  await expect(page.locator(".guest-receipt")).toContainText("32.00");
  await gaia.capture(page, "demo-receipt");
  expect((await session.get()).get("outstandingMinor")).toBe(0);
  const payments = await gaia.rows("payments").get();
  expect(payments.size).toBe(1);
  expect(payments.docs[0].data()).toMatchObject({ method: "DEMO_CARD", billAmountMinor: 3200 });
});

test("20 R44 cancel demo leaves full balance and no reservation", async ({ gaia }) => {
  const { form, session } = await checkout(gaia);
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(form).toBeHidden();
  expect((await session.get()).data()).toMatchObject({ outstandingMinor: 3200, reservedMinor: 0 });
  expect((await gaia.rows("payments").get()).empty).toBe(true);
});

test("21 R44 R45 explicit simulated decline offers recovery without recording payment", async ({ gaia }) => {
  const { page, form, session } = await checkout(gaia);
  await gaia.capture(page, "demo-options");
  await form.getByRole("button", { name: /fail|declin/i }).click({ timeout: 3000 });
  await expect(page.getByText(/try again|retry|declined/i).first()).toBeVisible();
  expect((await session.get()).data()).toMatchObject({ outstandingMinor: 3200, reservedMinor: 0 });
  expect((await gaia.rows("payments").get()).empty).toBe(true);
  await form.getByRole("button", { name: /retry|try again/i }).click();
  await expect(page.locator(".guest-receipt")).toContainText("32.00");
  expect((await gaia.rows("payments").get()).size).toBe(1);
});

test("22 R44 R45 retry after a simulated transport failure records exactly once", async ({ gaia }) => {
  const { page, pay, session } = await checkout(gaia);
  // Fail the first POST before forwarding it. Never block the CORS preflight.
  const endpoint = "**/europe-west1/completeGuestCheckout";
  let failed = false;
  await page.route(endpoint, async route => {
    if (route.request().method() !== "POST" || failed) return route.fallback();
    failed = true;
    await route.abort("failed");
  });
  await pay.click();
  await expect.poll(() => failed).toBe(true);
  await expect(page.getByRole("alert").first()).toBeVisible({ timeout: 5000 });
  expect((await session.get()).get("outstandingMinor")).toBe(3200);
  expect((await gaia.rows("payments").get()).empty).toBe(true);
  if (!await pay.isVisible()) await page.locator(".guest-pay-method").getByRole("button", { name: /card/i }).click();
  await pay.click();
  await expect(page.locator(".guest-receipt")).toContainText("32.00");
  expect((await gaia.rows("payments").get()).size).toBe(1);
});

test("23 R41 disabled methods cannot be invoked by a stale client", async ({ gaia }) => {
  const { guest, session } = await owing(gaia);
  await gaia.restaurant.update({ paymentProviderId: "none", cashPaymentsEnabled: false });
  expect((await guest.bill()).checkout.mode).toBe("none");
  await expect(guest.demo()).rejects.toMatchObject(code("failed-precondition"));
  await expect(guest.cash()).rejects.toMatchObject(code("failed-precondition"));
  expect((await session.get()).data()).toMatchObject({ paidMinor: 0, reservedMinor: 0 });
  expect((await gaia.rows("payments").get()).empty).toBe(true);
});

test("24 R40 R42 cash locks the balance and cancellation permits demo", async ({ gaia }) => {
  const { guest, session } = await owing(gaia);
  const { intentId } = await guest.cash();
  expect((await session.get()).data()).toMatchObject({ reservedMinor: 3200, sharedPayableMinor: 0 });
  await expect(guest.demo()).rejects.toMatchObject(code("failed-precondition"));
  await guest.call("cancelGuestPaymentRequest", { intentId });
  expect((await session.get()).get("reservedMinor")).toBe(0);
  expect((await guest.demo()).outstandingMinor).toBe(0);
});

test("25 R42 two runner taps have a single financial effect", async ({ gaia }) => {
  const { manager, guest, sessionId, session } = await owing(gaia);
  const runner = await stationActor(gaia, manager, "RUNNERS");
  const { intentId } = await guest.cash();
  const first = await collect(runner, sessionId, intentId);
  const replay = await collect(runner, sessionId, intentId);
  expect(first.paymentId).toBeTruthy();
  expect(replay.paymentId).toBe(first.paymentId);
  expect((await gaia.rows("payments").get()).size).toBe(1);
  expect((await session.get()).data()).toMatchObject({ paidMinor: 3200, reservedMinor: 0 });
});

test("26 R40 simultaneous table payments have one winner", async ({ gaia }) => {
  const { guest, session } = await owing(gaia);
  const other = await diner(gaia, "Mia");
  const results = await Promise.allSettled([guest.demo(), other.demo()]);
  expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
  expect(results.find(r => r.status === "rejected")).toMatchObject({ reason: code("failed-precondition") });
  expect((await gaia.rows("payments").get()).size).toBe(1);
  expect((await session.get()).get("paidMinor")).toBe(3200);
});

test("27 R40 collection versus cancellation has a coherent outcome", async ({ gaia }) => {
  const { manager, guest, sessionId, session } = await owing(gaia);
  const runner = await stationActor(gaia, manager, "RUNNERS");
  const { intentId } = await guest.cash();
  const [collected, cancelled] = await Promise.allSettled([
    collect(runner, sessionId, intentId), guest.call("cancelGuestPaymentRequest", { intentId }),
  ]);
  expect([collected.status, cancelled.status].sort()).toEqual(["fulfilled", "rejected"]);
  const paid = collected.status === "fulfilled";
  expect((await gaia.rows("payments").get()).size).toBe(paid ? 1 : 0);
  expect((await session.get()).data()).toMatchObject({ reservedMinor: 0, paidMinor: paid ? 3200 : 0, outstandingMinor: paid ? 0 : 3200 });
});

async function turnover(g: Gaia) {
  const party = await owing(g);
  const { guest, manager, orderId, session, sessionId } = party;
  await deliver(g, manager, orderId);
  await guest.demo();
  // Explicit close isolates reopening from the separate auto-close requirement in 01.
  if ((await session.get()).get("status") === "OPEN") await manager.call("closeTableSession", { sessionId, mode: "NORMAL" });
  expect((await g.table.get()).get("seatingStatus")).toBe("NEEDS_CLEARING");
  expect(await clearingVisitId(g)).toBe(sessionId);
  await clearSettledTable(g, manager);
  expect((await g.table.get()).get("seatingStatus")).toBe("FREE");
  return party;
}

test("36 R05 R47 cleared table requires a new staff opening", async ({ gaia }) => {
  const { manager, sessionId } = await turnover(gaia);
  await expect(diner(gaia, "New")).rejects.toMatchObject(code("failed-precondition"));
  const next = await manager.call("openTableSession", { tableId: gaia.tableId, guestLimit: 2 });
  expect(next.sessionId).not.toBe(sessionId);
  const guest = await diner(gaia, "New");
  expect(guest.sessionId).toBe(next.sessionId);
  expect((await guest.bill()).orders).toHaveLength(0);
});

test("37 R08 R74 new party cannot inherit prior identity, cart or debt", async ({ gaia }) => {
  const { manager, guest, session } = await turnover(gaia);
  await manager.call("openTableSession", { tableId: gaia.tableId, guestLimit: 3 });
  const next = await diner(gaia, "Mia");
  await expect(guest.save([line(gaia, "starter")])).rejects.toMatchObject(code("failed-precondition"));
  const bill = await next.bill();
  expect(bill).toMatchObject({ grossTotalMinor: 0, paidMinor: 0, orders: [] });
  expect(JSON.stringify(bill)).not.toContain("Dana");
  expect((await session.get()).get("paidMinor")).toBe(3200);
});

test("38 R75–77 real report excludes demo revenue, quantities and VAT", async ({ gaia }) => {
  const { manager, guest, sessionId } = await owing(gaia);
  const runner = await stationActor(gaia, manager, "RUNNERS");
  await collect(runner, sessionId, (await guest.cash()).intentId);
  await guest.order(["starter"]);
  await guest.demo();
  const paymentTime = (await gaia.rows("payments").get()).docs[0].get("createdAt").toDate();
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jerusalem" }).format(paymentTime);
  const filter = { ...scope(gaia), date, shift: "ALL" };
  const report = await manager.call("getEndOfDayReport", filter);
  expect(report).toMatchObject({ cashMinor: 3200, salesMinor: 3200, vatMinor: Math.round(3200 * 18 / 118), countedMinor: null });
  expect.soft(report.dishes).toEqual([expect.objectContaining({ quantity: 1, amountMinor: 3200 })]);
  const counted = await manager.call("recordEndOfDayCashCount", { ...filter, countedMinor: 3100, note: "Drawer short" });
  expect(counted).toMatchObject({ expectedCashMinor: 3200, varianceMinor: -100, cashCount: { managerName: "QA Manager" } });
  expect((await gaia.rows("payments").get()).size).toBe(2);
});

test("41 R20 R40 replayed order and demo keys have one effect", async ({ gaia }) => {
  const { guest } = await visit(gaia);
  await guest.save([line(gaia, "starter")]);
  const key = randomUUID();
  const orders = await Promise.all([guest.submit(undefined, key), guest.submit(undefined, key)]);
  expect(orders[0].orderId).toBe(orders[1].orderId);
  expect((await gaia.rows("preparationTasks").get()).size).toBe(1);
  const paymentKey = randomUUID();
  const payment = await guest.demo(3200, paymentKey);
  expect((await guest.demo(3200, paymentKey)).paymentId).toBe(payment.paymentId);
  expect((await gaia.rows("payments").get()).size).toBe(1);
});

async function settledClearing(g: Gaia) {
  const party = await owing(g);
  await deliver(g, party.manager, party.orderId);
  await party.guest.demo();
  if ((await party.session.get()).get("status") === "OPEN") {
    await party.manager.call("closeTableSession", { sessionId: party.sessionId, mode: "NORMAL" });
  }
  await expect.poll(async () => (await g.table.get()).get("seatingStatus"), { timeout: 6000 }).toBe("NEEDS_CLEARING");
  expect(await clearingVisitId(g)).toBe(party.sessionId);
  return party;
}

test("47 R05 R47 omitted clearingSessionId cannot clear a settled table", async ({ gaia }) => {
  const { manager, sessionId } = await settledClearing(gaia);
  await expect(manager.call("clearTable", { tableId: gaia.tableId })).rejects.toMatchObject(code("invalid-argument"));
  expect((await gaia.table.get()).data()).toMatchObject({
    seatingStatus: "NEEDS_CLEARING", clearingSessionId: sessionId, activeTableSessionId: null,
  });
  await clearSettledTable(gaia, manager);
  expect((await gaia.table.get()).data()).toMatchObject({ seatingStatus: "FREE", activeTableSessionId: null });
});

test("48 R05 R47 stale clearingSessionId cannot clear a later visit", async ({ gaia }) => {
  const first = await settledClearing(gaia);
  const staleId = await clearingVisitId(gaia);
  expect(staleId).toBe(first.sessionId);
  await clearSettledTable(gaia, first.manager);
  expect((await gaia.table.get()).get("seatingStatus")).toBe("FREE");
  const next = await first.manager.call("openTableSession", { tableId: gaia.tableId, guestLimit: 2 });
  expect(next.sessionId).not.toBe(staleId);
  const guest = await diner(gaia, "Mia");
  const { orderId } = await guest.order(["starter"]);
  await deliver(gaia, first.manager, orderId);
  await guest.demo();
  const session = gaia.table.firestore.doc(`tableSessions/${next.sessionId}`);
  if ((await session.get()).get("status") === "OPEN") {
    await first.manager.call("closeTableSession", { sessionId: next.sessionId, mode: "NORMAL" });
  }
  await expect.poll(async () => (await gaia.table.get()).get("seatingStatus"), { timeout: 6000 }).toBe("NEEDS_CLEARING");
  expect(await clearingVisitId(gaia)).toBe(next.sessionId);
  await expect(first.manager.call("clearTable", { tableId: gaia.tableId, clearingSessionId: staleId }))
    .rejects.toMatchObject(code("failed-precondition"));
  expect((await gaia.table.get()).data()).toMatchObject({
    seatingStatus: "NEEDS_CLEARING", clearingSessionId: next.sessionId, activeTableSessionId: null,
  });
  await clearSettledTable(gaia, first.manager);
  expect((await gaia.table.get()).data()).toMatchObject({ seatingStatus: "FREE", activeTableSessionId: null });
});
