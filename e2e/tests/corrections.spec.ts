import { randomUUID } from "node:crypto";
import { expect, test, type Gaia } from "../fixtures";
import { code, collect, diner, entry, line, stationActor, visit, open, phone } from "../journey";

async function sentLine(g: Gaia, orderId: string) {
  const order = await g.table.firestore.doc(`orders/${orderId}`).get();
  const lineId = String(order.get("lines")?.[0]?.lineId ?? "");
  expect(lineId).toBeTruthy();
  return { orderId, lineId };
}

test("IMP-50 cash-only bill selects a diner and opens payment in English and Hebrew", async ({ gaia }) => {
  await gaia.restaurant.update({ paymentProviderId: "none" });
  await open(gaia);
  const ben = await diner(gaia, "Ben");
  await ben.order(["starter"]);
  const guest = await phone(gaia);
  await guest.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
  await guest.getByRole("button", { name: /Pay remaining balance/ }).click();
  await expect(guest.locator(".guest-pay-method")).toContainText("Call runner for Cash");
  await guest.locator(".guest-pay-method .guest-back").click();
  await guest.getByRole("button", { name: "Pay for others" }).click();
  await guest.getByRole("checkbox", { name: "Select all payable items for Ben" }).check();
  const selected = guest.locator(".guest-separate-bill");
  await expect(selected).toContainText("32.00");
  await expect(selected.getByRole("button")).toHaveCount(1);
  await guest.locator(".guest-chat-settings summary").click();
  await guest.getByRole("button", { name: "עברית", exact: true }).first().click();
  await expect(guest.getByRole("checkbox", { name: "בחירת כל הפריטים לתשלום עבור Ben" })).toBeChecked();
  await selected.getByRole("button").click();
  await expect(guest.locator(".guest-pay-method")).toBeVisible();
});

test.describe("cash undo", () => {
  test.use({ dishes: ["starter"] });

  test("49 R43 runner cash undo restores outstanding and does not double-reverse", async ({ gaia }) => {
    const { manager, guest, sessionId, session } = await visit(gaia);
    await guest.order(["starter"]);
    expect((await guest.bill()).outstandingMinor).toBe(3200);
    const runner = await stationActor(gaia, manager, "RUNNERS");
    const { intentId } = await guest.cash();
    const collected = await collect(runner, sessionId, intentId);
    expect(collected.paymentId).toBeTruthy();
    expect((await session.get()).data()).toMatchObject({ paidMinor: 3200, outstandingMinor: 0 });
    expect((await guest.bill()).outstandingMinor).toBe(0);

    const undo = { action: "UNDO_CASH", sessionId, paymentId: collected.paymentId };
    const reversed = await runner.call("recordStaffPayment", undo);
    expect(reversed).toMatchObject({ paymentId: collected.paymentId, alreadyReversed: false });
    expect(reversed.intentId).toEqual(expect.any(String));
    expect((await session.get()).data()).toMatchObject({ paidMinor: 0, outstandingMinor: 3200, reservedMinor: 3200 });
    expect((await guest.bill()).outstandingMinor).toBe(3200);
    expect((await gaia.rows("payments").get()).docs.map(row => row.data())).toEqual([
      expect.objectContaining({ method: "CASH", billAmountMinor: 3200, status: "REVERSED" }),
    ]);
    const openCash = (await guest.bill()).cashRequests ?? [];
    expect(openCash).toEqual([expect.objectContaining({ intentId: reversed.intentId, billAmountMinor: 3200 })]);

    const replay = await runner.call("recordStaffPayment", undo);
    expect(replay).toMatchObject({ paymentId: collected.paymentId, alreadyReversed: true, intentId: reversed.intentId });
    expect((await session.get()).data()).toMatchObject({ paidMinor: 0, outstandingMinor: 3200, reservedMinor: 3200 });
    expect((await guest.bill()).outstandingMinor).toBe(3200);
    expect((await gaia.rows("payments").get()).size).toBe(1);
    expect((await gaia.rows("paymentIntents").where("status", "==", "OPEN").get()).size).toBe(1);
  });
});

test.describe("shared drafts", () => {
  test.use({ dishes: ["shared"] });

  test("50 R31 R38 shared draft allocation splits exactly and locks after a paid share", async ({ gaia }) => {
    const { guest, sessionId } = await visit(gaia);
    const other = await diner(gaia, "Mia");
    const bill = await guest.bill();
    expect(bill.sharedDraftsEnabled).toBe(true);
    await expect(guest.save([line(gaia, "shared", {
      shared: true, allocationMode: "SUBSET", allocationParticipantIds: ["not-at-this-table"],
    })])).rejects.toMatchObject(code("invalid-argument"));

    await guest.save([line(gaia, "shared", { shared: true, allocationMode: "ALL" })]);
    const saved = await gaia.rows("draftCarts").get();
    expect(saved.docs[0].get("lines")).toEqual([expect.objectContaining({
      menuItemId: gaia.items.shared, shared: true, allocationMode: "ALL",
    })]);
    const submitted = await guest.submit();
    const orders = await gaia.rows("orders").get();
    expect(orders.size).toBe(1);
    expect(orders.docs[0].data()).toMatchObject({ shared: true, allocationMode: "ALL" });
    expect(submitted.orderId).toBe(orders.docs[0].id);

    const split = (await guest.bill()).orders.find(order => order.shared)?.lines[0]?.shares ?? [];
    expect(split.map(share => share.amountMinor).sort((a, b) => b - a)).toEqual([2000, 2000]);
    expect(split.reduce((sum, share) => sum + share.amountMinor, 0)).toBe(4000);
    expect((await other.bill()).grossTotalMinor).toBe(4000);

    await guest.call("setSharedDishAllocation", {
      sessionId, orderId: submitted.orderId, mode: "SUBSET", participantIds: [guest.uid],
    });
    const subset = (await other.bill()).orders.find(order => order.shared)?.lines[0]?.shares ?? [];
    expect(subset).toEqual([expect.objectContaining({ participantId: guest.uid, amountMinor: 4000, status: "OPEN" })]);

    await guest.call("setSharedDishAllocation", {
      sessionId, orderId: submitted.orderId, mode: "ALL", participantIds: [],
    });
    const sharedLine = (await guest.bill()).orders.find(order => order.shared)?.lines[0];
    const restored = sharedLine?.shares ?? [];
    expect(restored.reduce((sum, share) => sum + share.amountMinor, 0)).toBe(4000);
    const own = restored.find(share => share.participantId === guest.uid);
    expect(own?.amountMinor).toBe(2000);
    expect(sharedLine?.lineId).toBeTruthy();
    await guest.call("createGuestPaymentRequest", {
      sessionId, idempotencyKey: randomUUID(), billAmountMinor: 2000, tipAmountMinor: 0,
      selections: [{ orderId: submitted.orderId, lineId: sharedLine!.lineId, shareParticipantId: guest.uid, quantity: 1 }],
    });
    await expect(other.call("setSharedDishAllocation", {
      sessionId, orderId: submitted.orderId, mode: "SUBSET", participantIds: [other.uid],
    })).rejects.toMatchObject(code("failed-precondition"));
    expect((await gaia.rows("orders").get()).docs[0].get("allocationMode")).toBe("ALL");
  });
});

test.describe("complaints and remakes", () => {
  test.use({ dishes: ["starter"] });

  test("QA-12 cold dish remake reaches stations and pricing updates the bill", async ({ gaia }) => {
    await open(gaia);
    const guest = await phone(gaia);
    const nav = guest.getByRole("navigation");
    await nav.getByRole("button", { name: "Menu", exact: true }).click();
    await guest.locator(".guest-item").filter({ hasText: "Hummus" }).getByRole("button", { name: /Add$/ }).click();
    await guest.getByRole("button", { name: "Review", exact: true }).click();
    await guest.getByRole("button", { name: "Confirm and send" }).click();
    await expect.poll(async () => (await gaia.rows("orders").get()).size).toBe(1);
    await nav.getByRole("button", { name: "Chat", exact: true }).click();
    await guest.locator("#guest-question").fill("My dish is cold");
    await guest.getByRole("button", { name: "Send", exact: true }).click();
    await guest.locator('[name="chat-complaint-dish"]').check();
    await guest.getByRole("button", { name: "Ask for a remake" }).click();
    await expect(guest.getByText("Your remake request has been sent.")).toBeVisible();
    const runner = await gaia.station("runners");
    await expect(runner.locator(".station-list button").filter({ hasText: "My dish is cold" })).toBeVisible();
    const kitchen = await gaia.station("kitchen");
    await expect(kitchen.locator(".station-ticket-grid .is-remake")).toContainText("חומוס");
    const manager = await gaia.staff();
    await manager.getByRole("button", { name: /^Approvals/ }).click();
    const card = manager.locator(".station-job.is-remake");
    await expect(card).toContainText("Dana");
    await card.locator("input").fill("Second dish");
    await card.getByRole("button", { name: "Charge twice" }).click();
    await expect(card).toHaveCount(0);
    await nav.getByRole("button", { name: /Bill/ }).click();
    await expect(guest.locator("body")).toContainText("64.00");
  });

  async function remakeFromGuest(g: Gaia) {
    const party = await visit(g);
    const { orderId } = await party.guest.order(["starter"]);
    const dish = await sentLine(g, orderId);
    expect((await party.guest.bill()).outstandingMinor).toBe(3200);
    const complaint = await party.guest.call("requestGuestComplaint", {
      sessionId: party.sessionId, kind: "COLD", note: "cold hummus", remakeRequested: true, ...dish,
    });
    expect(complaint.remakeId).toEqual(expect.any(String));
    const remake = await g.table.firestore.doc(`preparationTasks/${complaint.taskId}`).get();
    expect(remake.data()).toMatchObject({ remake: true, pinned: true, status: "PENDING", remakeCharge: null });
    const replay = await party.guest.call("requestGuestComplaint", {
      sessionId: party.sessionId, kind: "COLD", note: "cold hummus", remakeRequested: true, ...dish,
    });
    expect(replay.remakeId).toBe(complaint.remakeId);
    return { ...party, ...dish, remakeId: complaint.remakeId as string };
  }

  test("IMP-41 paid remake shows its price and blocks a waiver on both screens", async ({ gaia }) => {
    const { guest, session } = await remakeFromGuest(gaia);
    await guest.demo();
    expect((await session.get()).get("status")).toBe("OPEN");
    const page = await gaia.staff();
    await page.locator(".floor-table").filter({ hasText: "12" }).click();
    const floor = page.locator(".floor-section").filter({ hasText: "Complaints and remakes" });
    await expect(floor).toContainText("Dana");
    await expect(floor).toContainText("cold hummus");
    await expect(floor).toContainText("32.00");
    await floor.locator("input").fill("Paid");
    await expect(floor.getByRole("button", { name: "No charge" })).toBeDisabled();
    await expect(floor.getByRole("button", { name: "Charge twice" })).toBeEnabled();
    await page.getByRole("button", { name: /^Approvals/ }).click();
    const card = page.locator(".station-job.is-remake");
    await expect(card).toContainText("32.00");
    await expect(card).toContainText("cannot be waived");
    await card.locator("input").fill("Paid");
    await expect(card.getByRole("button", { name: "No charge" })).toBeDisabled();
    await page.getByRole("button", { name: "עברית", exact: true }).first().click();
    await expect(card).toContainText("אי אפשר לבטל את החיוב");
    await expect(card.getByRole("button", { name: "ללא חיוב" })).toBeDisabled();
    await gaia.capture(page, "paid-remake");
  });

  test("51 R35 R36 R37 guest complaint remake priced ONCE keeps one charge", async ({ gaia }) => {
    const { manager, guest, sessionId, remakeId, session } = await remakeFromGuest(gaia);
    await expect(manager.call("priceRemake", { sessionId, remakeId, charge: "ONCE", reason: "  " }))
      .rejects.toMatchObject(code("invalid-argument"));
    const priced = await manager.call("priceRemake", { sessionId, remakeId, charge: "ONCE", reason: "kitchen remake" });
    expect(priced).toMatchObject({ remakeId, charge: "ONCE", chargeMinor: 0, alreadyPriced: false });
    expect((await guest.bill()).outstandingMinor).toBe(3200);
    expect((await session.get()).get("grossTotalMinor")).toBe(3200);
    const again = await manager.call("priceRemake", { sessionId, remakeId, charge: "ONCE", reason: "kitchen remake" });
    expect(again).toMatchObject({ alreadyPriced: true, charge: "ONCE" });
    await expect(manager.call("priceRemake", { sessionId, remakeId, charge: "TWICE", reason: "changed mind" }))
      .rejects.toMatchObject(code("failed-precondition"));
    expect((await guest.bill()).outstandingMinor).toBe(3200);
    expect((await gaia.rows("auditLogs").where("action", "==", "REMAKE_PRICED").get()).size).toBe(1);
  });

  test("52 R35 R36 R37 staff remake priced TWICE adds the replacement charge", async ({ gaia }) => {
    const { manager, guest, sessionId } = await visit(gaia);
    const { orderId } = await guest.order(["starter"]);
    const dish = await sentLine(gaia, orderId);
    const remake = await manager.call("requestRemake", { sessionId, note: "wrong dish", kind: "WRONG", ...dish });
    expect(remake.remakeId).toEqual(expect.any(String));
    const priced = await manager.call("priceRemake", {
      sessionId, remakeId: remake.remakeId, charge: "TWICE", reason: "charge remake",
    });
    expect(priced).toMatchObject({ charge: "TWICE", chargeMinor: 3200, alreadyPriced: false });
    expect((await guest.bill()).outstandingMinor).toBe(6400);
    expect((await guest.bill()).grossTotalMinor).toBe(6400);
    await expect(manager.call("priceRemake", { sessionId, remakeId: remake.remakeId, charge: "NONE", reason: "later write-off" }))
      .rejects.toMatchObject(code("failed-precondition"));
    expect((await guest.bill()).outstandingMinor).toBe(6400);
  });

  test("53 R35 R36 R37 remake priced NONE writes off the original dish once", async ({ gaia }) => {
    const { manager, guest, sessionId, remakeId } = await remakeFromGuest(gaia);
    const priced = await manager.call("priceRemake", { sessionId, remakeId, charge: "NONE", reason: "comp the dish" });
    expect(priced).toMatchObject({ remakeId, charge: "NONE", alreadyPriced: false });
    expect(priced.chargeMinor).toBe(-3200);
    expect((await guest.bill()).outstandingMinor).toBe(0);
    expect((await guest.bill()).grossTotalMinor).toBe(0);
    const replay = await manager.call("priceRemake", { sessionId, remakeId, charge: "NONE", reason: "comp the dish" });
    expect(replay).toMatchObject({ alreadyPriced: true, charge: "NONE" });
    expect((await guest.bill()).outstandingMinor).toBe(0);
  });
});

test.describe("move table", () => {
  test.use({ dishes: ["starter"], extraTable: true });

  test("54 R58 R60 move table keeps the same visit, bill and orders", async ({ gaia }) => {
    expect(gaia.extraTableId).toBeTruthy();
    expect(gaia.extraTable).toBeTruthy();
    const { manager, guest, sessionId, session } = await visit(gaia);
    const { orderId } = await guest.order(["starter"]);
    expect((await guest.bill()).outstandingMinor).toBe(3200);
    const moved = await manager.call("seatWaitlistParty", {
      action: "MOVE_TABLE", sessionId, fromTableId: gaia.tableId, toTableId: gaia.extraTableId,
    });
    expect(moved).toMatchObject({ sessionId, fromTableId: gaia.tableId, toTableId: gaia.extraTableId });
    expect((await gaia.table.get()).data()).toMatchObject({ seatingStatus: "FREE", activeTableSessionId: null });
    expect((await gaia.extraTable!.get()).data()).toMatchObject({ seatingStatus: "SEATED", activeTableSessionId: sessionId });
    expect((await session.get()).data()).toMatchObject({
      tableId: gaia.extraTableId, tableLabel: "14", movedFromTableId: gaia.tableId, status: "OPEN",
      outstandingMinor: 3200, paidMinor: 0,
    });
    const movedOrder = (await gaia.rows("orders").get()).docs[0];
    expect(movedOrder.id).toBe(orderId);
    expect(movedOrder.data()).toMatchObject({ tableId: gaia.extraTableId, movedFromTableId: gaia.tableId });
    expect((await guest.bill()).outstandingMinor).toBe(3200);
    expect((await session.collection("participants").get()).size).toBe(1);
    await expect(guest.call("joinOrCreateTableSession", entry(gaia, "Dana"))).rejects.toMatchObject(code("failed-precondition"));
    const dest = await gaia.actor();
    const joined = await dest.call("joinOrCreateTableSession", {
      publicToken: new URL(gaia.extraGuestUrl).pathname.split("/").pop(), displayName: "Dana", language: "en",
    });
    expect(joined.session.id).toBe(sessionId);
    expect((await dest.call("getGuestTableBill", { sessionId })).outstandingMinor).toBe(3200);
  });

  test("55 R58 R60 occupied destination cannot take a moved party", async ({ gaia }) => {
    const { manager, guest, sessionId, session } = await visit(gaia);
    await guest.order(["starter"]);
    await manager.call("openTableSession", { tableId: gaia.extraTableId, guestLimit: 2 });
    await expect(manager.call("seatWaitlistParty", {
      action: "MOVE_TABLE", sessionId, fromTableId: gaia.tableId, toTableId: gaia.extraTableId,
    })).rejects.toMatchObject(code("failed-precondition"));
    expect((await gaia.table.get()).get("activeTableSessionId")).toBe(sessionId);
    expect((await session.get()).get("tableId")).toBe(gaia.tableId);
    expect((await guest.bill()).outstandingMinor).toBe(3200);
    expect((await gaia.rows("tableSessions").where("status", "==", "OPEN").get()).size).toBe(2);
  });
});
