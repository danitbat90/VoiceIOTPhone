import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { Timestamp, getFirestore } from "firebase-admin/firestore";
import { recordManualStockOut } from "./branchStock.js";
import { getEndOfDayReport, recordEndOfDayCashCount } from "./endOfDayReport.js";
import { advancePreparationTask, approveGuestOrderLine, closeTableSession, recordStaffPayment } from "./phoneFloor.js";
import { saveGuestDraftCart, submitGuestOrder, submitStaffOrder } from "./phoneOrdering.js";
import { generateTableEntryToken, performGuestJoin, performOpenTableSession, TableSessionError } from "./tableSession.js";

import { performClearTable } from "./seating.js";

const EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (EMULATOR && getApps().length === 0) initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-voice-iot-waiter" });

function emulatorTest(name, fn) {
  test(name, { skip: EMULATOR ? false : "FIRESTORE_EMULATOR_HOST is not set" }, fn);
}

function anonymous(uid) {
  return { uid, token: { firebase: { sign_in_provider: "anonymous" } } };
}

function id(prefix) {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

function key(name) {
  return `${name}-${randomBytes(8).toString("hex")}`.slice(0, 40);
}

async function place(db) {
  const restaurantId = id("restaurant");
  const branchId = id("branch");
  const otherBranchId = id("branch");
  const tableId = id("table");
  const stationId = id("station");
  const itemId = id("item");
  const guest = anonymous(id("guest"));
  const waiterUid = id("waiter");
  const managerUid = id("manager");
  const ownerUid = id("owner");
  const otherOwnerUid = id("owner");
  const token = generateTableEntryToken();
  await db.collection("restaurants").doc(restaurantId).set({ name: "Harbor", active: true, currency: "ILS" });
  await db.collection("branches").doc(branchId).set({ restaurantId, name: "Port", active: true, orderingEnabled: true, kitchenStatus: "OPEN" });
  await db.collection("branches").doc(otherBranchId).set({ restaurantId, name: "Other", active: true, orderingEnabled: true, kitchenStatus: "OPEN" });
  await db.collection("tables").doc(tableId).set({
    restaurantId, branchId, label: "7", active: true, publicToken: token, publicTokenState: "ACTIVE", activeTableSessionId: null,
  });
  await db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, name: "Grill", status: "ACTIVE" });
  await db.collection("menus").doc(id("menu")).set({ restaurantId, name: "Dinner", branchIds: [branchId], active: true });
  const menuId = (await db.collection("menus").where("restaurantId", "==", restaurantId).limit(1).get()).docs[0].id;
  await db.collection("menuItems").doc(itemId).set({
    restaurantId, branchId, menuId, name: "Sea bass", price: 20, currency: "ILS", available: true, preparationStationId: stationId,
  });
  await db.collection("users").doc(waiterUid).set({ active: true, role: "WAITER", restaurantId, branchId });
  await db.collection("users").doc(managerUid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId, displayName: "Noa" });
  await db.collection("users").doc(ownerUid).set({ active: true, role: "RESTAURANT_OWNER", restaurantIds: [restaurantId], displayName: "Owner" });
  await db.collection("users").doc(otherOwnerUid).set({ active: true, role: "RESTAURANT_OWNER", restaurantIds: [id("restaurant")] });
  await performOpenTableSession(db, managerUid, { tableId, guestLimit: 4 });
  const joined = await performGuestJoin(db, guest, { displayName: "Guest", publicToken: token });
  return { restaurantId, branchId, otherBranchId, tableId, itemId, guest, waiterUid, managerUid, ownerUid, otherOwnerUid, sessionId: joined.session.id };
}

emulatorTest("the end-of-day report sums this branch and records the cash count", async () => {
  const db = getFirestore();
  const table = await place(db);
  await saveGuestDraftCart(db, table.guest, {
    sessionId: table.sessionId,
    lines: [{ lineId: id("line"), menuItemId: table.itemId, quantity: 1, modifierOptionIds: [], notes: "" }],
  });
  await submitGuestOrder(db, table.guest, { sessionId: table.sessionId, idempotencyKey: key("submit") });
  await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("cash"),
    method: "CASH",
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  const date = new Date().toISOString().slice(0, 10);
  await db.collection("payments").doc(id("old")).set({
    restaurantId: table.restaurantId,
    branchId: table.branchId,
    tableSessionId: table.sessionId,
    method: "CASH",
    status: "RECORDED",
    billAmountMinor: 9000,
    createdAt: Timestamp.fromMillis(Date.parse(`${date}T00:00:00.000Z`) - 1000),
  });
  await db.collection("payments").doc(id("other")).set({
    restaurantId: table.restaurantId,
    branchId: table.otherBranchId,
    tableSessionId: "other-session",
    method: "CASH",
    status: "RECORDED",
    billAmountMinor: 7000,
    createdAt: Timestamp.fromMillis(Date.now()),
  });

  const report = await getEndOfDayReport(db, table.managerUid, { restaurantId: table.restaurantId, branchId: table.branchId, date, shift: "ALL" });
  assert.equal(report.cashMinor, 2000);
  assert.equal(report.salesMinor, 2000);
  assert.equal(report.vatMinor, Math.round((2000 * 18) / 118));
  assert.equal(report.tableCount, 1);
  assert.equal(report.guestCount, 1);
  assert.equal(report.averagePerGuestMinor, 2000);
  assert.equal(report.dishes[0].name, "Sea bass");
  assert.equal(report.dishes[0].quantity, 1);
  assert.equal(report.timeZone, "UTC");
  assert.equal(report.shiftHoursConfigured, false);
  assert.equal(report.outOfStockRecorded, true);
  assert.deepEqual(report.adjustments, []);

  const empty = await getEndOfDayReport(db, table.ownerUid, { restaurantId: table.restaurantId, branchId: table.branchId, date: "2020-01-01", shift: "ALL" });
  assert.equal(empty.salesMinor, 0);
  assert.equal(empty.averagePerGuestMinor, null);
  assert.deepEqual(empty.dishes, []);

  await assert.rejects(
    () => getEndOfDayReport(db, table.managerUid, { restaurantId: table.restaurantId, branchId: table.branchId, date, shift: "MORNING" }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
  await assert.rejects(
    () => getEndOfDayReport(db, table.waiterUid, { restaurantId: table.restaurantId, branchId: table.branchId, date, shift: "ALL" }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
  await assert.rejects(
    () => getEndOfDayReport(db, table.otherOwnerUid, { restaurantId: table.restaurantId, branchId: table.branchId, date, shift: "ALL" }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
  await assert.rejects(
    () => getEndOfDayReport(db, table.managerUid, { restaurantId: table.restaurantId, branchId: table.otherBranchId, date, shift: "ALL" }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );

  const counted = await recordEndOfDayCashCount(db, table.managerUid, {
    restaurantId: table.restaurantId,
    branchId: table.branchId,
    date,
    shift: "ALL",
    countedMinor: 1500,
    note: "drawer short",
  });
  assert.equal(counted.countedMinor, 1500);
  assert.equal(counted.varianceMinor, -500);
  assert.equal(counted.cashCount.managerName, "Noa");
  assert.equal(counted.cashCount.note, "drawer short");
  const filter = { restaurantId: table.restaurantId, branchId: table.branchId, date, shift: "ALL" };
  const revised = await recordEndOfDayCashCount(db, table.managerUid, { ...filter, countedMinor: 0, note: "empty" });
  assert.equal(revised.varianceMinor, -2000);
  const reviewed = await getEndOfDayReport(db, table.ownerUid, filter);
  assert.deepEqual(reviewed.cashHistory.map((row) => [row.revision, row.countedMinor, row.expectedCashMinor, row.varianceMinor, row.note]),
    [[2, 0, 2000, -2000, "empty"], [1, 1500, 2000, -500, "drawer short"]]);
  assert.ok(reviewed.cashHistory.every((row) => row.updatedAtMs && row.managerName === "Noa"));
  for (const countedMinor of [null, "", "0", -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(() => recordEndOfDayCashCount(db, table.managerUid, { ...filter, countedMinor }),
      (err) => err.code === "invalid-argument");
  }

  await db.collection("restaurants").doc(table.restaurantId).set({
    timezone: "Asia/Jerusalem",
    shiftHours: { morningStart: "06:00", morningEnd: "16:00", dinnerStart: "16:00", dinnerEnd: "23:00" },
  }, { merge: true });
  await db.collection("payments").doc(id("morning")).set({
    restaurantId: table.restaurantId,
    branchId: table.branchId,
    tableSessionId: table.sessionId,
    method: "CASH",
    status: "RECORDED",
    billAmountMinor: 1100,
    createdAt: Timestamp.fromMillis(Date.parse("2026-06-15T10:00:00.000Z")),
  });
  await db.collection("payments").doc(id("dinner")).set({
    restaurantId: table.restaurantId,
    branchId: table.branchId,
    tableSessionId: table.sessionId,
    method: "DEMO_CARD",
    status: "RECORDED",
    billAmountMinor: 2200,
    createdAt: Timestamp.fromMillis(Date.parse("2026-06-15T18:00:00.000Z")),
  });
  await db.collection("payments").doc(id("boundary")).set({
    restaurantId: table.restaurantId,
    branchId: table.branchId,
    tableSessionId: table.sessionId,
    method: "CASH",
    status: "RECORDED",
    billAmountMinor: 3300,
    createdAt: Timestamp.fromMillis(Date.parse("2026-06-14T21:30:00.000Z")),
  });
  const morning = await getEndOfDayReport(db, table.ownerUid, { restaurantId: table.restaurantId, branchId: table.branchId, date: "2026-06-15", shift: "MORNING" });
  const dinner = await getEndOfDayReport(db, table.ownerUid, { restaurantId: table.restaurantId, branchId: table.branchId, date: "2026-06-15", shift: "DINNER" });
  const localDay = await getEndOfDayReport(db, table.ownerUid, { restaurantId: table.restaurantId, branchId: table.branchId, date: "2026-06-15", shift: "ALL" });
  assert.equal(morning.timeZone, "Asia/Jerusalem");
  assert.equal(morning.shiftHoursConfigured, true);
  assert.equal(morning.cashMinor, 1100);
  assert.equal(morning.gaiaMinor, 0);
  assert.equal(dinner.gaiaMinor, 0);
  assert.equal(dinner.cashMinor, 0);
  assert.equal(localDay.cashMinor, 1100 + 3300);
  assert.equal(localDay.gaiaMinor, 0);
  assert.equal(localDay.dayCutoff, null);
  await db.collection("restaurants").doc(table.restaurantId).set({ dayCutoff: "04:00" }, { merge: true });
  const cutDay = await getEndOfDayReport(db, table.ownerUid, { restaurantId: table.restaurantId, branchId: table.branchId, date: "2026-06-15", shift: "ALL" });
  assert.equal(cutDay.dayCutoff, "04:00");
  assert.equal(cutDay.cashMinor, 1100);
  assert.equal(cutDay.gaiaMinor, 0);
  await assert.rejects(
    () => recordEndOfDayCashCount(db, table.waiterUid, {
      restaurantId: table.restaurantId, branchId: table.branchId, date, shift: "ALL", countedMinor: 1, note: "",
    }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
});

emulatorTest("pilot service runs from an open table through allergy approval, cash, clearing and reporting", async () => {
  const db = getFirestore();
  const table = await place(db);
  const guestLine = { lineId: id("line"), menuItemId: table.itemId, quantity: 1, modifierOptionIds: [], notes: "", allergyText: "Free text allergy" };
  await saveGuestDraftCart(db, table.guest, { sessionId: table.sessionId, lines: [guestLine] });
  const guestOrder = await submitGuestOrder(db, table.guest, { sessionId: table.sessionId, idempotencyKey: key("guest") });
  const managerAuth = { uid: table.managerUid, token: { firebase: { sign_in_provider: "password" } } };
  const staffOrder = await submitStaffOrder(db, managerAuth, {
    sessionId: table.sessionId, displayName: "Diner without a phone", idempotencyKey: key("staff"),
    lines: [{ ...guestLine, lineId: id("line"), allergyText: "" }],
  });
  const taskFor = async (orderId) => (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs[0];
  const held = await taskFor(guestOrder.orderId);
  assert.equal(held.data().status, "HELD");
  await approveGuestOrderLine(db, table.managerUid, { sessionId: table.sessionId, taskId: held.id, decision: "APPROVE" });
  await advancePreparationTask(db, table.managerUid, { taskId: held.id, status: "SERVED" });
  const staffTask = await taskFor(staffOrder.orderId);
  await advancePreparationTask(db, table.managerUid, { taskId: staffTask.id, status: "SERVED" });
  await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId, idempotencyKey: key("cash"), method: "CASH", billAmountMinor: 4000, tipAmountMinor: 0,
  });
  const closed = await closeTableSession(db, table.managerUid, { sessionId: table.sessionId, mode: "NORMAL" });
  assert.equal(closed.status, "CLOSED");
  await performClearTable(db, table.managerUid, { tableId: table.tableId, clearingSessionId: table.sessionId });
  const cleared = (await db.collection("tables").doc(table.tableId).get()).data();
  assert.equal(cleared.activeTableSessionId, null);
  const report = await getEndOfDayReport(db, table.managerUid, {
    restaurantId: table.restaurantId, branchId: table.branchId, date: new Date().toISOString().slice(0, 10), shift: "ALL",
  });
  assert.equal(report.cashMinor, 4000);
  assert.equal(report.vatMinor, Math.round((4000 * 18) / 118));
  assert.equal(report.dishes[0].quantity, 2);
});

emulatorTest("mixed demo/cash and reversed visits, exceptional closure and void are scoped to the selected window", async () => {
  const db = getFirestore();
  const { restaurantId, branchId, otherBranchId, sessionId, managerUid } = await place(db);
  const filter = { restaurantId, branchId, date: "2026-12-12", shift: "ALL" };
  const scope = { restaurantId, branchId, tableSessionId: sessionId };
  const createdAt = Timestamp.fromDate(new Date("2026-12-12T04:00Z"));
  const end = Timestamp.fromDate(new Date("2026-12-13T04:00Z"));
  await db.collection("restaurants").doc(restaurantId).update({ dayCutoff: "04:00" });
  for (const [method, status, when] of [["CASH", "RECORDED", createdAt], ["DEMO_CARD", "RECORDED", createdAt],
    ["CASH", "REVERSED", createdAt], ["CASH", "RECORDED", end]]) {
    const order = await db.collection("orders").add({ ...scope, participantAuthUid: id("diner"),
      lines: [{ lineId: "l", quantity: 1, nameSnapshot: "Hummus", unitPriceMinor: 3200 }] });
    await db.collection("payments").add({ ...scope, method, status, createdAt: when, billAmountMinor: 3200,
      coverage: [{ orderId: order.id, lineId: "l", quantity: 1, unitPriceMinor: 3200 }] });
  }
  const event = { restaurantId, branchId, createdAt, actorId: managerUid, action: "TABLE_SESSION_CLOSED_EXCEPTIONAL",
    detail: { sessionId, reason: "guest left", outstandingMinor: 123 } };
  for (const row of [event, { ...event, createdAt: end }, { ...event, branchId: otherBranchId },
    { ...event, action: "ORDER_ADJUSTED", detail: { cancelledAmountMinor: 700 } }]) {
    await db.collection("auditLogs").add(row);
  }
  const report = await getEndOfDayReport(db, managerUid, filter);
  assert.deepEqual([report.salesMinor, report.guestCount, report.vatMinor], [3200, 1, 488]);
  assert.deepEqual(report.dishes, [{ name: "Hummus", quantity: 1, amountMinor: 3200 }]);
  assert.equal(report.adjustments.length, 2);
  assert.ok(report.adjustments.every((row) => row.managerName === "Noa"));
  assert.equal(report.adjustments.find((row) => row.kind === "TABLE").reason, "guest left");
  assert.deepEqual(report.adjustments.map((row) => row.amountMinor).sort(), [-123, -700]);
});

emulatorTest("IMP-77 records automatic and manual stock-outs once in the correct branch and shift", async () => {
  const db = getFirestore();
  const table = await place(db);
  const { restaurantId, branchId, itemId, sessionId, guest, managerUid } = table;
  const setting = db.collection("menuItemBranchSettings").doc(`${branchId}_${itemId}`);
  await setting.set({ restaurantId, branchId, menuItemId: itemId, stockStatus: "LIMITED", stockLeft: 1, available: true });
  const before = await setting.get();
  await saveGuestDraftCart(db, guest, {
    sessionId, lines: [{ lineId: id("line"), menuItemId: itemId, quantity: 1, modifierOptionIds: [], notes: "" }],
  });
  await submitGuestOrder(db, guest, { sessionId, idempotencyKey: key("submit") });
  const depleted = await setting.get();
  await recordManualStockOut(db, before, depleted);
  await setting.update({ stockStatus: "AVAILABLE", available: true });
  const restocked = await setting.get();
  await setting.update({ stockStatus: "OUT_OF_STOCK", available: false });
  const manual = await setting.get();
  await recordManualStockOut(db, restocked, manual);
  await recordManualStockOut(db, restocked, manual);
  const date = new Date().toISOString().slice(0, 10);
  const report = await getEndOfDayReport(db, managerUid, { restaurantId, branchId, date, shift: "ALL" });
  assert.deepEqual(report.outOfStock, [
    { name: "Sea bass", atMs: depleted.data().stockOutAt.toMillis() },
    { name: "Sea bass", atMs: manual.updateTime.toMillis() },
  ]);
});
