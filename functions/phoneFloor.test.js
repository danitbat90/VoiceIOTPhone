import assert from "node:assert/strict";
import { readBranchIncidents } from "./branchIncidents.js";
import { receivePayplus } from "./payments/webhook.js";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { notifyGuestUpdates } from "./guestUpdates.js";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { performClearTable, performMoveTable } from "./seating.js";
import { sendGuestServiceRequest } from "./guestExperience.js";
import { getEndOfDayReport } from "./endOfDayReport.js";
import { staffMembershipFields } from "./staffMemberships.js";
import {
  advancePreparationTask,
  approveGuestOrderLine,
  floorAlerts,
  cancelItemPaymentAccount,
  cancelGuestPaymentRequest,
  createGuestPaymentRequest,
  getBranchFloor,
  getBranchApprovalHistory,
  getStationServiceQueue,
  closeItemPaymentAccount,
  closeTableSession,
  hostedCheckout,
  reconcilePayplus,
  completeGuestCheckout,
  completeGuestServiceRequest,
  recallGuestServiceRequest,
  createItemPaymentAccount,
  listKitchenStations,
  recordStaffPayment,
  settleUnreservedQuantities,
  adjustSubmittedOrderLine,
  closeUnpaidSeat,
  priceRemake,
  requestGuestComplaint,
  requestRemake,
  acknowledgeGuestComplaint,
  getTableFloor,
} from "./phoneFloor.js";
import { setSharedDishAllocation } from "./guestTableView.js";
import { getGuestTableBill, saveGuestDraftCart, setMenuItemPreparationStation, upsertPreparationStation, submitGuestOrder } from "./phoneOrdering.js";
import { generateTableEntryToken, performGuestJoin, performGuestTablePreview, performOpenTableSession, TableSessionError } from "./tableSession.js";
import { demoCheckoutAllowed, parseDemoAttempt } from "./demoCheckout.js";
import { nextPaymentFailure, paymentFailureIncidentId, paymentFailureView } from "./paymentFailureAlerts.js";

const EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (EMULATOR) process.env.GAIA_DEMO_CHECKOUT = "true";
if (EMULATOR && getApps().length === 0) {
  initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-voice-iot-waiter" });
}

test("floor alerts use held allergy, alcohol, quantity, and open cash only", () => {
  assert.deepEqual(floorAlerts([
    { primaryComponent: true, approvalPending: true, allergyFlag: true, alcoholApproval: true },
    { primaryComponent: true, approvalPending: true, quantityApproval: true },
    { primaryComponent: false, approvalPending: true, allergyFlag: true },
    { primaryComponent: true, approvalPending: false, allergyFlag: true },
  ], true).sort(), ["alcohol", "allergy", "cash", "quantity"]);
  assert.deepEqual(floorAlerts([], false), []);
  assert.deepEqual(floorAlerts([], false, false, true), ["payment"]);
});

test("demo checkout stays gated and production invocation is denied", () => {
  assert.equal(demoCheckoutAllowed({}), false);
  assert.equal(demoCheckoutAllowed({ GAIA_DEMO_CHECKOUT: "true" }), false);
  assert.equal(demoCheckoutAllowed({ GAIA_DEMO_CHECKOUT: "true", GCLOUD_PROJECT: "demo-example" }), true);
  assert.equal(demoCheckoutAllowed({ GAIA_DEMO_CHECKOUT: "true", GAIA_ENVIRONMENT: "test" }), true);
  assert.equal(demoCheckoutAllowed({ FUNCTIONS_EMULATOR: "true" }), true);
  assert.equal(demoCheckoutAllowed({ FUNCTIONS_EMULATOR: "true", GAIA_ENVIRONMENT: "production" }), false);
  assert.equal(demoCheckoutAllowed({ GAIA_DEMO_CHECKOUT: "true", GAIA_ENVIRONMENT: "production", GCLOUD_PROJECT: "demo-example" }), false);
  assert.equal(parseDemoAttempt({}).declined, false);
  assert.equal(parseDemoAttempt({ last4: "4242" }).declined, false);
  assert.equal(parseDemoAttempt({ last4: "0000" }).declined, true);
  assert.equal(parseDemoAttempt({ simulateFailure: true, last4: "4242" }).declined, true);
  assert.throws(() => parseDemoAttempt({ last4: "12" }), (error) => error instanceof TableSessionError && error.code === "invalid-argument");
});

test("payment failure incidents reuse one open row and hide resolved alerts", () => {
  assert.equal(paymentFailureIncidentId("s1", "g1"), "s1__g1");
  const first = nextPaymentFailure(null, {
    restaurantId: "r", branchId: "b", tableSessionId: "s1", tableLabel: "7",
    participantAuthUid: "g1", guestName: "Mia", billAmountMinor: 2000, outstandingMinor: 2000,
  });
  const again = nextPaymentFailure(first, { ...first, billAmountMinor: 2000, outstandingMinor: 2000 });
  assert.equal(first.failureCount, 1);
  assert.equal(again.failureCount, 2);
  assert.equal(again.status, "OPEN");
  assert.deepEqual(paymentFailureView({ ...again, id: "s1__g1" }), {
    incidentId: "s1__g1", sessionId: "s1", tableLabel: "7", guestName: "Mia",
    participantAuthUid: "g1", accountId: null, billAmountMinor: 2000, outstandingMinor: 2000, failureCount: 2,
  });
  assert.equal(paymentFailureView({ ...again, status: "RESOLVED" }), null);
});

test("settling open units marks unpaid quantity and leaves a reserved unit", () => {
  const orders = [{
    status: "SUBMITTED",
    lines: [{
      quantity: 2,
      quantityCancelled: 0,
      quantityReserved: 1,
      quantityPaid: 0,
      modifiers: [{ quantity: 2, quantityCancelled: 0, quantityReserved: 0, quantityPaid: 0, unitPriceMinor: 500 }],
    }],
  }];
  settleUnreservedQuantities(orders);
  assert.equal(orders[0].lines[0].quantityPaid, 1);
  assert.equal(orders[0].lines[0].quantityReserved, 1);
  assert.equal(orders[0].lines[0].modifiers[0].quantityPaid, 2);
});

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

async function place(db, { price = 100, serviceCharge = { enabled: false, rateBps: 0, basis: "ITEMS_SUBTOTAL" } } = {}) {
  const restaurantId = id("restaurant");
  const branchId = id("branch");
  const tableId = id("table");
  const stationId = id("station");
  const itemId = id("item");
  const guest = anonymous(id("guest"));
  const waiterUid = id("waiter");
  const kitchenUid = id("kitchen");
  const managerUid = id("manager");
  const ownerUid = id("owner");
  const token = generateTableEntryToken();
  await db.collection("restaurants").doc(restaurantId).set({ name: "Harbor", active: true, currency: "ILS" });
  await db.collection("branches").doc(branchId).set({
    restaurantId, name: "Port", active: true, orderingEnabled: true, kitchenStatus: "OPEN", serviceCharge,
  });
  await db.collection("tables").doc(tableId).set({
    restaurantId, branchId, label: "7", active: true, publicToken: token, publicTokenState: "ACTIVE", activeTableSessionId: null,
  });
  await db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, name: "Grill", status: "ACTIVE" });
  await db.collection("menus").doc(id("menu")).set({ restaurantId, name: "Dinner", branchIds: [branchId], active: true });
  const menuId = (await db.collection("menus").where("restaurantId", "==", restaurantId).limit(1).get()).docs[0].id;
  await db.collection("menuItems").doc(itemId).set({
    restaurantId, branchId, menuId, name: "Sea bass", price, currency: "ILS", available: true, preparationStationId: stationId,
  });
  await db.collection("users").doc(waiterUid).set({ active: true, role: "WAITER", restaurantId, branchId });
  await db.collection("stationDevices").doc(kitchenUid).set({ active: true, mode: "KITCHEN", stationId, restaurantId, branchId });
  await db.collection("users").doc(managerUid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId });
  await db.collection("users").doc(ownerUid).set({ active: true, role: "RESTAURANT_OWNER", restaurantIds: [restaurantId] });
  await performOpenTableSession(db, managerUid, { tableId, guestLimit: 8 });
  const joined = await performGuestJoin(db, guest, { displayName: "Guest", publicToken: token });
  return { restaurantId, branchId, tableId, stationId, itemId, guest, waiterUid, kitchenUid, managerUid, ownerUid, sessionId: joined.session.id };
}

emulatorTest("IMP-24 signals only the affected visit, branch or restaurant", async () => {
  const db = getFirestore();
  const visit = await place(db);
  const other = await place(db);
  const updates = sessionId => db.doc("tableSessions/" + sessionId + "/guestUpdates/current").get();
  const branch = { restaurantId: visit.restaurantId, branchId: visit.branchId };
  await notifyGuestUpdates(db, "menuItemBranchSettings", null, { ...branch, branchId: "other" });
  assert.equal((await updates(visit.sessionId)).exists, false);
  await notifyGuestUpdates(db, "menuItemBranchSettings", null, branch);
  assert.ok((await updates(visit.sessionId)).data().menu);
  await notifyGuestUpdates(db, "restaurants", null, { id: visit.restaurantId, cashPaymentsEnabled: false });
  const settings = (await updates(visit.sessionId)).data();
  assert.deepEqual(Object.keys(settings).sort(), ["bill", "menu"]);
  await notifyGuestUpdates(db, "payments", null, { tableSessionId: visit.sessionId, payerName: "Dana" });
  const paid = (await updates(visit.sessionId)).data();
  assert.ok(paid.bill.toMillis() > settings.bill.toMillis());
  assert.deepEqual(paid.menu, settings.menu);
  assert.equal((await updates(other.sessionId)).exists, false);
});

emulatorTest("owner creates a custom station once and can route a dish to it", async () => {
  const db = getFirestore();
  const table = await place(db);
  const input = { restaurantId: table.restaurantId, branchId: table.branchId, name: "Pastry" };
  await assert.rejects(upsertPreparationStation(db, table.managerUid, input), { code: "permission-denied" });
  const station = await upsertPreparationStation(db, table.ownerUid, input);
  const retry = await upsertPreparationStation(db, table.ownerUid, { ...input, name: " pastry " });
  assert.equal(retry.stationId, station.stationId);
  await setMenuItemPreparationStation(db, table.ownerUid, { menuItemId: table.itemId, stationId: station.stationId });
  await send(db, table);
  const tasks = await db.collection("preparationTasks").where("tableSessionId", "==", table.sessionId).get();
  assert.equal(tasks.docs[0].data().preparationStationId, station.stationId);
});

for (const stationType of ["BAR", "KITCHEN"]) {
  emulatorTest(`IMP-55 routes a drink to a custom ${stationType} station and permits Ready there`, async () => {
    const db = getFirestore();
    const table = await place(db);
    const { restaurantId, branchId } = table;
    const station = await upsertPreparationStation(db, table.ownerUid, { restaurantId, branchId, name: "Coffee", stationType });
    assert.equal(station.stationType, stationType);
    await db.collection("menuItems").doc(table.itemId).update({ name: "Tea", courseType: "drink" });
    await setMenuItemPreparationStation(db, table.ownerUid, { menuItemId: table.itemId, stationId: station.stationId });
    await send(db, table);
    const tasks = await db.collection("preparationTasks").where("tableSessionId", "==", table.sessionId).get();
    assert.equal(tasks.size, 1);
    const task = tasks.docs[0];
    assert.equal(task.data().isDrink, true);
    assert.equal(task.data().preparationStationId, station.stationId);
    const device = db.collection("stationDevices").doc(table.kitchenUid);
    await device.update({ stationId: station.stationId, mode: stationType });
    await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "READY" });
    assert.equal((await task.ref.get()).data().status, "READY");
  });
}

async function send(db, place, quantity = 1) {
  await saveGuestDraftCart(db, place.guest, {
    sessionId: place.sessionId,
    lines: [{ lineId: id("line"), menuItemId: place.itemId, quantity, modifierOptionIds: [], notes: "" }],
  });
  return submitGuestOrder(db, place.guest, { sessionId: place.sessionId, idempotencyKey: key("submit") });
}

/** Recreates a partial cash payment recorded before allocations were required. */
async function legacyUnallocatedPayment(db, table, amount) {
  const sessionRef = db.collection("tableSessions").doc(table.sessionId);
  const session = (await sessionRef.get()).data();
  const payment = await db.collection("payments").add({
    restaurantId: table.restaurantId, branchId: table.branchId, tableSessionId: table.sessionId, method: "CASH",
    recordingSource: "STAFF_RECORDED", initiatedBy: "STAFF", participantAuthUid: null, staffUid: table.managerUid,
    allocation: "SHARED", itemPaymentAccountId: null, billAmountMinor: amount, tipAmountMinor: 0, totalCollectedMinor: amount,
    status: "RECORDED", createdAt: Timestamp.now(),
  });
  await sessionRef.update({
    paidMinor: session.paidMinor + amount, outstandingMinor: session.outstandingMinor - amount,
    sharedPayableMinor: session.sharedPayableMinor - amount,
  });
  return payment.id;
}

emulatorTest("two guests see the same bill and a covering payment names the payer and covered diner", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 18 });
  await db.collection("restaurants").doc(table.restaurantId).set({ paymentProviderId: "demo" }, { merge: true });
  const token = (await db.collection("tables").doc(table.tableId).get()).data().publicToken;
  const ben = anonymous(id("guest"));
  await performGuestJoin(db, ben, { publicToken: token, displayName: "Ben" });
  await db.collection("tableSessions").doc(table.sessionId).collection("participants").doc(table.guest.uid).set({ displayName: "Ada" }, { merge: true });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const adaBill = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  const benBill = await getGuestTableBill(db, ben, { sessionId: table.sessionId });
  assert.equal(adaBill.outstandingMinor, benBill.outstandingMinor);
  assert.equal(adaBill.grossTotalMinor, benBill.grossTotalMinor);
  assert.deepEqual(adaBill.participants.map((person) => person.displayName).sort(), ["Ada", "Ben"]);
  assert.deepEqual(benBill.participants.map((person) => person.displayName).sort(), ["Ada", "Ben"]);
  const payload = {
    sessionId: table.sessionId,
    providerId: "demo",
    last4: "4242",
    billAmountMinor: adaBill.outstandingMinor,
    selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }],
    idempotencyKey: key("cover"),
  };
  const paid = await completeGuestCheckout(db, ben, payload);
  const replay = await completeGuestCheckout(db, ben, payload);
  assert.equal(paid.outstandingMinor, 0);
  assert.equal(replay.alreadyRecorded, true);
  assert.equal(replay.paymentId, paid.paymentId);
  assert.equal((await db.collection("payments").where("tableSessionId", "==", table.sessionId).get()).size, 1);
  const afterAda = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  const afterBen = await getGuestTableBill(db, ben, { sessionId: table.sessionId });
  assert.equal(afterAda.payments.length, 1);
  assert.deepEqual(afterAda.payments, afterBen.payments);
  assert.equal(afterAda.orders[0].lines[0].paidQuantity, 1);
  assert.equal(afterAda.payments[0].payerName, "Ben");
  assert.equal(afterAda.payments[0].method, "DEMO_CARD");
  assert.equal(afterAda.payments[0].coverage[0].guestId, table.guest.uid);
  assert.equal(afterAda.payments[0].coverage[0].guestName, "Ada");
  const foreign = await place(db);
  await assert.rejects(
    () => getGuestTableBill(db, foreign.guest, { sessionId: table.sessionId }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
  const foreignBill = await getGuestTableBill(db, foreign.guest, { sessionId: foreign.sessionId });
  assert.equal((foreignBill.payments ?? []).length, 0);
  assert.equal(JSON.stringify(foreignBill).includes(paid.paymentId), false);
});

emulatorTest("shared payment, item cap, no new tips, and closure stay on one visit", async () => {
  const db = getFirestore();
  const table = await place(db);
  const first = await send(db, table);
  const task = (await db.collection("preparationTasks").where("orderId", "==", first.orderId).get()).docs[0];
  await assert.rejects(
    () => advancePreparationTask(db, table.waiterUid, { taskId: task.id, status: "IN_PROGRESS" }),
    (error) => error instanceof TableSessionError,
  );
  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "IN_PROGRESS" });
  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "READY" });
  await assert.rejects(
    () => advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "SERVED" }),
    (error) => error instanceof TableSessionError,
  );
  await assert.rejects(advancePreparationTask(db, table.waiterUid, { taskId: task.id, status: "SERVED" }), { code: "permission-denied" });
  await advancePreparationTask(db, table.managerUid, { taskId: task.id, status: "SERVED" });
  assert.equal((await db.collection("orders").doc(first.orderId).get()).data().status, "SERVED");

  const second = await send(db, table);
  const selection = { orderId: second.orderId, lineId: (await db.collection("orders").doc(second.orderId).get()).data().lines[0].lineId, quantity: 1 };
  const account = await createItemPaymentAccount(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("account"),
    selections: [selection],
  });
  assert.equal(account.billAmountMinor, 10000);
  assert.equal(account.fullSelectionPriceMinor, 10000);
  await assert.rejects(
    () => createItemPaymentAccount(db, table.guest, {
      sessionId: table.sessionId,
      idempotencyKey: key("again"),
      selections: [selection],
    }),
    (error) => error instanceof TableSessionError,
  );

  await assert.rejects(() => createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId, idempotencyKey: key("guest-tip"), billAmountMinor: 100, tipAmountMinor: 1,
  }), { code: "invalid-argument" });
  await assert.rejects(() => recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId, idempotencyKey: key("staff-tip"), method: "CASH", billAmountMinor: 100, tipAmountMinor: 1,
  }), { code: "invalid-argument" });
  const sharedKey = key("shared");
  const shared = await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: sharedKey,
    method: "CASH",
    billAmountMinor: 10000,
    tipAmountMinor: 0,
  });
  const replay = await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: sharedKey,
    method: "CASH",
    billAmountMinor: 10000,
    tipAmountMinor: 0,
  });
  assert.equal(replay.paymentId, shared.paymentId);
  assert.equal(replay.alreadyRecorded, true);
  const afterShared = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(afterShared.paidMinor, 10000);
  assert.equal(afterShared.outstandingMinor, 10000);
  assert.equal(afterShared.tipTotalMinor, 0);
  assert.equal(afterShared.paymentsWithTipsCount, 0);
  assert.equal(afterShared.sharedPayableMinor, 0);
  await assert.rejects(
    () => recordStaffPayment(db, table.managerUid, {
      sessionId: table.sessionId,
      idempotencyKey: key("over"),
      method: "CASH",
      billAmountMinor: 1,
      tipAmountMinor: 0,
    }),
    (error) => error instanceof TableSessionError,
  );

  await assert.rejects(recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId, idempotencyKey: key("terminal"), accountId: account.accountId,
    method: "EXTERNAL_CARD_TERMINAL", billAmountMinor: 10000, tipAmountMinor: 0,
  }), { code: "invalid-argument" });
  const paid = await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("item"),
    method: "CASH",
    accountId: account.accountId,
    billAmountMinor: 1,
    tipAmountMinor: 0,
  });
  const payment = (await db.collection("payments").doc(paid.paymentId).get()).data();
  assert.equal(payment.recordingSource, "STAFF_RECORDED");
  assert.equal(payment.billAmountMinor, 10000);
  assert.equal(payment.tipAmountMinor, 0);
  assert.equal(payment.totalCollectedMinor, 10000);
  const accountDoc = (await db.collection("itemPaymentAccounts").doc(account.accountId).get()).data();
  assert.equal(accountDoc.status, "PAID");
  const settled = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(settled.outstandingMinor, 0);
  assert.equal(settled.paidMinor, 20000);
  assert.equal(settled.tipTotalMinor, 0);

  await assert.rejects(
    () => closeTableSession(db, table.managerUid, { sessionId: table.sessionId, mode: "NORMAL" }),
    (error) => error instanceof TableSessionError,
  );
  const secondTask = (await db.collection("preparationTasks").where("orderId", "==", second.orderId).get()).docs[0];
  await advancePreparationTask(db, table.managerUid, { taskId: secondTask.id, status: "SERVED" });
  const closedAccount = await closeItemPaymentAccount(db, table.managerUid, { accountId: account.accountId });
  assert.equal(closedAccount.status, "CLOSED");
  assert.equal(closedAccount.sessionStatus, "CLOSED");
  assert.equal((await db.collection("tables").doc(table.tableId).get()).data().seatingStatus, "NEEDS_CLEARING");
  const closed = await closeTableSession(db, table.managerUid, { sessionId: table.sessionId, mode: "NORMAL" });
  assert.equal(closed.status, "CLOSED");
  const storedPayment = (await db.collection("payments").doc(paid.paymentId).get()).data();
  assert.equal(storedPayment.billAmountMinor, 10000);
  assert.equal(storedPayment.tipAmountMinor, 0);
  assert.equal((await db.collection("tables").doc(table.tableId).get()).data().activeTableSessionId, null);
  const audits = await db.collection("auditLogs").where("branchId", "==", table.branchId).get();
  const actions = audits.docs.map((doc) => doc.data().action);
  assert.equal(actions.includes("PAYMENT_RECORDED"), true);
  assert.equal(actions.includes("ITEM_PAYMENT_ACCOUNT_PAID"), true);
  assert.equal(actions.includes("ITEM_PAYMENT_ACCOUNT_CLOSED"), true);
  assert.equal(actions.includes("TABLE_SESSION_CLOSED_NORMAL"), true);
});

emulatorTest("an item account bills the lower of the selection and the remaining balance", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 100 });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  await legacyUnallocatedPayment(db, table, 8000);
  const account = await createItemPaymentAccount(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("cap"),
    selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }],
  });
  assert.equal(account.fullSelectionPriceMinor, 10000);
  assert.equal(account.billAmountMinor, 2000);
  await recordStaffPayment(db, table.ownerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("rest"),
    method: "CASH",
    accountId: account.accountId,
    billAmountMinor: 9999,
    tipAmountMinor: 0,
  });
  const payments = await db.collection("payments").where("tableSessionId", "==", table.sessionId).get();
  const collected = payments.docs.reduce((sum, doc) => sum + doc.data().billAmountMinor, 0);
  assert.equal(collected, 10000);
});

emulatorTest("cancelling a reserved account releases the quantity and an owner cannot close a debt", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 40 });
  const submitted = await send(db, table);
  const order = (await db.collection("orders").doc(submitted.orderId).get()).data();
  const task = (await db.collection("preparationTasks").where("orderId", "==", submitted.orderId).get()).docs[0];
  const account = await createItemPaymentAccount(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("hold"),
    selections: [{ orderId: submitted.orderId, lineId: order.lines[0].lineId, quantity: 1 }],
  });
  await cancelItemPaymentAccount(db, { auth: table.guest }, { accountId: account.accountId });
  const released = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0];
  assert.equal(released.quantityReserved, 0);
  assert.equal(released.quantity, order.lines[0].quantity);
  assert.equal(task.data().status, "PENDING");
  assert.equal((await db.collection("itemPaymentAccounts").doc(account.accountId).get()).data().status, "CANCELLED");
  await assert.rejects(
    () => closeTableSession(db, table.ownerUid, { sessionId: table.sessionId, mode: "EXCEPTIONAL", reason: "guest left" }),
    (error) => error instanceof TableSessionError,
  );
  await assert.rejects(
    () => closeTableSession(db, table.managerUid, { sessionId: table.sessionId, mode: "EXCEPTIONAL", reason: "guest left" }),
    { code: "failed-precondition" },
  );
  const session = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(session.status, "OPEN");
  assert.equal(session.outstandingMinor, 4000);
  const audit = (await db.collection("auditLogs").where("action", "==", "TABLE_SESSION_CLOSED_EXCEPTIONAL").get()).docs
    .find((doc) => doc.data().detail.sessionId === table.sessionId);
  assert.equal(audit, undefined);
});

emulatorTest("a platform admin can view every station and run kitchen and floor actions", async () => {
  const db = getFirestore();
  const table = await place(db);
  const adminUid = id("admin");
  await db.collection("users").doc(adminUid).set({
    active: true,
    role: "PLATFORM_ADMIN",
    restaurantIds: [],
    restaurantId: null,
    branchId: null,
  });
  const stations = await listKitchenStations(db, adminUid, { restaurantId: table.restaurantId, branchId: table.branchId });
  assert.equal(stations.stations.some((station) => station.id === table.stationId), true);
  const submitted = await send(db, table);
  const task = (await db.collection("preparationTasks").where("orderId", "==", submitted.orderId).get()).docs[0];
  await advancePreparationTask(db, adminUid, { taskId: task.id, status: "IN_PROGRESS" });
  await advancePreparationTask(db, adminUid, { taskId: task.id, status: "READY" });
  await advancePreparationTask(db, adminUid, { taskId: task.id, status: "SERVED" });
  assert.equal((await db.collection("preparationTasks").doc(task.id).get()).data().status, "SERVED");
  await recordStaffPayment(db, adminUid, { sessionId: table.sessionId, idempotencyKey: key("admin"), method: "CASH", billAmountMinor: 10000 });
  const closed = await closeTableSession(db, adminUid, { sessionId: table.sessionId, mode: "NORMAL" });
  assert.equal(closed.status, "CLOSED");
});

for (const late of [false, true]) emulatorTest("IMP-04 PayPlus webhook " + (late ? "backfills scheduled receipt" : "settles without browser"), async () => {
  const db = getFirestore();
  const table = await place(db);
  await db.collection("restaurants").doc(table.restaurantId).update({ payplusPaymentsEnabled: true });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const input = { sessionId: table.sessionId, billAmountMinor: 10000, idempotencyKey: key("hosted"),
    selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }] };
  const values = { PAYPLUS_MODE: "sandbox", PAYPLUS_PAGE_UID: "test", PAYPLUS_RESTAURANT_ID: table.restaurantId,
    PAYPLUS_SECRET_KEY: key("fixture"), GAIA_ENVIRONMENT: "test" };
  const old = { ...process.env };
  Object.assign(process.env, values);
  const reference = key("tx"), request = key("request");
  let accountId;
  const api = { generate: async id => { accountId = id; return { uid: request, url: "sandbox" }; },
    verify: async () => ({ providerId: "payplus", providerReference: reference }) };
  try {
    await hostedCheckout(db, table.guest, input, api);
    const page = db.collection("payplusPages").doc(accountId);
    const stored = (await page.get()).data();
    assert.equal(stored.restaurantId, table.restaurantId);
    assert.equal(stored.branchId, table.branchId);
    const receipt = db.collection("payplusReceipts").doc(reference);
    function notify(patch = {}, secret = values.PAYPLUS_SECRET_KEY, transaction_type = "Charge") {
      const body = { transaction_type, transaction: { uid: reference, more_info: accountId, status_code: "000",
        payment_request_uid: request, approval_number: "002341", currency: "ILS", amount: 100, ...patch } };
      const rawBody = Buffer.from(JSON.stringify(body));
      const hash = createHmac("sha256", secret).update(rawBody).digest("base64");
      return receivePayplus(db, { method: "POST", body, rawBody, headers: { "user-agent": "PayPlus", hash } });
    }
    assert.equal(await notify({}, "wrong"), 401);
    assert.equal(await notify({ amount: 101 }), 409);
    assert.equal(await notify({ payment_request_uid: key("other") }), 409);
    assert.equal(await notify({ status_code: "001" }), 204);
    assert.equal(await notify({ status_code: "001" }), 204);
    assert.equal((await db.collection("itemPaymentAccounts").doc(accountId).get()).data().status, "RESERVED");
    await assert.rejects(
      () => cancelItemPaymentAccount(db, { auth: table.guest }, { accountId }),
      { code: "failed-precondition" },
    );
    assert.equal((await db.collection("itemPaymentAccounts").doc(accountId).get()).data().status, "RESERVED");
    const failures = await db.collection("paymentFailureIncidents").where("tableSessionId", "==", table.sessionId).get();
    assert.equal(failures.size, 1);
    assert.equal(failures.docs[0].data().reason, "PAYPLUS_DECLINED");
    assert.equal(failures.docs[0].data().failureCount, 1);
    assert.equal(await notify({}, undefined, "Refund"), 204);
    assert.equal((await receipt.get()).exists, false);
    if (late) {
      // Legacy pages must still reconcile through the authoritative payment account.
      await page.set({ state: stored.state, uid: stored.uid });
      await reconcilePayplus(db, api);
      assert.equal((await receipt.get()).data().approvalNumber, undefined);
    }
    assert.deepEqual(await Promise.all([notify(), notify()]), [200, 200]);
    await notify({ approval_number: "999999" });
    const record = (await receipt.get()).data();
    assert.equal(record.approvalNumber, "002341");
    const payments = await db.collection("payments").where("providerReference", "==", reference).get();
    assert.equal(payments.size, 1);
    assert.equal(record.paymentId, payments.docs[0].id);
    assert.equal(payments.docs[0].data().approvalNumber, undefined);
  } finally {
    for (const k of Object.keys(values)) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
  }
});

emulatorTest("PayPlus cancellation before generation releases once and allows cash even with a stale checkout retry", async () => {
  const db = getFirestore();
  const table = await place(db);
  await db.collection("restaurants").doc(table.restaurantId).update({ payplusPaymentsEnabled: true });
  await send(db, table);
  const input = { sessionId: table.sessionId, billAmountMinor: 10000, idempotencyKey: key("before-link") };
  const values = { PAYPLUS_MODE: "sandbox", PAYPLUS_PAGE_UID: "test", PAYPLUS_RESTAURANT_ID: table.restaurantId, GAIA_ENVIRONMENT: "test" };
  const old = { ...process.env };
  Object.assign(process.env, values);
  try {
    const { accountId } = await createItemPaymentAccount(db, table.guest, input, true);
    const cancel = { ...input, accountId, cancelLink: true };
    await assert.rejects(() => hostedCheckout(db, anonymous(id("other")), cancel, {}), { code: "permission-denied" });
    const results = await Promise.all([hostedCheckout(db, table.guest, cancel, {}), hostedCheckout(db, table.guest, cancel, {})]);
    assert.deepEqual(results, [{ released: true }, { released: true }]);
    assert.deepEqual(await hostedCheckout(db, table.guest, input, {}), { released: true });
    assert.equal((await db.collection("payplusPages").doc(accountId).get()).exists, false);
    const session = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
    assert.equal(session.reservedMinor, 0);
    assert.equal(session.sharedPayableMinor, 10000);
    const cash = await createGuestPaymentRequest(db, table.guest, {
      ...input, idempotencyKey: key("cash-after-release"), method: "CASH", tipAmountMinor: 0,
    });
    assert.ok(cash.intentId);
  } finally {
    for (const k of Object.keys(values)) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
  }
});

emulatorTest("PayPlus rejects stale generation after owner opt-out and never assumes a legacy missing page is unpaid", async () => {
  const db = getFirestore();
  const table = await place(db);
  await db.collection("restaurants").doc(table.restaurantId).update({ payplusPaymentsEnabled: true });
  await send(db, table);
  const input = { sessionId: table.sessionId, billAmountMinor: 10000, idempotencyKey: key("owner-opt-out") };
  const values = { PAYPLUS_MODE: "sandbox", PAYPLUS_PAGE_UID: "test", PAYPLUS_RESTAURANT_ID: table.restaurantId, GAIA_ENVIRONMENT: "test" };
  const old = { ...process.env };
  Object.assign(process.env, values);
  try {
    const restaurant = db.collection("restaurants").doc(table.restaurantId);
    const { accountId } = await createItemPaymentAccount(db, table.guest, input, true);
    await restaurant.update({ payplusPaymentsEnabled: false });
    assert.deepEqual(await hostedCheckout(db, table.guest, { ...input, accountId }, {}), { released: true });
    await restaurant.update({ payplusPaymentsEnabled: true });
    const legacy = await createItemPaymentAccount(db, table.guest, { ...input, idempotencyKey: key("legacy") }, true);
    const account = db.collection("itemPaymentAccounts").doc(legacy.accountId);
    await account.update({ payplusGenerationStarted: null });
    const cancel = { ...input, accountId: legacy.accountId, cancelLink: true };
    assert.equal((await hostedCheckout(db, table.guest, cancel, {})).cancelPending, true);
    assert.equal((await account.get()).data().status, "RESERVED");
  } finally {
    for (const k of Object.keys(values)) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
  }
});

emulatorTest("an interrupted PayPlus generation is not retried or released without provider evidence", async () => {
  const db = getFirestore();
  const table = await place(db);
  await db.collection("restaurants").doc(table.restaurantId).update({ payplusPaymentsEnabled: true });
  await send(db, table);
  const input = { sessionId: table.sessionId, billAmountMinor: 10000, idempotencyKey: key("interrupted") };
  const values = { PAYPLUS_MODE: "sandbox", PAYPLUS_PAGE_UID: "test", PAYPLUS_RESTAURANT_ID: table.restaurantId, GAIA_ENVIRONMENT: "test" };
  const old = { ...process.env };
  Object.assign(process.env, values);
  let accountId, calls = 0;
  const api = {
    generate: async id => { accountId = id; calls++; throw new Error("connection lost"); },
    verify: async () => null,
  };
  try {
    await assert.rejects(() => hostedCheckout(db, table.guest, input, api), /connection lost/);
    assert.equal((await hostedCheckout(db, table.guest, input, api)).pending, true);
    assert.equal((await hostedCheckout(db, table.guest, { ...input, accountId, cancelLink: true }, api)).cancelPending, true);
    assert.equal(calls, 1);
    assert.equal((await db.collection("itemPaymentAccounts").doc(accountId).get()).data().status, "RESERVED");
    assert.equal((await db.collection("payplusPages").doc(accountId).get()).data().state, "CREATING");
    const failures = await db.collection("paymentFailureIncidents").where("tableSessionId", "==", table.sessionId).get();
    assert.equal(failures.size, 1);
    assert.equal(failures.docs[0].data().failureCount, 1);
  } finally {
    for (const k of Object.keys(values)) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
  }
});

emulatorTest("PayPlus cancellation disables the existing link and preserves the reservation until provider evidence", async () => {
  const db = getFirestore();
  const table = await place(db);
  await db.collection("restaurants").doc(table.restaurantId).update({ payplusPaymentsEnabled: true });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const input = { sessionId: table.sessionId, billAmountMinor: 10000, idempotencyKey: key("hosted-cancel"),
    selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }] };
  const values = { PAYPLUS_MODE: "sandbox", PAYPLUS_PAGE_UID: "test", PAYPLUS_RESTAURANT_ID: table.restaurantId, GAIA_ENVIRONMENT: "test" };
  const old = { ...process.env };
  Object.assign(process.env, values);
  let accountId, disabled = 0, approved = false;
  const request = key("request"), reference = key("transaction");
  const api = { generate: async id => { accountId = id; return { uid: request, url: "sandbox" }; },
    disable: async uid => { assert.equal(uid, request); disabled++; },
    verify: async () => approved ? { providerId: "payplus", providerReference: reference, requestUid: request } : null };
  try {
    await hostedCheckout(db, table.guest, input, api);
    const account = db.collection("itemPaymentAccounts").doc(accountId);
    const details = { sessionId: table.sessionId, accountId, billAmountMinor: 10000 };
    assert.equal((await hostedCheckout(db, table.guest, { ...details, cancelLink: true }, api)).cancelPending, true);
    assert.equal(disabled, 1);
    assert.equal((await account.get()).data().status, "RESERVED");
    await assert.rejects(
      () => cancelItemPaymentAccount(db, { auth: table.guest }, { accountId }),
      { code: "failed-precondition" },
    );
    assert.equal((await account.get()).data().status, "RESERVED");
    assert.equal((await hostedCheckout(db, table.guest, { ...details, resumeLink: true }, api)).url, undefined);
    assert.equal(disabled, 1);
    approved = true;
    assert.equal((await hostedCheckout(db, table.guest, details, api)).paid, true);
    assert.equal((await account.get()).data().status, "PAID");
  } finally {
    for (const k of Object.keys(values)) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
  }
});

emulatorTest("owner PayPlus off hides guest checkout, rejects a new reservation, and leaves cash plus reserved PayPlus unchanged", async () => {
  const db = getFirestore();
  const table = await place(db);
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const input = { sessionId: table.sessionId, billAmountMinor: 10000, idempotencyKey: key("hosted"),
    selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }] };
  const values = { PAYPLUS_MODE: "sandbox", PAYPLUS_PAGE_UID: "test", PAYPLUS_RESTAURANT_ID: table.restaurantId, GAIA_ENVIRONMENT: "test" };
  const old = { ...process.env };
  Object.assign(process.env, values);
  const api = { generate: async () => ({ uid: "test", url: "sandbox" }), verify: async () => null };
  const restaurantRef = db.collection("restaurants").doc(table.restaurantId);
  try {
    const missing = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
    assert.notEqual(missing.checkout.providerId, "payplus");
    assert.notEqual(missing.checkout.mode, "hosted");
    await assert.rejects(hostedCheckout(db, table.guest, input, api), { code: "failed-precondition" });
    assert.equal(missing.cashEnabled, true);
    await restaurantRef.update({ payplusPaymentsEnabled: false });
    const hidden = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
    assert.notEqual(hidden.checkout.providerId, "payplus");
    assert.notEqual(hidden.checkout.mode, "hosted");
    assert.equal(hidden.cashEnabled, true);
    await assert.rejects(() => hostedCheckout(db, table.guest, { ...input, idempotencyKey: key("off") }, api),
      (error) => error instanceof TableSessionError && error.code === "failed-precondition");
    await assert.rejects(() => createItemPaymentAccount(db, table.guest, { ...input, idempotencyKey: key("reserve-off") }, true),
      (error) => error instanceof TableSessionError && error.code === "failed-precondition");
    await restaurantRef.update({ payplusPaymentsEnabled: true });
    const reserved = await hostedCheckout(db, table.guest, { ...input, idempotencyKey: key("on") }, api);
    assert.equal(reserved.url, "sandbox");
    await restaurantRef.update({ payplusPaymentsEnabled: false, cashPaymentsEnabled: true });
    const after = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
    assert.notEqual(after.checkout.mode, "hosted");
    const accounts = await db.collection("itemPaymentAccounts").where("tableSessionId", "==", table.sessionId).get();
    assert.equal(accounts.size, 1);
    assert.equal(accounts.docs[0].data().status, "RESERVED");
    assert.equal(accounts.docs[0].data().providerId, "payplus");
    await assert.rejects(() => cancelItemPaymentAccount(db, { auth: table.guest }, { sessionId: table.sessionId, accountId: accounts.docs[0].id }),
      /Verify provider status/);
    await restaurantRef.update({ cashPaymentsEnabled: false });
    const cashOff = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
    assert.equal(cashOff.cashEnabled, false);
    await restaurantRef.update({ cashPaymentsEnabled: true });
    assert.equal((await getGuestTableBill(db, table.guest, { sessionId: table.sessionId })).cashEnabled, true);
  } finally {
    for (const k of Object.keys(values)) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
  }
});

emulatorTest("PayPlus sandbox reserves once, verifies and records one simulated receipt", async () => {
  const db = getFirestore();
  const table = await place(db);
  await db.collection("restaurants").doc(table.restaurantId).update({ payplusPaymentsEnabled: true });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const input = { sessionId: table.sessionId, billAmountMinor: 10000, idempotencyKey: key("hosted"),
    selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }] };
  const values = { PAYPLUS_MODE: "sandbox", PAYPLUS_PAGE_UID: "test", PAYPLUS_RESTAURANT_ID: table.restaurantId, GAIA_ENVIRONMENT: "test" };
  const old = { ...process.env };
  Object.assign(process.env, values);
  let generated = 0, approved = false;
  const reference = key("verified");
  const api = { generate: async () => { generated++; return { uid: "test", url: "sandbox" }; },
    verify: async () => approved ? { providerId: "payplus", providerReference: reference } : null };
  try {
    const checkout = () => hostedCheckout(db, table.guest, input, api);
    assert.equal((await checkout()).url, "sandbox");
    assert.equal((await checkout()).pending, true);
    approved = true;
    await reconcilePayplus(db, api);
    assert.equal((await db.collection("payplusReceipts").doc(reference).get()).exists, true);
    assert.equal((await checkout()).paid, true);
    assert.equal((await checkout()).paid, true);
    assert.equal(generated, 1);
    const payments = await db.collection("payments").where("providerReference", "==", reference).get();
    assert.equal(payments.size, 1);
    assert.equal(payments.docs[0].data().simulated, true);
  } finally {
    for (const k of Object.keys(values)) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
  }
});

emulatorTest("demo checkout settles the selected amount and never stores a card number", async () => {
  const db = getFirestore();
  const table = await place(db);
  await db.collection("restaurants").doc(table.restaurantId).set({ paymentProviderId: "demo" }, { merge: true });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const payload = {
    sessionId: table.sessionId,
    providerId: "demo",
    last4: "4242",
    billAmountMinor: 10000,
    selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }],
  };
  await assert.rejects(
    () => completeGuestCheckout(db, table.guest, { ...payload, idempotencyKey: key("pan"), cardNumber: "4242424242424242" }),
    (error) => error instanceof TableSessionError && error.message.includes("Card details"),
  );
  assert.equal((await db.collection("payments").where("tableSessionId", "==", table.sessionId).get()).size, 0);
  const demoFlag = process.env.GAIA_DEMO_CHECKOUT;
  const emulatorFlag = process.env.FUNCTIONS_EMULATOR;
  delete process.env.GAIA_DEMO_CHECKOUT;
  delete process.env.FUNCTIONS_EMULATOR;
  try {
    assert.equal((await getGuestTableBill(db, table.guest, { sessionId: table.sessionId })).checkout.mode, "none");
    await assert.rejects(() => completeGuestCheckout(db, table.guest, { ...payload, idempotencyKey: key("live") }), { code: "failed-precondition" });
    assert.equal((await db.collection("payments").where("tableSessionId", "==", table.sessionId).get()).size, 0);
  } finally {
    if (demoFlag !== undefined) process.env.GAIA_DEMO_CHECKOUT = demoFlag;
    if (emulatorFlag !== undefined) process.env.FUNCTIONS_EMULATOR = emulatorFlag;
  }
  const paid = await completeGuestCheckout(db, table.guest, { ...payload, idempotencyKey: key("demo") });
  assert.equal(paid.billAmountMinor, 10000);
  assert.equal(paid.outstandingMinor, 0);
  const payment = (await db.collection("payments").where("tableSessionId", "==", table.sessionId).get()).docs[0].data();
  assert.equal(payment.method, "DEMO_CARD");
  assert.equal(payment.recordingSource, "DEMO_PROVIDER");
  assert.equal(payment.cardLast4, "4242");
  assert.equal(payment.providerId, "demo");
  assert.equal(payment.cardNumber, undefined);
  assert.equal((await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].quantityPaid, 1);
  await db.collection("restaurants").doc(table.restaurantId).set({ paymentProviderId: "none" }, { merge: true });
  await assert.rejects(
    () => completeGuestCheckout(db, table.guest, { ...payload, idempotencyKey: key("off"), billAmountMinor: 1 }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
});

emulatorTest("guest checkout fails closed unless demo is explicit and does not change the bill", async () => {
  const db = getFirestore();
  const table = await place(db);
  const submitted = await send(db, table);
  const orderRef = db.collection("orders").doc(submitted.orderId);
  const lineId = (await orderRef.get()).data().lines[0].lineId;
  const restaurantRef = db.collection("restaurants").doc(table.restaurantId);
  const sessionRef = db.collection("tableSessions").doc(table.sessionId);

  async function billSnapshot() {
    const order = (await orderRef.get()).data();
    const session = (await sessionRef.get()).data();
    const payments = await db.collection("payments").where("tableSessionId", "==", table.sessionId).get();
    const line = order.lines[0];
    return {
      payments: payments.size,
      quantityPaid: Number(line.quantityPaid ?? 0),
      quantityReserved: Number(line.quantityReserved ?? 0),
      paidMinor: Number(session.paidMinor ?? 0),
      outstandingMinor: Number(session.outstandingMinor ?? 0),
    };
  }

  async function expectBlocked() {
    const before = await billSnapshot();
    await assert.rejects(
      () => completeGuestCheckout(db, table.guest, {
        sessionId: table.sessionId,
        providerId: "demo",
        last4: "4242",
        billAmountMinor: 10000,
        idempotencyKey: key("blocked"),
        selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }],
      }),
      (error) => error instanceof TableSessionError && error.code === "failed-precondition",
    );
    assert.deepEqual(await billSnapshot(), before);
    assert.equal(before.payments, 0);
    assert.equal(before.quantityPaid, 0);
    assert.equal(before.paidMinor, 0);
  }

  await expectBlocked();
  await restaurantRef.set({ paymentProviderId: "" }, { merge: true });
  await expectBlocked();
  await restaurantRef.set({ paymentProviderId: "none" }, { merge: true });
  await expectBlocked();
  await restaurantRef.set({ paymentProviderId: "bit" }, { merge: true });
  await expectBlocked();
  await restaurantRef.delete();
  await expectBlocked();
});

async function closingPickup(db, payFirst = true) {
  const v = await integrityVisit(db);
  const runner = id("runner");
  await db.collection("stationDevices").doc(runner).set({
    restaurantId: v.restaurantId, branchId: v.branchId, active: true, mode: "RUNNERS",
  });
  const dish = await v.round();
  const [task] = await v.tasks(dish.orderId);
  const taskRef = db.collection("preparationTasks").doc(task.id);
  const tableRef = db.collection("tables").doc(v.tableId);
  const request = async (action, batchId = "") => ({
    sessionId: v.sessionId, action, batchId, tasks: [{ taskId: task.id, version: (await taskRef.get()).get("preparationVersion") }],
  });
  const ready = await advancePreparationTask(db, v.kitchenUid, await request("READY"));
  if (payFirst) await v.cash(2000);
  const served = await advancePreparationTask(db, runner, await request("SERVED", ready.batchId));
  if (!payFirst) await v.cash(2000);
  assert.equal((await v.session()).status, "CLOSED");
  assert.equal((await tableRef.get()).get("seatingStatus"), "NEEDS_CLEARING");
  const undo = await request("UNDO_SERVED", served.batchId);
  return { v, runner, dish, taskRef, tableRef, undo, request, ready, served };
}

emulatorTest("IMP-61 undo reopens only the paid visit closed by this pickup and is idempotent", async () => {
  const db = getFirestore();
  const { v, runner, dish, taskRef, tableRef, undo, request, ready } = await closingPickup(db);
  const payments = await v.payments();
  await assert.rejects(advancePreparationTask(db, v.kitchenUid, undo), { code: "permission-denied" });
  const results = await Promise.all([advancePreparationTask(db, runner, undo), advancePreparationTask(db, runner, undo)]);
  assert.deepEqual(results.map(r => r.unchanged).sort(), [false, true]);
  assert.equal(results[0].batchId, results[1].batchId);
  const session = await v.session();
  assert.equal(session.status, "OPEN");
  assert.equal(session.autoSettled, false);
  assert.equal(session.closedAt, null);
  assert.equal(session.outstandingMinor, 0);
  assert.equal(session.paidMinor, 2000);
  assert.equal(session.activeTaskCount, 1);
  assert.deepEqual(await v.payments(), payments);
  const table = (await tableRef.get()).data();
  assert.equal(table.seatingStatus, "SEATED");
  assert.equal(table.activeTableSessionId, v.sessionId);
  assert.equal(table.clearingSessionId, null);
  assert.equal((await v.order(dish.orderId)).status, "SUBMITTED");
  const task = (await taskRef.get()).data();
  assert.equal(task.status, "READY");
  assert.equal(task.readyBatchId, ready.batchId);
  assert.equal(task.servedAt, undefined);
  assert.equal(task.preparationVersion, undo.tasks[0].version + 1);
  const logs = await v.audits("PREPARATION_CARD_UNDO_SERVED");
  assert.equal(logs.length, 1);
  assert.equal(logs[0].detail.reopened, true);
  assert.equal(logs[0].detail.sourceBatchId, undo.batchId);
  await advancePreparationTask(db, runner, await request("SERVED", ready.batchId));
  assert.equal((await v.session()).status, "CLOSED");
  await assert.rejects(advancePreparationTask(db, runner, undo), { code: "failed-precondition" });
});

emulatorTest("IMP-61 clearing and a new visit both reject the old pickup undo", async () => {
  const db = getFirestore();
  const { v, runner, tableRef, taskRef, undo } = await closingPickup(db);
  const original = (await taskRef.get()).data();
  await v.clear();
  await assert.rejects(advancePreparationTask(db, runner, undo), { code: "failed-precondition" });
  const { sessionId } = await performOpenTableSession(db, v.managerUid, { tableId: v.tableId, guestLimit: 4 });
  const current = db.collection("tableSessions").doc(sessionId);
  const before = (await current.get()).data();
  await assert.rejects(advancePreparationTask(db, runner, undo), { code: "failed-precondition" });
  assert.deepEqual((await current.get()).data(), before);
  assert.equal((await tableRef.get()).get("activeTableSessionId"), sessionId);
  assert.equal((await v.session()).status, "CLOSED");
  assert.deepEqual((await taskRef.get()).data(), original);
  assert.equal((await v.audits("PREPARATION_CARD_UNDO_SERVED")).length, 0);
});

emulatorTest("IMP-61 a payment after service cannot authorize pickup undo", async () => {
  const db = getFirestore();
  const { v, runner, undo } = await closingPickup(db, false);
  await assert.rejects(advancePreparationTask(db, runner, undo), { code: "failed-precondition" });
  assert.equal((await v.session()).status, "CLOSED");
});

emulatorTest("whole cards have exact cross-device history, retry boundaries and atomic pickup vs undo", async () => {
  const db = getFirestore();
  const table = await place(db);
  const { restaurantId, branchId, kitchenUid, managerUid, sessionId, waiterUid } = table;
  const runner = id("runner");
  await db.collection("stationDevices").doc(runner).set({ restaurantId, branchId, active: true, mode: "RUNNERS" });
  const one = async () => {
    const { orderId } = await send(db, table);
    return (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs[0].ref;
  };
  const a = await one();
  const b = await one();
  await advancePreparationTask(db, kitchenUid, { taskId: a.id, status: "IN_PROGRESS" });
  const read = async () => (await db.getAll(a, b)).map((snap) => snap.data());
  const card = async (action, batchId = "") => ({ action, sessionId, batchId,
    tasks: (await read()).map((row, i) => ({ taskId: [a, b][i].id, version: row.preparationVersion })) });
  const act = (uid, data) => advancePreparationTask(db, uid, data);
  const ready = await card("READY");
  await assert.rejects(act(waiterUid, ready), { code: "permission-denied" });
  await assert.rejects(act(runner, ready), { code: "permission-denied" });
  await assert.rejects(act(kitchenUid, { ...ready, tasks: ready.tasks.slice(0, 1) }), /changed/);
  await assert.rejects(act(kitchenUid, { ...ready, tasks: [...ready.tasks, ready.tasks[0]] }), { code: "invalid-argument" });
  assert.deepEqual((await read()).map((row) => row.status), ["IN_PROGRESS", "PENDING"]);
  const [first, duplicate] = await Promise.all([act(kitchenUid, ready), act(managerUid, ready)]);
  assert.equal(first.batchId, duplicate.batchId);
  assert.notEqual(first.unchanged, duplicate.unchanged);
  const next = await one();
  const later = await act(kitchenUid, { action: "READY", sessionId, tasks: [{ taskId: next.id, version: 0 }] });
  assert.notEqual(later.batchId, first.batchId);
  const undo = await card("UNDO_READY", first.batchId);
  await assert.rejects(act(managerUid, { ...undo, batchId: later.batchId }), /changed/);
  await assert.rejects(act(managerUid, { taskId: a.id, status: "SERVED" }), /complete station card/);
  await act(managerUid, undo);
  assert.deepEqual((await read()).map((row) => row.status), ["IN_PROGRESS", "PENDING"]);
  assert.equal((await next.get()).data().status, "READY");
  await assert.rejects(act(kitchenUid, ready), /changed/);
  const fresh = await act(kitchenUid, await card("READY"));
  await assert.rejects(act(managerUid, undo), /changed/);
  const serve = await card("SERVED", fresh.batchId);
  const floor = await getTableFloor(db, managerUid, { sessionId });
  const batch = floor.tasks.filter(task => task.readyBatchId === fresh.batchId);
  assert.equal(batch.length, 2);
  const managerCard = { action: "SERVED", sessionId, batchId: fresh.batchId,
    tasks: batch.map(task => ({ taskId: task.taskId, version: task.preparationVersion })) };
  const served = await act(managerUid, managerCard);
  assert.equal(served.unchanged, false);
  assert.deepEqual(await act(managerUid, managerCard), { batchId: served.batchId, unchanged: true });
  assert.equal((await act(runner, serve)).batchId, served.batchId);
  const entries = await db.collection("auditLogs").where("restaurantId", "==", restaurantId)
    .where("action", "==", "PREPARATION_CARD_SERVED").get();
  assert.equal(entries.size, 1);
  assert.equal((await next.get()).data().status, "READY");
  assert.deepEqual((await read()).map((row) => row.servedBatchId), [served.batchId, served.batchId]);
  await act(managerUid, await card("UNDO_SERVED", served.batchId));
  await assert.rejects(act(runner, serve), /changed/);
  const pickup = await card("SERVED", fresh.batchId);
  const recall = await card("UNDO_READY", fresh.batchId);
  const race = await Promise.allSettled([act(runner, pickup), act(kitchenUid, recall)]);
  assert.equal(race.filter((result) => result.status === "fulfilled").length, 1);
  assert.deepEqual((await read()).map((row) => row.status), race[0].status === "fulfilled"
    ? ["SERVED", "SERVED"] : ["IN_PROGRESS", "PENDING"]);
});

emulatorTest("legacy waiter cannot act, stale service recall cannot undo a later completion, and demo reservations cannot become cash", async () => {
  const db = getFirestore();
  const table = await place(db);
  const { sessionId, waiterUid, managerUid, restaurantId, guest } = table;
  const requestId = id("request");
  const ref = db.collection("tableSessions").doc(sessionId).collection("serviceRequests").doc(requestId);
  await ref.set({ restaurantId, branchId: table.branchId, tableSessionId: sessionId, status: "PENDING", kind: "WATER" });
  const request = { sessionId, requestId, requestVersion: 0 };
  await assert.rejects(getBranchFloor(db, waiterUid, table), { code: "permission-denied" });
  await assert.rejects(completeGuestServiceRequest(db, waiterUid, request), { code: "permission-denied" });
  await completeGuestServiceRequest(db, managerUid, request);
  await recallGuestServiceRequest(db, managerUid, { ...request, requestVersion: 1 });
  await assert.rejects(completeGuestServiceRequest(db, managerUid, request), /changed/);
  await completeGuestServiceRequest(db, managerUid, { ...request, requestVersion: 2 });
  await assert.rejects(recallGuestServiceRequest(db, managerUid, { ...request, requestVersion: 1 }), /current/);
  assert.equal((await ref.get()).data().status, "COMPLETED");
  const { orderId } = await send(db, table);
  const { lineId } = (await db.collection("orders").doc(orderId).get()).data().lines[0];
  await db.collection("restaurants").doc(restaurantId).update({ paymentProviderId: "demo" });
  const account = await createItemPaymentAccount(db, guest, { sessionId, method: "DEMO_CARD",
    idempotencyKey: key("sim"), selections: [{ orderId, lineId, quantity: 1 }] });
  const cash = { sessionId, method: "CASH", idempotencyKey: key("collect"), billAmountMinor: account.billAmountMinor,
    accountId: account.accountId, tipAmountMinor: 0 };
  await assert.rejects(recordStaffPayment(db, waiterUid, cash), { code: "permission-denied" });
  await assert.rejects(recordStaffPayment(db, managerUid, cash), /simulated/);
  assert.equal((await getGuestTableBill(db, guest, { sessionId })).paidMinor, 0);
});

for (const state of ["pending", "in preparation", "paid", "reserved"]) {
  emulatorTest(`IMP-59 Ready undo handles a linked drink that is ${state}`, async () => {
    const db = getFirestore();
    const { sessionId, guest, itemId, kitchenUid, managerUid } = await place(db, { price: 20 });
    const item = db.collection("menuItems").doc(itemId);
    await item.update({ courseType: "main" });
    const drink = await db.collection("menuItems").add({ ...(await item.get()).data(), courseType: "drink" });
    await saveGuestDraftCart(db, guest, { sessionId, lines: [
      { lineId: "main", menuItemId: itemId, quantity: 1 },
      { lineId: "juice", menuItemId: drink.id, quantity: 1, drinkTiming: "WITH_MAINS" },
    ] });
    const { orderId } = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: key("linked") });
    const tasks = (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs;
    const food = tasks.find(task => !task.get("isDrink")).ref;
    const juice = tasks.find(task => task.get("isDrink")).ref;
    const card = async (action, batchId = "") => advancePreparationTask(db, kitchenUid, {
      sessionId, action, batchId, tasks: [{ taskId: food.id, version: (await food.get()).get("preparationVersion") }],
    });
    await advancePreparationTask(db, kitchenUid, { taskId: food.id, status: "IN_PROGRESS" });
    const ready = await card("READY");
    assert.equal((await juice.get()).get("status"), "PENDING");
    if (state === "in preparation") await advancePreparationTask(db, kitchenUid, { taskId: juice.id, status: "IN_PROGRESS" });
    const selection = {
      sessionId, billAmountMinor: 2000, tipAmountMinor: 0, idempotencyKey: key("drink"),
      selections: [{ orderId, lineId: "juice", quantity: 1 }],
    };
    if (state === "paid") await recordStaffPayment(db, managerUid, { ...selection, method: "CASH" });
    if (state === "reserved") await createGuestPaymentRequest(db, guest, selection);
    const before = (await juice.get()).data();
    await card("UNDO_READY", ready.batchId);
    const recalled = (await food.get()).data();
    assert.equal(recalled.status, "IN_PROGRESS");
    assert.equal(recalled.lastCardAction, "UNDO_READY");
    assert.equal(recalled.lastCardSource, ready.batchId);
    const after = (await juice.get()).data();
    if (state === "pending") {
      assert.equal(after.status, "HELD");
      assert.equal(after.releaseAt, "WITH_MAINS");
      assert.equal(after.eligibleAt, undefined);
    } else {
      assert.deepEqual(after, before);
    }
  });
}

emulatorTest("IMP-28 a mixed mains card releases its drink even when the unclassified item is first", async () => {
  const db = getFirestore();
  const { sessionId, guest, itemId, kitchenUid } = await place(db);
  const menu = db.collection("menuItems");
  const dish = (await menu.doc(itemId).get()).data();
  const main = await menu.add({ ...dish, courseType: "main" });
  const drink = await menu.add({ ...dish, courseType: "drink" });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [
    { lineId: "side", menuItemId: itemId, quantity: 1 },
    { lineId: "main", menuItemId: main.id, quantity: 1 },
    { lineId: "juice", menuItemId: drink.id, quantity: 1, drinkTiming: "WITH_MAINS" },
  ] });
  const { orderId } = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: key("mixed") });
  const rows = (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs;
  const task = name => rows.find(row => row.get("orderComponentId") === name);
  const juice = task("juice");
  assert.equal(juice.get("status"), "HELD");
  await advancePreparationTask(db, kitchenUid, {
    sessionId, action: "READY", tasks: [task("side"), task("main")].map(row => ({
      taskId: row.id, version: row.get("preparationVersion"),
    })),
  });
  assert.equal((await juice.ref.get()).get("status"), "PENDING");
});

emulatorTest("IMP-28 voiding the only main cancels the separate shared drink and corrects the bill", async () => {
  const db = getFirestore();
  const { sessionId, guest, itemId, managerUid } = await place(db);
  const item = db.collection("menuItems").doc(itemId);
  await item.update({ courseType: "main" });
  const drink = await db.collection("menuItems").add({ ...(await item.get()).data(), courseType: "drink" });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [
    { lineId: "main", menuItemId: itemId, quantity: 1 },
    { lineId: "juice", menuItemId: drink.id, quantity: 1, drinkTiming: "WITH_MAINS", shared: true, allocationMode: "ALL" },
  ] });
  const { orderId } = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: key("split") });
  const rows = (await db.collection("preparationTasks").where("tableSessionId", "==", sessionId).get()).docs;
  const juice = rows.find(row => row.get("isDrink"));
  assert.equal(juice.get("serviceOrderId"), orderId);
  assert.equal(juice.get("status"), "HELD");
  const correction = { sessionId, orderId, lineId: "main", action: "VOID", reason: "Guest changed order", idempotencyKey: key("void") };
  await adjustSubmittedOrderLine(db, managerUid, correction);
  await adjustSubmittedOrderLine(db, managerUid, correction);
  assert.equal((await juice.ref.get()).get("status"), "CANCELLED");
  const shared = await db.collection("orders").doc(juice.get("orderId")).get();
  assert.equal(shared.get("status"), "CANCELLED");
  assert.equal(shared.get("lines")[0].quantityCancelled, 1);
  assert.equal((await getGuestTableBill(db, guest, { sessionId })).outstandingMinor, 0);
});

emulatorTest("course recall re-holds unstarted drinks and cancellation removes only the exact linked round and extras", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 10 });
  const { sessionId, managerUid, guest, itemId, restaurantId } = table;
  const food = db.collection("menuItems").doc(itemId);
  await food.update({ courseType: "main" });
  const drink = db.collection("menuItems").doc();
  await drink.set({ ...(await food.get()).data(), courseType: "drink", name: "Juice" });
  await db.collection("modifierGroups").doc(id("extras")).set({ restaurantId, menuItemId: drink.id,
    options: [{ id: "ice", name: "Ice", priceDelta: 1, available: true }] });
  const round = async () => {
    await saveGuestDraftCart(db, guest, { sessionId, lines: [
      { lineId: "main", menuItemId: itemId, quantity: 1 },
      { lineId: "drink", menuItemId: drink.id, quantity: 1, drinkTiming: "WITH_MAINS", modifierOptionIds: ["ice"] },
    ] });
    const { orderId } = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: key("order") });
    const tasks = db.collection("preparationTasks").where("orderId", "==", orderId);
    const main = (await tasks.get()).docs.find((doc) => doc.data().orderComponentId === "main");
    return { orderId, main, drinks: async () => (await tasks.get()).docs.filter((doc) => doc.id !== main.id).map((doc) => doc.data().status) };
  };
  const first = await round();
  const move = (status) => advancePreparationTask(db, managerUid, { taskId: first.main.id, status, reason: "guest changed order" });
  await move("READY");
  assert.deepEqual(await first.drinks(), ["PENDING", "PENDING"]);
  await move("PENDING");
  assert.deepEqual(await first.drinks(), ["HELD", "HELD"]);
  const second = await round();
  await move("CANCELLED");
  assert.deepEqual(await first.drinks(), ["CANCELLED", "CANCELLED"]);
  assert.deepEqual(await second.drinks(), ["HELD", "HELD"]);
  assert.equal((await getGuestTableBill(db, guest, { sessionId })).outstandingMinor, 2100);
  await advancePreparationTask(db, managerUid, { taskId: second.main.id, status: "READY" });
  assert.deepEqual(await second.drinks(), ["PENDING", "PENDING"]);
});

emulatorTest("a kitchen tap marks ready and undo returns the previous state", async () => {
  const db = getFirestore();
  const table = await place(db);
  const submitted = await send(db, table);
  const task = (await db.collection("preparationTasks").where("orderId", "==", submitted.orderId).get()).docs[0];
  await assert.rejects(
    () => advancePreparationTask(db, table.waiterUid, { taskId: task.id, status: "READY" }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "READY" });
  assert.equal((await task.ref.get()).data().status, "READY");
  assert.equal((await task.ref.get()).data().priorStatus, "PENDING");
  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "READY" });
  assert.equal((await task.ref.get()).data().priorStatus, "PENDING");
  await assert.rejects(
    () => advancePreparationTask(db, table.waiterUid, { taskId: task.id, status: "PENDING" }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
  await assert.rejects(
    () => advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "IN_PROGRESS" }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "PENDING" });
  const returned = (await task.ref.get()).data();
  assert.equal(returned.status, "PENDING");
  assert.equal(returned.priorStatus, undefined);
  await assert.rejects(
    () => advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "PENDING" }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );

  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "IN_PROGRESS" });
  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "READY" });
  assert.equal((await task.ref.get()).data().priorStatus, "IN_PROGRESS");
  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "IN_PROGRESS" });
  assert.equal((await task.ref.get()).data().status, "IN_PROGRESS");
  assert.equal((await task.ref.get()).data().priorStatus, undefined);

  await task.ref.set({ status: "HELD" }, { merge: true });
  await assert.rejects(
    () => advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "READY" }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
  const otherBranch = id("branch");
  const otherCook = id("cook");
  await db.collection("users").doc(otherCook).set({ active: true, role: "KITCHEN_EMPLOYEE", restaurantId: table.restaurantId, branchId: otherBranch });
  await task.ref.set({ status: "PENDING" }, { merge: true });
  await assert.rejects(
    () => advancePreparationTask(db, otherCook, { taskId: task.id, status: "READY" }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
  assert.notEqual((await task.ref.get()).data().status, "READY");
});

emulatorTest("station devices can only act on their assigned operational scope", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  const { orderId } = await send(db, table);
  const task = (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs[0];
  const stationId = task.data().preparationStationId;
  const cookUid = id("device");
  const runnerUid = id("device");
  const otherUid = id("device");
  const scope = { restaurantId: table.restaurantId, branchId: table.branchId, active: true };
  await Promise.all([
    db.collection("stationDevices").doc(cookUid).set({ ...scope, stationId, mode: "KITCHEN" }),
    db.collection("stationDevices").doc(runnerUid).set({ ...scope, mode: "RUNNERS" }),
    db.collection("stationDevices").doc(otherUid).set({ ...scope, stationId: id("other-station"), mode: "BAR" }),
  ]);
  assert.deepEqual((await listKitchenStations(db, cookUid, scope)).stations.map((station) => station.id), [stationId]);
  await assert.rejects(advancePreparationTask(db, otherUid, { taskId: task.id, status: "READY" }), { code: "permission-denied" });
  await assert.rejects(advancePreparationTask(db, runnerUid, { taskId: task.id, status: "SERVED" }), { code: "permission-denied" });
  await assert.rejects(advancePreparationTask(db, cookUid, { taskId: task.id, status: "CANCELLED" }), { code: "permission-denied" });
  await advancePreparationTask(db, cookUid, { taskId: task.id, status: "READY" });
  await assert.rejects(advancePreparationTask(db, cookUid, { taskId: task.id, status: "SERVED" }), { code: "permission-denied" });
  await advancePreparationTask(db, runnerUid, { taskId: task.id, status: "SERVED" });
  assert.deepEqual((await getBranchFloor(db, runnerUid, scope)).tables, []);
  await assert.rejects(recordStaffPayment(db, runnerUid, {
    sessionId: table.sessionId, method: "CASH", idempotencyKey: key("device-cash"),
    billAmountMinor: 2000, tipAmountMinor: 0,
  }), { code: "permission-denied" });
  await db.collection("stationDevices").doc(runnerUid).update({ active: false });
  await assert.rejects(getBranchFloor(db, runnerUid, scope), { code: "permission-denied" });
});

emulatorTest("a runner recalls a served dish and collects an open cash request", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  const submitted = await send(db, table);
  const task = (await db.collection("preparationTasks").where("orderId", "==", submitted.orderId).get()).docs[0];
  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "IN_PROGRESS" });
  await advancePreparationTask(db, table.kitchenUid, { taskId: task.id, status: "READY" });
  await advancePreparationTask(db, table.managerUid, { taskId: task.id, status: "SERVED" });
  await advancePreparationTask(db, table.managerUid, { taskId: task.id, status: "READY" });
  assert.equal((await task.ref.get()).data().status, "READY");
  assert.equal((await db.collection("orders").doc(submitted.orderId).get()).data().status, "SUBMITTED");

  await db.collection("tableSessions").doc(table.sessionId).collection("participants").doc(table.guest.uid).set({ displayName: "Mia" }, { merge: true });
  const intent = await createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("cash"),
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  const floor = await getBranchFloor(db, table.managerUid, { restaurantId: table.restaurantId, branchId: table.branchId });
  const cash = floor.cashRequests.find((row) => row.intentId === intent.intentId);
  assert.equal(cash.guestName, "Mia");
  assert.equal(cash.billAmountMinor, 2000);
  await db.collection("paymentIntents").doc(intent.intentId).update({ tipAmountMinor: 150 });
  await assert.rejects(recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId, idempotencyKey: key("legacy-tip"), method: "CASH", intentId: intent.intentId,
    billAmountMinor: 2000, tipAmountMinor: 0,
  }), { code: "failed-precondition" });
  await db.collection("paymentIntents").doc(intent.intentId).update({ tipAmountMinor: 0 });
  const recorded = await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("paycash"),
    method: "CASH",
    intentId: intent.intentId,
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  const replay = await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId, idempotencyKey: key("cash-retry"), method: "CASH", intentId: intent.intentId,
    billAmountMinor: 2000, tipAmountMinor: 0,
  });
  assert.equal(replay.paymentId, recorded.paymentId);
  assert.equal(replay.alreadyRecorded, true);
  const cashPayments = await db.collection("payments").where("tableSessionId", "==", table.sessionId).get();
  assert.equal(cashPayments.size, 1);
  assert.equal(cashPayments.docs[0].data().tipAmountMinor, 0);
  const after = await getBranchFloor(db, table.managerUid, { restaurantId: table.restaurantId, branchId: table.branchId });
  assert.equal(after.cashRequests.some((row) => row.intentId === intent.intentId), false);
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().paidMinor, 2000);
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().reservedMinor, 0);
});

emulatorTest("cashHold locks the bill until collection or cancel", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  await db.collection("restaurants").doc(table.restaurantId).set({ paymentProviderId: "demo" }, { merge: true });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const held = await createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("cashhold"),
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  const locked = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(locked.reservedMinor, 2000);
  assert.equal(locked.sharedPayableMinor, 0);
  const waiting = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  assert.equal(waiting.orders[0].lines[0].lock, "waiting_for_runner");
  assert.equal(waiting.cashRequests[0].intentId, held.intentId);
  await assert.rejects(
    () => createGuestPaymentRequest(db, table.guest, {
      sessionId: table.sessionId, idempotencyKey: key("second"), billAmountMinor: 2000, tipAmountMinor: 0,
    }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
  await assert.rejects(
    () => completeGuestCheckout(db, table.guest, {
      sessionId: table.sessionId, idempotencyKey: key("card"), providerId: "demo", last4: "4242", billAmountMinor: 2000,
    }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
  await assert.rejects(
    () => cancelGuestPaymentRequest(db, { auth: anonymous(id("other")) }, { intentId: held.intentId }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
  await assert.rejects(
    () => completeGuestCheckout(db, table.guest, {
      sessionId: table.sessionId, idempotencyKey: key("badcard"), providerId: "demo", last4: "12", billAmountMinor: 2000,
    }),
    (error) => error instanceof TableSessionError && error.code === "invalid-argument",
  );
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().reservedMinor, 2000);
  const released = await cancelGuestPaymentRequest(db, { auth: table.guest }, { intentId: held.intentId });
  assert.equal(released.status, "CANCELLED");
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().reservedMinor, 0);
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().sharedPayableMinor, 2000);
  const raced = await Promise.allSettled([
    createGuestPaymentRequest(db, table.guest, {
      sessionId: table.sessionId, idempotencyKey: key("racea"), billAmountMinor: 2000, tipAmountMinor: 0,
    }),
    createGuestPaymentRequest(db, table.guest, {
      sessionId: table.sessionId, idempotencyKey: key("raceb"), billAmountMinor: 2000, tipAmountMinor: 0,
    }),
  ]);
  const won = raced.filter((result) => result.status === "fulfilled");
  assert.equal(won.length, 1);
  assert.equal(raced.filter((result) => result.status === "rejected").length, 1);
  await cancelGuestPaymentRequest(db, { auth: table.guest }, { intentId: won[0].value.intentId });
  const selected = await createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("lines"),
    billAmountMinor: 2000,
    tipAmountMinor: 0,
    selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }],
  });
  const lineHold = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  assert.equal(lineHold.orders[0].lines[0].lock, "waiting_for_runner");
  await assert.rejects(
    () => createItemPaymentAccount(db, table.guest, {
      sessionId: table.sessionId,
      idempotencyKey: key("again"),
      selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }],
    }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
  await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("collect"),
    method: "CASH",
    intentId: selected.intentId,
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  const paid = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  assert.equal(paid.orders[0].lines[0].lock, "paid");
  assert.equal(paid.paidMinor, 2000);
  assert.equal(paid.sharedPayableMinor, 0);
  await assert.rejects(
    () => cancelGuestPaymentRequest(db, { auth: table.guest }, { intentId: selected.intentId }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
});

emulatorTest("a remainder hold keeps its original quantities when a later dish is ordered", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  const first = await send(db, table);
  const firstLine = (await db.collection("orders").doc(first.orderId).get()).data().lines[0];
  const held = await createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("remainder"),
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  const intent = (await db.collection("paymentIntents").doc(held.intentId).get()).data();
  const account = (await db.collection("itemPaymentAccounts").doc(intent.accountId).get()).data();
  assert.equal(account.lines.some((line) => line.orderId === first.orderId && line.lineId === firstLine.lineId && line.quantity === 1), true);
  assert.equal((await db.collection("orders").doc(first.orderId).get()).data().lines[0].quantityReserved, 1);

  const second = await send(db, table);
  const during = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  const heldLine = during.orders.find((order) => order.orderId === first.orderId).lines[0];
  const laterLine = during.orders.find((order) => order.orderId === second.orderId).lines[0];
  assert.equal(heldLine.lock, "waiting_for_runner");
  assert.equal(laterLine.lock, "open");
  assert.equal(laterLine.availableQuantity, 1);
  const stored = (await db.collection("itemPaymentAccounts").doc(intent.accountId).get()).data();
  assert.equal(stored.lines.some((line) => line.orderId === second.orderId), false);

  await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("collect-remainder"),
    method: "CASH",
    intentId: held.intentId,
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  const after = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  const paidLine = after.orders.find((order) => order.orderId === first.orderId).lines[0];
  const unpaidLine = after.orders.find((order) => order.orderId === second.orderId).lines[0];
  assert.equal(paidLine.lock, "paid");
  assert.equal((await db.collection("orders").doc(first.orderId).get()).data().lines[0].quantityPaid, 1);
  assert.equal(unpaidLine.lock, "open");
  assert.equal(unpaidLine.availableQuantity, 1);
  assert.equal((await db.collection("orders").doc(second.orderId).get()).data().lines[0].quantityPaid, 0);
  const selected = await createItemPaymentAccount(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("later-only"),
    selections: [{ orderId: second.orderId, lineId: unpaidLine.lineId, quantity: 1 }],
  });
  assert.equal(selected.billAmountMinor, 2000);
  await cancelItemPaymentAccount(db, { auth: table.guest }, { accountId: selected.accountId });
  assert.equal((await db.collection("orders").doc(first.orderId).get()).data().lines[0].quantityPaid, 1);
  assert.equal((await db.collection("orders").doc(second.orderId).get()).data().lines[0].quantityReserved, 0);
});

emulatorTest("cancelling a remainder hold releases only the quantities it reserved", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  const first = await send(db, table);
  const held = await createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("remainder-cancel"),
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  const second = await send(db, table);
  await cancelGuestPaymentRequest(db, { auth: table.guest }, { intentId: held.intentId });
  const original = (await db.collection("orders").doc(first.orderId).get()).data().lines[0];
  const later = (await db.collection("orders").doc(second.orderId).get()).data().lines[0];
  assert.equal(original.quantityReserved, 0);
  assert.equal(original.quantityPaid, 0);
  assert.equal(later.quantityReserved, 0);
  assert.equal(later.quantityPaid, 0);
  const bill = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  assert.equal(bill.orders.find((order) => order.orderId === first.orderId).lines[0].lock, "open");
  assert.equal(bill.orders.find((order) => order.orderId === second.orderId).lines[0].lock, "open");
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().reservedMinor, 0);
});

emulatorTest("two remainder holds cannot reserve the same quantity", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  await send(db, table);
  const raced = await Promise.allSettled([
    createGuestPaymentRequest(db, table.guest, {
      sessionId: table.sessionId, idempotencyKey: key("race-left"), billAmountMinor: 2000, tipAmountMinor: 0,
    }),
    createGuestPaymentRequest(db, table.guest, {
      sessionId: table.sessionId, idempotencyKey: key("race-right"), billAmountMinor: 2000, tipAmountMinor: 0,
    }),
  ]);
  assert.equal(raced.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(raced.filter((result) => result.status === "rejected").length, 1);
  const orders = await db.collection("orders").where("tableSessionId", "==", table.sessionId).get();
  const reserved = orders.docs.reduce((sum, doc) => sum + doc.data().lines.reduce((lineSum, line) => lineSum + Number(line.quantityReserved ?? 0), 0), 0);
  assert.equal(reserved, 1);
  const session = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(session.reservedMinor, 2000);
  assert.equal(session.paidMinor, 0);
  const bill = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  assert.equal(bill.orders[0].lines[0].lock, "waiting_for_runner");
  assert.equal(bill.orders[0].lines[0].availableQuantity, 0);
});

emulatorTest("a legacy amount-only hold cannot be collected and can be replaced", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  await db.collection("restaurants").doc(table.restaurantId).set({ paymentProviderId: "demo" }, { merge: true });
  const first = await send(db, table);
  const intentRef = db.collection("paymentIntents").doc();
  await intentRef.set({
    restaurantId: table.restaurantId,
    branchId: table.branchId,
    tableSessionId: table.sessionId,
    participantAuthUid: table.guest.uid,
    billAmountMinor: 2000,
    tipAmountMinor: 0,
    holdMinor: 2000,
    status: "OPEN",
  });
  await db.collection("tableSessions").doc(table.sessionId).update({ reservedMinor: 2000, sharedPayableMinor: 0 });
  const before = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  const beforeLine = (await db.collection("orders").doc(first.orderId).get()).data().lines[0];
  const collectKey = key("legacy-collect");
  const legacyAttempt = {
    sessionId: table.sessionId,
    idempotencyKey: collectKey,
    method: "CASH",
    intentId: intentRef.id,
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  };
  const rejected = (error) => error instanceof TableSessionError
    && error.code === "failed-precondition"
    && error.message === "This is a legacy cash request. Cancel it and ask the guest to request cash again.";
  await assert.rejects(() => recordStaffPayment(db, table.managerUid, legacyAttempt), rejected);
  await assert.rejects(() => recordStaffPayment(db, table.managerUid, legacyAttempt), rejected);
  await assert.rejects(
    () => recordStaffPayment(db, table.managerUid, { ...legacyAttempt, idempotencyKey: key("legacy-with-account"), accountId: id("account") }),
    rejected,
  );
  await assert.rejects(
    () => recordStaffPayment(db, table.managerUid, {
      sessionId: table.sessionId, idempotencyKey: key("legacy-plain"), method: "CASH", billAmountMinor: 2000, tipAmountMinor: 0,
    }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
  await assert.rejects(
    () => completeGuestCheckout(db, table.guest, {
      sessionId: table.sessionId, idempotencyKey: key("legacy-card"), providerId: "demo", last4: "4242", billAmountMinor: 2000,
    }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
  const during = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  const duringLine = (await db.collection("orders").doc(first.orderId).get()).data().lines[0];
  assert.equal(during.paidMinor, before.paidMinor);
  assert.equal(during.reservedMinor, before.reservedMinor);
  assert.equal(during.outstandingMinor, before.outstandingMinor);
  assert.equal(during.sharedPayableMinor, before.sharedPayableMinor);
  assert.equal(duringLine.quantityPaid, beforeLine.quantityPaid ?? 0);
  assert.equal(duringLine.quantityReserved, beforeLine.quantityReserved ?? 0);
  assert.equal((await intentRef.get()).data().status, "OPEN");
  assert.equal((await db.collection("payments").where("tableSessionId", "==", table.sessionId).get()).size, 0);

  const second = await send(db, table);
  await assert.rejects(
    () => recordStaffPayment(db, table.managerUid, { ...legacyAttempt, idempotencyKey: key("legacy-after-dish") }),
    rejected,
  );
  assert.equal((await db.collection("orders").doc(first.orderId).get()).data().lines[0].quantityPaid ?? 0, 0);
  assert.equal((await db.collection("orders").doc(second.orderId).get()).data().lines[0].quantityPaid ?? 0, 0);
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().paidMinor, 0);
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().reservedMinor, 2000);

  const released = await cancelGuestPaymentRequest(db, { auth: table.guest }, { intentId: intentRef.id });
  assert.equal(released.status, "CANCELLED");
  assert.equal((await db.collection("orders").doc(first.orderId).get()).data().lines[0].quantityPaid ?? 0, 0);
  assert.equal((await db.collection("orders").doc(second.orderId).get()).data().lines[0].quantityReserved ?? 0, 0);
  const releasedSession = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(releasedSession.reservedMinor, 0);
  assert.equal(releasedSession.paidMinor, 0);
  assert.equal(releasedSession.sharedPayableMinor, 4000);

  const replaced = await createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("replaced-remainder"),
    billAmountMinor: 4000,
    tipAmountMinor: 0,
  });
  const replacedIntent = (await db.collection("paymentIntents").doc(replaced.intentId).get()).data();
  const account = (await db.collection("itemPaymentAccounts").doc(replacedIntent.accountId).get()).data();
  assert.equal(account.lines.filter((line) => !line.optionId).length, 2);
  assert.equal((await db.collection("orders").doc(first.orderId).get()).data().lines[0].quantityReserved, 1);
  assert.equal((await db.collection("orders").doc(second.orderId).get()).data().lines[0].quantityReserved, 1);
  await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("collect-replaced"),
    method: "CASH",
    intentId: replaced.intentId,
    billAmountMinor: 4000,
    tipAmountMinor: 0,
  });
  assert.equal((await db.collection("orders").doc(first.orderId).get()).data().lines[0].quantityPaid, 1);
  assert.equal((await db.collection("orders").doc(second.orderId).get()).data().lines[0].quantityPaid, 1);
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().paidMinor, 4000);

  const third = await send(db, table);
  await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("plain-cash"),
    method: "CASH",
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  assert.equal((await db.collection("orders").doc(third.orderId).get()).data().lines[0].quantityPaid, 1);
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().paidMinor, 6000);
});

emulatorTest("a whole-bill payment marks the lines paid, and a card closes the runner request", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  await db.collection("restaurants").doc(table.restaurantId).set({ paymentProviderId: "demo" }, { merge: true });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;

  await legacyUnallocatedPayment(db, table, 1000);
  const partial = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0];
  assert.equal(partial.quantityPaid, 0);
  await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("rest"),
    method: "CASH",
    billAmountMinor: 1000,
    tipAmountMinor: 0,
  });
  const settled = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  assert.equal(settled.orders[0].lines[0].lock, "paid");
  assert.equal(settled.sharedPayableMinor, 0);

  const second = await send(db, table);
  const held = await createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("whole"),
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  await recordStaffPayment(db, table.managerUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("collect-whole"),
    method: "CASH",
    intentId: held.intentId,
    billAmountMinor: 2000,
    tipAmountMinor: 0,
  });
  const collected = (await db.collection("orders").doc(second.orderId).get()).data().lines[0];
  assert.equal(collected.quantityPaid, 1);
  assert.equal((await getGuestTableBill(db, table.guest, { sessionId: table.sessionId })).orders.find((order) => order.orderId === second.orderId).lines[0].lock, "paid");

  const third = await send(db, table);
  const thirdLine = (await db.collection("orders").doc(third.orderId).get()).data().lines[0].lineId;
  const cash = await createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("line-cash"),
    billAmountMinor: 2000,
    tipAmountMinor: 0,
    selections: [{ orderId: third.orderId, lineId: thirdLine, quantity: 1 }],
  });
  const accountId = (await db.collection("paymentIntents").doc(cash.intentId).get()).data().accountId;
  await completeGuestCheckout(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("card-account"),
    providerId: "demo",
    last4: "4242",
    accountId,
    billAmountMinor: 2000,
  });
  assert.equal((await db.collection("paymentIntents").doc(cash.intentId).get()).data().status, "RECORDED");
  const floor = await getBranchFloor(db, table.managerUid, { restaurantId: table.restaurantId, branchId: table.branchId });
  assert.equal(floor.cashRequests.some((request) => request.intentId === cash.intentId), false);

  const fourth = await send(db, table, 2);
  const fourthLine = (await db.collection("orders").doc(fourth.orderId).get()).data().lines[0].lineId;
  await createGuestPaymentRequest(db, table.guest, {
    sessionId: table.sessionId,
    idempotencyKey: key("half"),
    billAmountMinor: 2000,
    tipAmountMinor: 0,
    selections: [{ orderId: fourth.orderId, lineId: fourthLine, quantity: 1 }],
  });
  const half = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  const openLine = half.orders.find((order) => order.orderId === fourth.orderId).lines[0];
  assert.equal(openLine.availableQuantity, 1);
  assert.equal(openLine.lock, "open");
  assert.equal(lineId.length > 0, true);
});

emulatorTest("cancelling a dish cancels its extras, and a shift manager cannot retarget the menu", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  const submitted = await send(db, table);
  const orderRef = db.collection("orders").doc(submitted.orderId);
  const order = (await orderRef.get()).data();
  const line = order.lines[0];
  line.modifiers = [{
    optionId: "extra",
    groupId: "group",
    nameSnapshot: "Extra sauce",
    unitPriceMinor: 500,
    quantity: 1,
    quantityCancelled: 0,
    quantityReserved: 0,
    quantityPaid: 0,
    preparationStationId: table.stationId,
  }];
  await orderRef.update({ lines: order.lines, subtotalMinor: 2500 });
  const modifierTask = db.collection("preparationTasks").doc();
  await modifierTask.set({
    restaurantId: table.restaurantId,
    branchId: table.branchId,
    tableSessionId: table.sessionId,
    orderId: submitted.orderId,
    orderComponentId: `${line.lineId}:extra`,
    primaryComponent: false,
    status: "PENDING",
    nameSnapshot: "Extra sauce",
    quantity: 1,
    preparationStationId: table.stationId,
  });
  const primary = (await db.collection("preparationTasks").where("orderId", "==", submitted.orderId).where("primaryComponent", "==", true).get()).docs[0];
  await advancePreparationTask(db, table.managerUid, { taskId: primary.id, status: "CANCELLED", reason: "wrong dish" });
  const cancelled = (await orderRef.get()).data().lines[0];
  assert.equal(cancelled.quantityCancelled, 1);
  assert.equal(cancelled.modifiers[0].quantityCancelled, 1);
  assert.equal((await modifierTask.get()).data().status, "CANCELLED");

  const sharedId = id("shared-item");
  await db.collection("menuItems").doc(sharedId).set({
    restaurantId: table.restaurantId,
    name: "Shared bread",
    price: 10,
    currency: "ILS",
    available: true,
    preparationStationId: table.stationId,
  });
  await assert.rejects(
    () => setMenuItemPreparationStation(db, table.managerUid, { menuItemId: sharedId, stationId: table.stationId }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
  await setMenuItemPreparationStation(db, table.ownerUid, { menuItemId: sharedId, stationId: table.stationId });
  const saved = (await db.collection("menuItems").doc(sharedId).get()).data();
  assert.equal(saved.preparationStationId, table.stationId);
  assert.equal(saved.branchId, undefined);
});

emulatorTest("held components block direct, remainder, reserved and staff paths; rejection still removes the charge", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  const { sessionId, guest, managerUid, itemId, restaurantId } = table;
  await db.collection("restaurants").doc(restaurantId).update({ paymentProviderId: "demo" });
  await db.collection("modifierGroups").doc(id("extras")).set({
    restaurantId, menuItemId: itemId, options: [{ id: "extra", name: "Extra", priceDelta: 5, available: true }],
  });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [
    { lineId: "held", menuItemId: itemId, quantity: 1, allergyFlag: true, modifierOptionIds: ["extra"] },
    { lineId: "open", menuItemId: itemId, quantity: 1 },
  ] });
  const { orderId } = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: key("hold") });
  const bill = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(bill.orders[0].lines[0].availableQuantity, 0);
  const selection = { orderId, lineId: "held", quantity: 1 };
  for (const selections of [[], [selection], [{ ...selection, optionId: "extra" }]]) {
    const amount = selections.length ? (selections[0].optionId ? 500 : 2500) : 4500;
    const payload = { sessionId, selections, billAmountMinor: amount, tipAmountMinor: 0, idempotencyKey: key("attempt") };
    if (selections.length) await assert.rejects(createItemPaymentAccount(db, guest, payload), { code: "failed-precondition" });
    await assert.rejects(createGuestPaymentRequest(db, guest, payload), { code: "failed-precondition" });
    await assert.rejects(completeGuestCheckout(db, guest, { ...payload, last4: "4242", providerId: "demo" }), { code: "failed-precondition" });
    await assert.rejects(recordStaffPayment(db, managerUid, { ...payload, method: "CASH" }), { code: "failed-precondition" });
  }
  const open = { orderId, lineId: "open", quantity: 1 };
  const checkout = { sessionId, selections: [open], billAmountMinor: 2000, providerId: "demo", idempotencyKey: key("checkout") };
  await assert.rejects(completeGuestCheckout(db, guest, { ...checkout, last4: "0000" }), /declined/);
  const noPayment = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(noPayment.paidMinor, 0);
  assert.equal(noPayment.accounts.length, 0);
  const paid = await completeGuestCheckout(db, guest, { ...checkout, last4: "4242", idempotencyKey: key("retry") });
  assert.equal(paid.outstandingMinor, 2500);
  const tasks = (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs;
  await advancePreparationTask(db, managerUid, { taskId: tasks.find((doc) => doc.data().orderComponentId === "open").id, status: "SERVED" });
  const decision = { sessionId, taskId: tasks.find((doc) => doc.data().orderComponentId === "held").id, decision: "REJECT", reason: "Contains allergen" };
  await approveGuestOrderLine(db, managerUid, decision);
  await approveGuestOrderLine(db, managerUid, decision);
  const after = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(after.grossTotalMinor, 2000);
  assert.equal(after.sessionStatus, "CLOSED");
  assert.equal(after.heldItems[0].rejectedReason, decision.reason);
});

emulatorTest("disabled methods cannot lock items, and old reservations cannot settle a held line", async () => {
  const db = getFirestore();
  const table = await place(db);
  const { sessionId, restaurantId, managerUid, guest } = table;
  const { orderId } = await send(db, table);
  const task = (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs[0];
  const lineId = task.data().orderComponentId;
  const config = db.collection("restaurants").doc(restaurantId);
  const account = { sessionId, idempotencyKey: key("reserve"), selections: [{ orderId, lineId, quantity: 1 }] };
  await config.update({ cashPaymentsEnabled: false, paymentProviderId: "none" });
  await assert.rejects(createItemPaymentAccount(db, guest, account), /payment method/);
  await config.update({ paymentProviderId: "demo" });
  await assert.rejects(createItemPaymentAccount(db, guest, { ...account, method: "CASH" }), /payment method/);
  await config.update({ cashPaymentsEnabled: true });
  const { accountId, billAmountMinor } = await createItemPaymentAccount(db, guest, account);
  // Reproduce a pre-fix account that already reserved a held item.
  await task.ref.update({ status: "HELD", approvalPending: true });
  const payment = { sessionId, accountId, billAmountMinor, idempotencyKey: key("settle"), tipAmountMinor: 0 };
  await assert.rejects(recordStaffPayment(db, managerUid, { ...payment, method: "CASH" }), /Held items/);
  await assert.rejects(completeGuestCheckout(db, guest, { ...payment, providerId: "demo", last4: "4242" }), /Held items/);
  const reject = { sessionId, taskId: task.id, decision: "REJECT", reason: "Requires review" };
  await assert.rejects(approveGuestOrderLine(db, managerUid, reject), /Reserved or paid/);
  await cancelItemPaymentAccount(db, { auth: guest }, { sessionId, accountId });
  await approveGuestOrderLine(db, managerUid, reject);
  const bill = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(bill.outstandingMinor, 0);
  assert.equal(bill.paidMinor, 0);
  const tableRef = db.collection("tables").doc(table.tableId);
  await tableRef.update({ activeTableSessionId: "another-visit" });
  await assert.rejects(closeTableSession(db, managerUid, { sessionId, mode: "NORMAL" }), /no longer active/);
  assert.equal((await tableRef.get()).data().activeTableSessionId, "another-visit");
});

emulatorTest("IMP-51 three-way agorot split, cash undo and final settlement stay bound to the same visit", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 40 });
  const { sessionId, guest, managerUid, restaurantId, branchId } = table;
  const tableRef = db.collection("tables").doc(table.tableId);
  const publicToken = (await tableRef.get()).data().publicToken;
  for (const name of ["Ben", "Eli"]) await performGuestJoin(db, anonymous(id(name)), { publicToken, displayName: name });
  const { orderId } = await submitGuestOrder(db, guest, {
    sessionId, shared: true, allocationMode: "ALL", idempotencyKey: key("share"), lines: [{ lineId: "bread", menuItemId: table.itemId, quantity: 1 }],
  });
  const taskId = (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs[0].id;
  await advancePreparationTask(db, managerUid, { taskId, status: "SERVED" });
  const bill = () => getGuestTableBill(db, guest, { sessionId });
  const shares = (await bill()).orders[0].lines[0].shares;
  assert.deepEqual(shares.map((share) => share.amountMinor), [1334, 1333, 1333]);
  const reserve = () => createGuestPaymentRequest(db, guest, {
    sessionId, idempotencyKey: key("one-share"), billAmountMinor: 1334, tipAmountMinor: 0,
    selections: [{ orderId, lineId: "bread", shareParticipantId: shares[0].participantId, quantity: 1 }],
  });
  const cash = await reserve();
  await assert.rejects(reserve(), { code: "failed-precondition" });
  const edit = () => setSharedDishAllocation(db, guest, { sessionId, orderId, mode: "SUBSET", participantIds: [guest.uid] });
  await assert.rejects(edit(), { code: "failed-precondition" });
  const runner = id("runner");
  await db.collection("stationDevices").doc(runner).set({ restaurantId, branchId, active: true, mode: "RUNNERS" });
  const collect = (intentId, amount) => recordStaffPayment(db, runner, {
    sessionId, method: "CASH", intentId, idempotencyKey: key("collect"), billAmountMinor: amount, tipAmountMinor: 0,
  });
  await db.collection("restaurants").doc(restaurantId).update({ cashPaymentsEnabled: false });
  await assert.rejects(createGuestPaymentRequest(db, guest, {
    sessionId, idempotencyKey: key("disabled"), billAmountMinor: 2666, tipAmountMinor: 0,
  }), /turned off/);
  await assert.rejects(recordStaffPayment(db, managerUid, {
    sessionId, method: "CASH", idempotencyKey: key("manual"), billAmountMinor: 2666,
  }), /turned off/);
  const first = await collect(cash.intentId, 1334);
  assert.equal((await collect(cash.intentId, 1334)).alreadyRecorded, true);
  await db.collection("restaurants").doc(restaurantId).update({ cashPaymentsEnabled: true });
  await assert.rejects(edit(), { code: "failed-precondition" });
  assert.equal((await bill()).payments[0].coverage[0].guestId, shares[0].participantId);
  const rest = await createGuestPaymentRequest(db, guest, {
    sessionId, idempotencyKey: key("remainder"), billAmountMinor: 2666, tipAmountMinor: 0,
  });
  const last = await collect(rest.intentId, 2666);
  assert.equal((await tableRef.get()).data().clearingSessionId, sessionId);
  assert.equal((await bill()).sessionStatus, "CLOSED");
  const doneCash = async () => (await getBranchFloor(db, runner, { restaurantId, branchId })).doneCashRequests;
  assert.deepEqual((await doneCash()).map((row) => row.paymentId), [last.paymentId]);
  const undo = (paymentId) => recordStaffPayment(db, runner, { action: "UNDO_CASH", sessionId, paymentId });
  await assert.rejects(undo(first.paymentId), { code: "failed-precondition" });
  const reversal = await undo(last.paymentId);
  assert.equal((await undo(last.paymentId)).alreadyReversed, true);
  assert.deepEqual((await doneCash()).map(row => row.paymentId), [first.paymentId]);
  assert.equal((await tableRef.get()).data().activeTableSessionId, sessionId);
  const restored = await bill();
  assert.equal(restored.paidMinor, 1334);
  assert.equal(restored.sharedPayableMinor, 0);
  assert.equal(restored.cashRequests[0].intentId, reversal.intentId);
  await assert.rejects(collect(rest.intentId, 2666), { code: "failed-precondition" });
  const corrected = await collect(reversal.intentId, 2666);
  assert.equal((await bill()).paidMinor, 4000);
  await tableRef.update({ seatingStatus: "FREE" });
  assert.deepEqual(await doneCash(), []);
  await assert.rejects(undo(corrected.paymentId), { code: "failed-precondition" });
});

emulatorTest("IMP-52 managers can reverse an earlier cash collection once with an audited reason", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const { sessionId, managerUid, guest, restaurantId, branchId } = v;
  const dish = await v.round(guest, 3);
  const runner = id("runner");
  await db.collection("stationDevices").doc(runner).set({ restaurantId, branchId, mode: "RUNNERS", active: true });
  const collect = async () => {
    const { intentId } = await createGuestPaymentRequest(db, guest, {
      sessionId, billAmountMinor: 2000, tipAmountMinor: 0, selections: [pick(dish)], idempotencyKey: key("request"),
    });
    return v.cash(2000, { intentId }, runner);
  };
  const first = await collect();
  const second = await collect();
  const cash = { sessionId, paymentId: first.paymentId, action: "REVERSE_CASH", reason: "Duplicate entry" };
  await assert.rejects(recordStaffPayment(db, runner, cash), { code: "permission-denied" });
  await assert.rejects(recordStaffPayment(db, runner, { ...cash, action: "UNDO_CASH" }), { code: "failed-precondition" });
  await assert.rejects(recordStaffPayment(db, managerUid, { ...cash, reason: " " }), { code: "invalid-argument" });
  const accountId = (await v.payments()).find(row => row.id === first.paymentId).itemPaymentAccountId;
  await assert.rejects(closeItemPaymentAccount(db, managerUid, { accountId }), { code: "failed-precondition" });
  const result = await recordStaffPayment(db, managerUid, cash);
  assert.equal((await recordStaffPayment(db, managerUid, cash)).alreadyReversed, true);
  assert.equal((await v.session()).outstandingMinor, 4000);
  assert.equal((await v.session()).paidMinor, 2000);
  assert.equal((await v.session()).reservedMinor, 2000);
  assert.equal((await v.session()).lastPaymentId, second.paymentId);
  assert.equal((await v.payments()).find(row => row.id === first.paymentId).status, "REVERSED");
  const audit = await v.audits("CASH_COLLECTION_REVERSED");
  assert.equal(audit.length, 1);
  assert.equal(audit[0].detail.reason, cash.reason);
  assert.equal(audit[0].detail.intentId, result.intentId);
  const floor = await getBranchFloor(db, runner, { restaurantId, branchId });
  assert.deepEqual(floor.doneCashRequests.map(row => row.paymentId), [second.paymentId]);
});

emulatorTest("IMP-52 manager reverses manual cash without creating a runner request", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const dish = await v.round(v.guest, 3);
  const first = await v.cash(2000, { selections: [pick(dish)] });
  const second = await v.cash(2000, { selections: [pick(dish)] });
  await recordStaffPayment(db, v.managerUid, {
    action: "REVERSE_CASH", sessionId: v.sessionId, paymentId: first.paymentId, reason: "Wrong diner",
  });
  assert.equal((await v.session()).sharedPayableMinor, 4000);
  assert.equal((await v.session()).lastPaymentId, second.paymentId);
  assert.equal((await v.line(dish.orderId)).quantityPaid, 1);
});

emulatorTest("after two guests pay different shares, remaining unpaid shares match the locked allocation", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 40 });
  const publicToken = (await db.collection("tables").doc(table.tableId).get()).data().publicToken;
  const ben = anonymous(id("ben"));
  const eli = anonymous(id("eli"));
  await performGuestJoin(db, ben, { publicToken, displayName: "Ben" });
  await performGuestJoin(db, eli, { publicToken, displayName: "Eli" });
  const { orderId } = await submitGuestOrder(db, table.guest, {
    sessionId: table.sessionId, shared: true, allocationMode: "ALL", idempotencyKey: key("share-pay"),
    lines: [{ lineId: "bread", menuItemId: table.itemId, quantity: 1 }],
  });
  const taskId = (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs[0].id;
  await advancePreparationTask(db, table.managerUid, { taskId, status: "SERVED" });
  const bill = (guest) => getGuestTableBill(db, guest, { sessionId: table.sessionId });
  const shares = (await bill(table.guest)).orders[0].lines[0].shares;
  assert.deepEqual(shares.map((share) => share.amountMinor).sort((a, b) => b - a), [1334, 1333, 1333]);
  const pay = async (guest, participantId, amount) => {
    const intent = await createGuestPaymentRequest(db, guest, {
      sessionId: table.sessionId, idempotencyKey: key("share"), billAmountMinor: amount, tipAmountMinor: 0,
      selections: [{ orderId, lineId: "bread", shareParticipantId: participantId, quantity: 1 }],
    });
    const reservedView = (await db.collection("tableSessions").doc(table.sessionId).collection("guestView").doc("current").get()).data();
    assert.equal(reservedView?.sharedItems?.[0]?.locked, true);
    const runner = id("runner");
    await db.collection("stationDevices").doc(runner).set({
      restaurantId: table.restaurantId, branchId: table.branchId, active: true, mode: "RUNNERS",
    });
    await recordStaffPayment(db, runner, {
      sessionId: table.sessionId, method: "CASH", intentId: intent.intentId, idempotencyKey: key("collect"),
      billAmountMinor: amount, tipAmountMinor: 0,
    });
  };
  const first = shares[0];
  const second = shares[1];
  await pay(table.guest, first.participantId, first.amountMinor);
  await pay(ben, second.participantId, second.amountMinor);
  const after = await bill(table.guest);
  const remaining = after.orders[0].lines[0].shares.filter((share) => share.status !== "PAID");
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].amountMinor, shares[2].amountMinor);
  assert.equal(after.outstandingMinor, remaining[0].amountMinor);
  assert.equal(after.paidMinor, first.amountMinor + second.amountMinor);
  await assert.rejects(
    () => setSharedDishAllocation(db, table.guest, {
      sessionId: table.sessionId, orderId, mode: "SUBSET", participantIds: [table.guest.uid],
    }),
    { code: "failed-precondition" },
  );
});

emulatorTest("only a manager or owner can void, edit or comp a sent line with a required reason", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 40 });
  const submitted = await send(db, table);
  const order = (await db.collection("orders").doc(submitted.orderId).get()).data();
  const lineId = order.lines[0].lineId;
  const payload = { sessionId: table.sessionId, orderId: submitted.orderId, lineId, action: "VOID", reason: "wrong dish", idempotencyKey: key("void") };
  await assert.rejects(() => adjustSubmittedOrderLine(db, table.waiterUid, payload), { code: "permission-denied" });
  await assert.rejects(() => adjustSubmittedOrderLine(db, table.managerUid, { ...payload, reason: "  " }), { code: "invalid-argument" });
  const other = await place(db);
  await assert.rejects(() => adjustSubmittedOrderLine(db, other.managerUid, payload), { code: "permission-denied" });
  await adjustSubmittedOrderLine(db, table.ownerUid, { ...payload, action: "EDIT", notes: "no onion", quantity: 1, idempotencyKey: key("edit") });
  const voided = await adjustSubmittedOrderLine(db, table.managerUid, payload);
  assert.equal(voided.action, "VOID");
  const after = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0];
  assert.equal(after.quantityCancelled, 1);
  assert.equal((await db.collection("tableSessions").doc(table.sessionId).get()).data().outstandingMinor, 0);
  const audit = (await db.collection("auditLogs").where("action", "==", "ORDER_LINE_VOIDED").get()).docs
    .find((doc) => doc.data().detail.sessionId === table.sessionId);
  assert.equal(audit.data().detail.reason, "wrong dish");
  const second = await send(db, table);
  const secondLine = (await db.collection("orders").doc(second.orderId).get()).data().lines[0].lineId;
  await adjustSubmittedOrderLine(db, table.managerUid, {
    sessionId: table.sessionId, orderId: second.orderId, lineId: secondLine, action: "COMP", reason: "guest complaint", idempotencyKey: key("comp"),
  });
  const comp = (await db.collection("auditLogs").where("action", "==", "ORDER_LINE_COMPED").get()).docs
    .find((doc) => doc.data().detail.orderId === second.orderId);
  assert.equal(comp.data().detail.reason, "guest complaint");
});

emulatorTest("IMP-02 allows the owner to read their branch but denies foreign owners and unpaid seat closure", async () => {
  const db = getFirestore();
  const table = await place(db);
  const other = await place(db);
  await send(db, table);
  const scope = { restaurantId: table.restaurantId, branchId: table.branchId };
  const floor = await getBranchFloor(db, table.ownerUid, scope);
  assert.ok(floor.tables.some(row => row.sessionId === table.sessionId && row.outstandingMinor > 0));
  await assert.rejects(getBranchFloor(db, other.ownerUid, scope), { code: "permission-denied" });
  await assert.rejects(closeUnpaidSeat(db, table.ownerUid, {
    sessionId: table.sessionId, participantId: table.guest.uid, reason: "left",
  }), { code: "permission-denied" });
  assert.equal((await getGuestTableBill(db, table.guest, { sessionId: table.sessionId })).outstandingMinor, 10000);
});

emulatorTest("reserved or held sent items stay locked against void and unpaid seat close", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 40 });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  await createItemPaymentAccount(db, table.guest, {
    sessionId: table.sessionId, idempotencyKey: key("lock"), selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }],
  });
  await assert.rejects(() => adjustSubmittedOrderLine(db, table.managerUid, {
    sessionId: table.sessionId, orderId: submitted.orderId, lineId, action: "VOID", reason: "too late", idempotencyKey: key("late"),
  }), { code: "failed-precondition" });
  await assert.rejects(() => closeUnpaidSeat(db, table.ownerUid, {
    sessionId: table.sessionId, participantId: table.guest.uid, reason: "left",
  }), { code: "permission-denied" });
});

emulatorTest("a guest complaint can request a pinned remake that the manager prices once", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 40 });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const first = await requestGuestComplaint(db, table.guest, {
    sessionId: table.sessionId, kind: "RETURN_DISH", note: "cold", remakeRequested: true,
    orderId: submitted.orderId, lineId,
  });
  const again = await requestGuestComplaint(db, table.guest, {
    sessionId: table.sessionId, kind: "RETURN_DISH", note: "cold", remakeRequested: true,
    orderId: submitted.orderId, lineId,
  });
  assert.equal(again.remakeId, first.remakeId);
  const remake = (await db.collection("preparationTasks").doc(first.taskId).get()).data();
  assert.equal(remake.remake, true);
  assert.equal(remake.pinned, true);
  assert.equal(remake.status, "PENDING");
  const floor = await getTableFloor(db, table.managerUid, { sessionId: table.sessionId });
  assert.equal(floor.remakes[0].remakeId, first.remakeId);
  assert.equal(floor.complaints[0].note, "cold");
  const priced = await priceRemake(db, table.managerUid, {
    sessionId: table.sessionId, remakeId: first.remakeId, charge: "ONCE", reason: "kitchen remake",
  });
  assert.equal(priced.chargeMinor, 0);
  await assert.rejects(() => priceRemake(db, table.managerUid, {
    sessionId: table.sessionId, remakeId: first.remakeId, charge: "TWICE", reason: "changed mind",
  }), { code: "failed-precondition" });
  const requested = (await db.collection("auditLogs").where("action", "==", "REMAKE_REQUESTED").get()).docs
    .find((doc) => doc.data().detail.remakeId === first.remakeId);
  const pricedLog = (await db.collection("auditLogs").where("action", "==", "REMAKE_PRICED").get()).docs
    .find((doc) => doc.data().detail.remakeId === first.remakeId);
  assert.equal(requested.data().detail.reason, "cold");
  assert.equal(pricedLog.data().detail.charge, "ONCE");
  const twiceTable = await place(db, { price: 40 });
  const twiceOrder = await send(db, twiceTable);
  const twiceLine = (await db.collection("orders").doc(twiceOrder.orderId).get()).data().lines[0].lineId;
  const twice = await requestGuestComplaint(db, twiceTable.guest, {
    sessionId: twiceTable.sessionId, kind: "WRONG", note: "wrong dish", remakeRequested: true,
    orderId: twiceOrder.orderId, lineId: twiceLine,
  });
  await priceRemake(db, twiceTable.ownerUid, {
    sessionId: twiceTable.sessionId, remakeId: twice.remakeId, charge: "TWICE", reason: "charge remake",
  });
  assert.equal((await db.collection("tableSessions").doc(twiceTable.sessionId).get()).data().outstandingMinor, 8000);
});

emulatorTest("IMP-38 a remake keeps the approved allergy text, guest, approver and options", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  await db.collection("users").doc(v.managerUid).update({ displayName: "Noa" });
  const dana = await v.join("Dana");
  const target = await v.round(dana, 2, { ...(await v.extras()), notes: "no salt", allergyFlag: true, guestAllergens: ["sesame"], allergyText: "sesame oil" });
  const request = { sessionId: v.sessionId, kind: "COLD", note: "cold", remakeRequested: true, ...target };
  await assert.rejects(requestGuestComplaint(db, dana, request), /not eligible/);
  const original = (await v.tasks(target.orderId)).find((task) => task.primaryComponent);
  await approveGuestOrderLine(db, v.managerUid, { sessionId: v.sessionId, taskId: original.id, decision: "APPROVE" });
  const before = await v.tasks(target.orderId);
  const { remakeId, taskId } = await requestGuestComplaint(db, dana, request);
  const after = await v.tasks(target.orderId);
  const remade = after.filter((task) => task.remake === true);
  assert.deepEqual(after.filter((task) => task.remake !== true), before);
  assert.deepEqual(remade.map((task) => task.orderComponentId).sort(), [
    `${target.lineId}:remake:${remakeId}`, `${target.lineId}:cheese:remake:${remakeId}`, `${target.lineId}:sauce:remake:${remakeId}`,
  ].sort());
  for (const task of remade) {
    const source = before.find((row) => `${row.orderComponentId}:remake:${remakeId}` === task.orderComponentId);
    assert.equal(task.allergyText, "sesame oil");
    assert.equal(task.approvedByName, "Noa");
    assert.equal(task.guestDisplayName, "Dana");
    assert.equal(task.allergyFlag, true);
    assert.deepEqual(task.guestAllergens, ["sesame"]);
    assert.equal(task.quantity, 2);
    assert.equal(task.preparationStationId, source.preparationStationId);
    assert.equal(task.parentNameSnapshot, source.parentNameSnapshot);
    assert.equal(task.primaryComponent, source.primaryComponent === true);
    assert.deepEqual([task.status, task.approvalPending, task.pinned, task.remakeReason], ["PENDING", false, true, "cold"]);
  }
  const dish = remade.find((task) => task.id === taskId);
  assert.equal(dish.primaryComponent, true);
  assert.equal(dish.hasAllergyDisclosure, true);
  const floor = await getTableFloor(db, v.managerUid, { sessionId: v.sessionId });
  assert.equal(floor.tasks.find((task) => task.taskId === taskId).allergyText, "sesame oil");
});

emulatorTest("IMP-38 a retried remake request creates one set of tasks", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 1, await v.extras());
  const request = { sessionId: v.sessionId, kind: "WRONG", note: "wrong dish", remakeRequested: true, ...target, idempotencyKey: key("remake") };
  const [first, second] = await Promise.all([requestGuestComplaint(db, v.guest, request), requestGuestComplaint(db, v.guest, request)]);
  const third = await requestGuestComplaint(db, v.guest, request);
  const unkeyed = { ...request, idempotencyKey: undefined };
  const [fourth, fifth] = await Promise.all([requestGuestComplaint(db, v.guest, unkeyed), requestGuestComplaint(db, v.guest, unkeyed)]);
  const staff = await requestRemake(db, v.managerUid, { sessionId: v.sessionId, kind: "WRONG", note: "wrong dish", ...target });
  for (const row of [second, third, fourth, fifth, staff]) assert.equal(row.remakeId, first.remakeId);
  const remade = (await v.tasks(target.orderId)).filter((task) => task.remake === true);
  assert.equal(remade.length, 3);
  assert.equal(new Set(remade.map((task) => task.orderComponentId)).size, 3);
  assert.equal((await v.audits("REMAKE_REQUESTED")).length, 1);
});

emulatorTest("IMP-38 kitchen, bar and runner cards act on a remake separately", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const barId = id("bar");
  const drinkId = id("drink");
  const barUid = id("barman");
  const runnerUid = id("runner");
  const scope = { restaurantId: v.restaurantId, branchId: v.branchId };
  const dish = (await db.collection("menuItems").doc(v.itemId).get()).data();
  await db.collection("preparationStations").doc(barId).set({ ...scope, name: "Bar", status: "ACTIVE" });
  await db.collection("menuItems").doc(drinkId).set({ ...dish, name: "Lemonade", courseType: "drink", preparationStationId: barId });
  await db.collection("stationDevices").doc(barUid).set({ ...scope, active: true, mode: "BAR", stationId: barId });
  await db.collection("stationDevices").doc(runnerUid).set({ ...scope, active: true, mode: "RUNNERS" });
  const card = async (uid, action, rows, batchId = "") => advancePreparationTask(db, uid, {
    action, sessionId: v.sessionId, batchId,
    tasks: await Promise.all(rows.map(async (row) => ({
      taskId: row.id, version: (await db.collection("preparationTasks").doc(row.id).get()).data().preparationVersion,
    }))),
  });
  const food = await v.round(v.guest, 1, await v.extras());
  const drink = await v.round(v.guest, 1, { menuItemId: drinkId });
  for (const [target, station] of [[food, v.kitchenUid], [drink, barUid]]) {
    await requestGuestComplaint(db, v.guest, { sessionId: v.sessionId, kind: "COLD", note: "cold", remakeRequested: true, ...target, idempotencyKey: key("remake") });
    const rows = await v.tasks(target.orderId);
    const remade = rows.filter((task) => task.remake === true);
    const ordinary = rows.filter((task) => task.remake !== true);
    assert.equal(remade.length, ordinary.length);
    await assert.rejects(card(station, "READY", rows), /changed/);
    const ready = await card(station, "READY", remade);
    assert.ok((await v.tasks(target.orderId)).filter((task) => !task.remake).every((task) => task.status === "PENDING"));
    const served = await card(runnerUid, "SERVED", remade, ready.batchId);
    await card(runnerUid, "UNDO_SERVED", remade, served.batchId);
    await card(station, "UNDO_READY", remade, ready.batchId);
    await card(station, "READY", ordinary);
    for (const task of remade) await advancePreparationTask(db, v.managerUid, { taskId: task.id, status: "READY" });
    await card(runnerUid, "SERVED", remade);
    assert.ok((await v.tasks(target.orderId)).filter((task) => !task.remake).every((task) => task.status === "READY"));
  }
});

emulatorTest("IMP-42 custom complaint routing and acknowledgement after closure", async () => {
  const db = getFirestore();
  const { restaurantId, branchId, stationId, kitchenUid, managerUid, sessionId, guest } = await place(db);
  const scope = { restaurantId, branchId };
  await db.collection("branchServiceRoutes").doc(branchId).set({ ...scope, routes: { OTHER: stationId } });
  const { requestId } = await requestGuestComplaint(db, guest, { sessionId, kind: "OTHER", note: "Too noisy" });
  const jobs = await getStationServiceQueue(db, kitchenUid, scope);
  assert.deepEqual(jobs.map(job => job.requestId), [requestId]);
  const incidents = async () => (await readBranchIncidents(db, managerUid, scope)).incidents;
  assert.equal((await incidents())[0].kinds[0], "complaint");
  await closeTableSession(db, managerUid, { sessionId, mode: "NORMAL" });
  assert.equal((await incidents())[0].closedComplaint.requestId, requestId);
  await acknowledgeGuestComplaint(db, managerUid, { sessionId, requestId });
  assert.equal((await incidents()).length, 0);
});

emulatorTest("chat complaints notify staff once and upgrade the same request to a remake", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 40 });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const initial = { sessionId: table.sessionId, kind: "COLD", note: "My dish is cold", remakeRequested: false, idempotencyKey: key("complaint") };
  const [first, retry] = await Promise.all([requestGuestComplaint(db, table.guest, initial), requestGuestComplaint(db, table.guest, initial)]);
  assert.equal(first.requestId, retry.requestId);
  assert.equal(first.remakeId, null);
  const session = db.collection("tableSessions").doc(table.sessionId);
  assert.equal((await session.collection("serviceRequests").get()).size, 1);
  assert.equal((await session.collection("participants").doc(table.guest.uid).get()).data().serviceRequests[0].complaint, true);
  const floor = await getTableFloor(db, table.managerUid, { sessionId: table.sessionId });
  assert.equal(floor.complaints[0].requestId, first.requestId);
  const complaintRef = session.collection("serviceRequests").doc(first.requestId);
  await completeGuestServiceRequest(db, table.managerUid, { sessionId: table.sessionId, requestId: first.requestId });
  assert.equal((await complaintRef.get()).data().managerStatus, "PENDING");
  await requestGuestComplaint(db, table.guest, { ...initial, requestId: first.requestId, remakeDeclined: true, idempotencyKey: key("decline") });
  assert.equal((await complaintRef.get()).data().remakeDeclined, true);
  await assert.rejects(acknowledgeGuestComplaint(db, table.guest.uid, { sessionId: table.sessionId, requestId: first.requestId }), { code: "permission-denied" });
  await acknowledgeGuestComplaint(db, table.managerUid, { sessionId: table.sessionId, requestId: first.requestId });
  assert.equal((await complaintRef.get()).data().managerStatus, "ACKNOWLEDGED");
  const upgrade = { ...initial, idempotencyKey: key("remake-upgrade"), requestId: first.requestId,
    remakeRequested: true, orderId: submitted.orderId, lineId };
  const [remake, repeated] = await Promise.all([requestGuestComplaint(db, table.guest, upgrade), requestGuestComplaint(db, table.guest, upgrade)]);
  assert.equal(remake.requestId, first.requestId);
  assert.equal(remake.remakeId, repeated.remakeId);
  assert.equal((await session.collection("serviceRequests").get()).size, 1);
  const nonFood = await requestGuestComplaint(db, table.guest, { sessionId: table.sessionId, kind: "OTHER", note: "Dirty table", remakeRequested: false, idempotencyKey: key("non-food") });
  const issue = session.collection("serviceRequests").doc(nonFood.requestId);
  await completeGuestServiceRequest(db, table.managerUid, { sessionId: table.sessionId, requestId: nonFood.requestId });
  assert.equal((await issue.get()).data().managerStatus, "PENDING");
  assert.equal((await issue.get()).data().status, "COMPLETED");
  const other = anonymous(id("other"));
  const token = (await db.collection("tables").doc(table.tableId).get()).data().publicToken;
  await performGuestJoin(db, other, { publicToken: token, displayName: "Other guest" });
  await assert.rejects(requestGuestComplaint(db, other, { ...upgrade, idempotencyKey: key("wrong-guest") }), { code: "permission-denied" });
});

emulatorTest("a shift manager can close one unpaid seat without inventing a payment", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 40 });
  const token = (await db.collection("tables").doc(table.tableId).get()).data().publicToken;
  const other = anonymous(id("other"));
  await performGuestJoin(db, other, { publicToken: token, displayName: "Noa" });
  await send(db, table);
  await saveGuestDraftCart(db, other, {
    sessionId: table.sessionId,
    lines: [{ lineId: id("line"), menuItemId: table.itemId, quantity: 1, modifierOptionIds: [], notes: "" }],
  });
  await submitGuestOrder(db, other, { sessionId: table.sessionId, idempotencyKey: key("other") });
  await assert.rejects(() => closeUnpaidSeat(db, table.managerUid, {
    sessionId: table.sessionId, participantId: table.guest.uid, reason: "",
  }), { code: "invalid-argument" });
  const closed = await closeUnpaidSeat(db, table.managerUid, {
    sessionId: table.sessionId, participantId: table.guest.uid, reason: "guest left",
  });
  assert.equal(closed.unpaidMinor, 4000);
  const session = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(session.paidMinor, 0);
  assert.equal(session.outstandingMinor, 4000);
  assert.equal(session.status, "OPEN");
  const audit = (await db.collection("auditLogs").where("action", "==", "UNPAID_SEAT_CLOSED").get()).docs
    .find((doc) => doc.data().detail.sessionId === table.sessionId);
  assert.equal(audit.data().detail.reason, "guest left");
  assert.equal(audit.data().detail.unpaidMinor, 4000);
});

emulatorTest("IMP-53 unrelated payments leave a decline open until the failed units are paid", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const other = await v.join();
  const target = await v.round(v.guest, 3);
  const unrelated = await v.round(other, 1);
  await db.collection("restaurants").doc(v.restaurantId).update({ paymentProviderId: "demo" });
  const incident = db.collection("paymentFailureIncidents").doc(paymentFailureIncidentId(v.sessionId, v.guest.uid));
  const status = async () => (await incident.get()).data().status;
  const pay = (guest, dish, quantity, last4 = "4242") => completeGuestCheckout(db, guest, {
    sessionId: v.sessionId, idempotencyKey: key("card"), providerId: "demo", last4,
    billAmountMinor: 2000 * quantity, selections: [pick(dish, quantity)],
  });
  await v.cash(2000, { selections: [pick(target)] });
  await assert.rejects(pay(v.guest, target, 2, "0000"), /declined/);
  await pay(v.guest, unrelated, 1);
  assert.equal(await status(), "OPEN");
  await v.cash(2000, { selections: [pick(target)] });
  assert.equal(await status(), "OPEN");
  await v.round(other, 1);
  await pay(other, target, 1);
  assert.equal(await status(), "RESOLVED");
  assert.equal((await v.session()).outstandingMinor, 2000);
});

emulatorTest("IMP-53 releasing a declined reservation leaves its incident open until cash covers the items", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 2);
  await db.collection("restaurants").doc(v.restaurantId).update({ paymentProviderId: "demo" });
  const { accountId } = await createItemPaymentAccount(db, v.guest, {
    sessionId: v.sessionId, method: "DEMO_CARD", idempotencyKey: key("reserve"), selections: [pick(target)],
  });
  await assert.rejects(completeGuestCheckout(db, v.guest, {
    sessionId: v.sessionId, accountId, idempotencyKey: key("declined"), providerId: "demo", last4: "0000",
    billAmountMinor: 2000,
  }), /declined/);
  await cancelItemPaymentAccount(db, { auth: v.guest }, { sessionId: v.sessionId, accountId });
  const incident = db.collection("paymentFailureIncidents").doc(paymentFailureIncidentId(v.sessionId, v.guest.uid));
  assert.equal((await incident.get()).data().status, "OPEN");
  await v.cash(2000, { selections: [pick(target)] });
  assert.equal((await incident.get()).data().status, "RESOLVED");
  assert.equal((await v.session()).outstandingMinor, 2000);
});

emulatorTest("IMP-53 cash from a different guest clears only the matching failed share", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const other = await v.join();
  const target = await v.shared(2);
  await db.collection("restaurants").doc(v.restaurantId).update({ paymentProviderId: "demo" });
  await assert.rejects(completeGuestCheckout(db, v.guest, {
    sessionId: v.sessionId, idempotencyKey: key("failed"), providerId: "demo", last4: "0000",
    billAmountMinor: 2000, selections: [sharePick(target, v.guest.uid)],
  }), /declined/);
  const incident = db.collection("paymentFailureIncidents").doc(paymentFailureIncidentId(v.sessionId, v.guest.uid));
  await v.cash(2000, { selections: [sharePick(target, other.uid)] });
  assert.equal((await incident.get()).data().status, "OPEN");
  await v.round(other, 1);
  const request = await createGuestPaymentRequest(db, other, {
    sessionId: v.sessionId, idempotencyKey: key("cash"), billAmountMinor: 2000, tipAmountMinor: 0,
    selections: [sharePick(target, v.guest.uid)],
  });
  await v.cash(2000, { intentId: request.intentId });
  assert.equal((await incident.get()).data().status, "RESOLVED");
  assert.equal((await v.session()).outstandingMinor, 2000);
});

emulatorTest("IMP-60 runner floor omits payment failures while managers receive the incident", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  const { restaurantId, branchId, sessionId, managerUid, guest } = table;
  const scope = { restaurantId, branchId };
  const runner = id("runner");
  await db.collection("stationDevices").doc(runner).set({ ...scope, mode: "RUNNERS", active: true });
  await db.collection("restaurants").doc(restaurantId).update({ paymentProviderId: "demo" });
  await send(db, table);
  await assert.rejects(completeGuestCheckout(db, guest, {
    sessionId, providerId: "demo", billAmountMinor: 2000, simulateFailure: true, idempotencyKey: key("decline"),
  }), /declined/);
  const manager = await getBranchFloor(db, managerUid, scope);
  assert.equal(manager.paymentFailures.length, 1);
  assert.equal(manager.paymentFailures[0].sessionId, sessionId);
  assert.ok(manager.tables[0].alerts.includes("payment"));
  const floor = await getBranchFloor(db, runner, scope);
  assert.deepEqual(floor.paymentFailures, []);
  assert.deepEqual(floor.tables, []);
  const { intentId } = await createGuestPaymentRequest(db, guest, { sessionId, billAmountMinor: 2000, tipAmountMinor: 0, idempotencyKey: key("cash") });
  const cash = await getBranchFloor(db, runner, scope);
  assert.equal(cash.cashRequests[0].intentId, intentId);
  assert.deepEqual(cash.paymentFailures, []);
});

emulatorTest("simulated demo failure alerts once, keeps the bill, and retry settles once", async () => {
  const db = getFirestore();
  const table = await place(db, { price: 20 });
  await db.collection("restaurants").doc(table.restaurantId).set({ paymentProviderId: "demo" }, { merge: true });
  await db.collection("tableSessions").doc(table.sessionId).collection("participants").doc(table.guest.uid)
    .set({ displayName: "Mia" }, { merge: true });
  const submitted = await send(db, table);
  const lineId = (await db.collection("orders").doc(submitted.orderId).get()).data().lines[0].lineId;
  const payload = {
    sessionId: table.sessionId, providerId: "demo", billAmountMinor: 2000,
    selections: [{ orderId: submitted.orderId, lineId, quantity: 1 }],
  };
  const failedKey = key("fail-1");
  for (let replay = 0; replay < 2; replay++) {
    await assert.rejects(
      () => completeGuestCheckout(db, table.guest, { ...payload, simulateFailure: true, idempotencyKey: failedKey }),
      (error) => error instanceof TableSessionError && /declined/.test(error.message),
    );
  }
  await assert.rejects(
    () => completeGuestCheckout(db, table.guest, { ...payload, last4: "0000", idempotencyKey: key("fail-2") }),
    /declined/,
  );
  const unpaid = await getGuestTableBill(db, table.guest, { sessionId: table.sessionId });
  assert.equal(unpaid.paidMinor, 0);
  assert.equal(unpaid.outstandingMinor, 2000);
  assert.equal((await db.collection("payments").where("tableSessionId", "==", table.sessionId).get()).size, 0);
  const floor = await getBranchFloor(db, table.managerUid, { restaurantId: table.restaurantId, branchId: table.branchId });
  assert.equal(floor.tables.find((row) => row.sessionId === table.sessionId)?.alerts.includes("payment"), true);
  assert.equal(floor.paymentFailures.length, 1);
  assert.equal(floor.paymentFailures[0].guestName, "Mia");
  assert.equal(floor.paymentFailures[0].tableLabel, "7");
  assert.equal(floor.paymentFailures[0].failureCount, 2);
  const detail = await getTableFloor(db, table.managerUid, { sessionId: table.sessionId });
  assert.equal(detail.paymentFailures[0].guestName, "Mia");
  const env = process.env.GAIA_ENVIRONMENT;
  process.env.GAIA_ENVIRONMENT = "production";
  try {
    await assert.rejects(
      () => completeGuestCheckout(db, table.guest, { ...payload, last4: "4242", idempotencyKey: key("prod") }),
      (error) => error instanceof TableSessionError && error.code === "failed-precondition",
    );
  } finally {
    if (env === undefined) delete process.env.GAIA_ENVIRONMENT;
    else process.env.GAIA_ENVIRONMENT = env;
  }
  assert.equal((await getGuestTableBill(db, table.guest, { sessionId: table.sessionId })).paidMinor, 0);
  const retryKey = key("retry");
  const paid = await completeGuestCheckout(db, table.guest, { ...payload, last4: "4242", idempotencyKey: retryKey });
  const replay = await completeGuestCheckout(db, table.guest, { ...payload, last4: "4242", idempotencyKey: retryKey });
  assert.equal(paid.outstandingMinor, 0);
  assert.equal(replay.alreadyRecorded, true);
  assert.equal(replay.paymentId, paid.paymentId);
  assert.equal((await db.collection("payments").where("tableSessionId", "==", table.sessionId).get()).size, 1);
  const incident = (await db.collection("paymentFailureIncidents").doc(`${table.sessionId}__${table.guest.uid}`).get()).data();
  assert.equal(incident.status, "RESOLVED");
  const cleared = await getBranchFloor(db, table.managerUid, { restaurantId: table.restaurantId, branchId: table.branchId });
  assert.equal((cleared.paymentFailures ?? []).some((row) => row.sessionId === table.sessionId), false);
});

emulatorTest("IMP-06 records named corrections and limits approval history to the manager's branch", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  await db.collection("users").doc(v.managerUid).update({ displayName: "Dana" });
  const dish = await v.round(v.guest, 3);
  await v.correct(dish, "EDIT", { quantity: 2, notes: "No salt" });
  await v.correct(dish, "VOID", { quantity: 1 });
  await v.correct(dish, "COMP");
  for (const [action, before, after] of [["ORDER_ADJUSTED", 3, 2], ["ORDER_LINE_VOIDED", 2, 1], ["ORDER_LINE_COMPED", 1, 0]]) {
    const [entry] = await v.audits(action);
    assert.equal(entry.actorName, "Dana");
    assert.deepEqual(entry.detail.before, { quantity: before, notes: before === 3 ? "" : "No salt", amountMinor: before * 2000 });
    assert.deepEqual(entry.detail.after, { quantity: after, notes: "No salt", amountMinor: after * 2000 });
  }
  const cancelled = await v.round();
  const [task] = await v.tasks(cancelled.orderId);
  await advancePreparationTask(db, v.managerUid, { taskId: task.id, status: "CANCELLED", reason: "Unavailable" });
  const cancellation = (await v.audits("ORDER_ADJUSTED")).find(row => row.detail.taskId === task.id);
  assert.equal(cancellation.detail.before.amountMinor, 2000);
  assert.equal(cancellation.detail.after.amountMinor, 0);
  await db.collection("auditLogs").add({
    restaurantId: v.restaurantId, branchId: v.branchId, actorName: "Dana", action: "ORDER_LINE_REJECTED",
    detail: { reason: "ID required", privateNote: "Internal" }, createdAt: Timestamp.now(),
  });
  const { rows } = await getBranchApprovalHistory(db, v.managerUid, v);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, "ID required");
  assert.equal(rows[0].detail, undefined);
  await assert.rejects(getBranchApprovalHistory(db, v.managerUid, { ...v, branchId: "other" }), { code: "permission-denied" });
});

async function integrityVisit(db, options = { price: 20 }) {
  const table = await place(db, options);
  const { sessionId, managerUid, itemId } = table;
  const publicToken = (await db.collection("tables").doc(table.tableId).get()).data().publicToken;
  const order = async (orderId) => (await db.collection("orders").doc(orderId).get()).data();
  const line = async (orderId) => (await order(orderId)).lines[0];
  const tasks = async (orderId) => (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs
    .map((doc) => ({ id: doc.id, ...doc.data() }));
  const session = async () => (await db.collection("tableSessions").doc(sessionId).get()).data();
  const payments = async () => (await db.collection("payments").where("tableSessionId", "==", sessionId).get()).docs
    .map((doc) => ({ id: doc.id, ...doc.data() }));
  const audits = async (action) => (await db.collection("auditLogs").where("branchId", "==", table.branchId).get()).docs
    .map((doc) => doc.data()).filter((row) => row.action === action);
  const person = async (uid) => (await db.collection("tableSessions").doc(sessionId).collection("participants").doc(uid).get()).data();
  const join = async (displayName = "Ben") => {
    const guest = anonymous(id("guest"));
    await performGuestJoin(db, guest, { publicToken, displayName });
    return guest;
  };
  const round = async (guest = table.guest, quantity = 1, extra = {}) => {
    const lineId = id("line");
    await saveGuestDraftCart(db, guest, { sessionId, lines: [{ lineId, menuItemId: itemId, quantity, modifierOptionIds: [], notes: "", ...extra }] });
    const { orderId } = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: key("round") });
    return { orderId, lineId };
  };
  const shared = async (quantity = 2, guest = table.guest, allocation = { allocationMode: "ALL" }) => {
    const lineId = id("shared");
    const { orderId } = await submitGuestOrder(db, guest, {
      sessionId, shared: true, ...allocation, idempotencyKey: key("shared"), lines: [{ lineId, menuItemId: itemId, quantity }],
    });
    return { orderId, lineId };
  };
  const cash = (billAmountMinor, extra = {}, uid = managerUid) => recordStaffPayment(db, uid, {
    sessionId, idempotencyKey: key("cash"), method: "CASH", billAmountMinor, ...extra,
  });
  const correct = (target, action, extra = {}) => adjustSubmittedOrderLine(db, managerUid, {
    sessionId, ...target, action, reason: "manager correction", idempotencyKey: key("fix"), ...extra,
  });
  const closeSeat = (guest = table.guest, uid = managerUid) => closeUnpaidSeat(db, uid, { sessionId, participantId: guest.uid, reason: "guest left" });
  const serve = async (orderId) => {
    for (const task of await tasks(orderId)) await advancePreparationTask(db, managerUid, { taskId: task.id, status: "SERVED" });
  };
  const extras = async () => {
    await db.collection("modifierGroups").doc(id("extras")).set({
      restaurantId: table.restaurantId, menuItemId: itemId, maxSelections: 2,
      options: [{ id: "sauce", name: "Sauce", priceDelta: 2, available: true }, { id: "cheese", name: "Cheese", priceDelta: 3, available: true }],
    });
    return { modifierOptionIds: ["sauce", "cheese"] };
  };
  const strand = async () => {
    const before = await session();
    const now = Timestamp.now();
    await db.collection("tableSessions").doc(sessionId).update({
      status: "CLOSED", closureType: "EXCEPTIONAL", exceptionalReason: "party left", closedByUid: managerUid,
      outstandingAtCloseMinor: before.outstandingMinor, closedAt: now,
    });
    await db.collection("tables").doc(table.tableId).update({
      seatingStatus: "NEEDS_CLEARING", clearingSessionId: sessionId, clearingOutstandingMinor: before.outstandingMinor, activeTableSessionId: null,
    });
    await db.collection("auditLogs").add({
      restaurantId: table.restaurantId, branchId: table.branchId, actorId: managerUid, role: "SHIFT_MANAGER",
      action: "TABLE_SESSION_CLOSED_EXCEPTIONAL", detail: { sessionId, outstandingMinor: before.outstandingMinor, reason: "party left" }, createdAt: now,
    });
    return before;
  };
  const recover = (uid = managerUid, reason = "resolve stuck table") => closeTableSession(db, uid, { sessionId, mode: "RECOVER_EXCEPTIONAL", reason });
  const clear = () => performClearTable(db, managerUid, { tableId: table.tableId, clearingSessionId: sessionId });
  const report = () => getEndOfDayReport(db, managerUid, {
    restaurantId: table.restaurantId, branchId: table.branchId, date: new Date().toISOString().slice(0, 10), shift: "ALL",
  });
  return { ...table, order, line, tasks, session, payments, audits, person, join, round, shared, cash, correct, closeSeat, serve, extras, strand, recover, clear, report };
}

const pick = (target, quantity = 1) => ({ orderId: target.orderId, lineId: target.lineId, quantity });
const sharePick = (target, shareParticipantId) => ({ ...pick(target), shareParticipantId });
const statusOf = (line, participantId) => line.shares.find((share) => share.participantId === participantId).status;

emulatorTest("IMP-41 a paid and served remake waits for pricing before automatic closure", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const dish = await v.round(v.guest, 1, v.extras);
  const remake = await v.request(dish);
  await v.pay(2500, [pick(dish)]);
  await v.serve(dish.orderId);
  assert.equal((await v.session()).status, "OPEN");
  const detail = await getTableFloor(db, v.managerUid, { sessionId: v.sessionId });
  assert.deepEqual(detail.remakes[0].priceMinor, 2500);
  assert.equal(detail.remakes[0].canWaive, false);
  assert.equal(detail.remakes[0].canChargeTwice, true);
  await assert.rejects(closeTableSession(db, v.managerUid, { sessionId: v.sessionId, mode: "NORMAL" }), /remake/);
  await assert.rejects(v.price(remake, "NONE"), /paid/);
  await v.price(remake, "ONCE");
  assert.equal((await v.session()).status, "CLOSED");
  assert.equal((await v.price(remake, "ONCE")).alreadyPriced, true);
  assert.equal((await v.audits("TABLE_SESSION_CLOSED_NORMAL")).length, 1);
});

for (const action of ["VOID", "COMP"]) {
  emulatorTest(`IMP-48 ${action} closes a partially paid visit only after service`, async () => {
    const db = getFirestore();
    const v = await integrityVisit(db);
    const first = await v.round();
    const second = await v.round();
    await v.serve(second.orderId);
    if (action === "VOID") await v.serve(first.orderId);
    await v.cash(2000, { selections: [pick(first)] });
    await v.correct(second, action);
    if (action === "COMP") {
      assert.equal((await v.session()).status, "OPEN");
      await v.serve(first.orderId);
    }
    assert.equal((await v.session()).status, "CLOSED");
    const table = (await db.collection("tables").doc(v.tableId).get()).data();
    assert.equal(table.seatingStatus, "NEEDS_CLEARING");
    assert.equal(table.clearingSessionId, v.sessionId);
    assert.equal(table.activeTableSessionId, null);
    assert.equal((await v.audits("TABLE_SESSION_CLOSED_NORMAL")).length, 1);
  });
}

for (const action of ["unpaid seat", "free remake"]) {
  emulatorTest(`IMP-48 a served visit closes after settling the rest by ${action}`, async () => {
    const db = getFirestore();
    const v = await remakeVisit(db);
    const paid = await v.round();
    const unpaid = await v.round();
    const remake = action === "free remake" ? await v.request(unpaid) : null;
    await v.serve(paid.orderId);
    await v.serve(unpaid.orderId);
    await v.cash(2000, { selections: [pick(paid)] });
    if (remake) await v.price(remake, "NONE");
    else await v.closeSeat();
    assert.equal((await v.session()).status, "CLOSED");
    assert.equal((await db.collection("tables").doc(v.tableId).get()).get("seatingStatus"), "NEEDS_CLEARING");
  });
}

emulatorTest("IMP-48 an entirely comped visit can be closed manually after service", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const dish = await v.round();
  await v.correct(dish, "COMP");
  await v.serve(dish.orderId);
  assert.equal((await v.session()).status, "OPEN");
  await closeTableSession(db, v.managerUid, { sessionId: v.sessionId, mode: "NORMAL" });
  assert.equal((await v.session()).status, "CLOSED");
});

emulatorTest("IMP-43 full remainder marks exactly the open units paid", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const first = await v.round(v.guest, 2);
  await v.cash(2000, { selections: [pick(first)] });
  const second = await v.round();
  const paid = await v.cash(4000);
  assert.equal((await v.line(first.orderId)).quantityPaid, 2);
  assert.equal((await v.line(second.orderId)).quantityPaid, 1);
  const payment = (await v.payments()).find((row) => row.id === paid.paymentId);
  assert.deepEqual(payment.coverage.map((row) => row.quantity), [1, 1]);
  assert.equal((await v.session()).outstandingMinor, 0);
});

emulatorTest("IMP-43 guest selection settles only the selected guests", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  const mine = await v.round(v.guest, 2);
  const theirs = await v.round(ben);
  const dish = await v.shared(1);
  await v.cash(5000, { participantIds: [v.guest.uid] });
  assert.equal((await v.line(mine.orderId)).quantityPaid, 2);
  assert.equal((await v.line(theirs.orderId)).quantityPaid, 0);
  const split = await v.line(dish.orderId);
  assert.equal(statusOf(split, v.guest.uid), "PAID");
  assert.equal(statusOf(split, ben.uid), "OPEN");
  assert.equal((await v.session()).outstandingMinor, 3000);
  await assert.rejects(v.cash(100, { participantIds: [v.guest.uid] }), { code: "failed-precondition" });
});

emulatorTest("IMP-43 item selection settles only the selected units and shares", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  const mine = await v.round(v.guest, 3);
  const dish = await v.shared(1);
  const floor = await getTableFloor(db, v.managerUid, { sessionId: v.sessionId });
  assert.equal(floor.cashItems.length, 3);
  assert.equal(floor.cashItemsCoverAll, true);
  await v.cash(3000, { selections: [pick(mine), sharePick(dish, ben.uid)] });
  assert.equal((await v.line(mine.orderId)).quantityPaid, 1);
  const split = await v.line(dish.orderId);
  assert.equal(statusOf(split, ben.uid), "PAID");
  assert.equal(statusOf(split, v.guest.uid), "OPEN");
  await assert.rejects(v.cash(1000, { selections: [sharePick(dish, ben.uid)] }), { code: "failed-precondition" });
});

emulatorTest("IMP-43 unallocated partial and mismatched amounts are rejected", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 2);
  await assert.rejects(v.cash(2000), { code: "failed-precondition" });
  await assert.rejects(v.cash(1500, { selections: [pick(target)] }), /amount changed/);
  await assert.rejects(v.cash(2500, { selections: [pick(target)] }), /amount changed/);
  assert.equal((await v.payments()).length, 0);
  assert.equal((await v.line(target.orderId)).quantityPaid, 0);
});

emulatorTest("IMP-43 a retried key records once and a changed fingerprint is rejected", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 3);
  const idempotencyKey = key("retry");
  const [a, b] = await Promise.all([
    v.cash(2000, { idempotencyKey, selections: [pick(target)] }),
    v.cash(2000, { idempotencyKey, selections: [pick(target)] }),
  ]);
  assert.equal(a.paymentId, b.paymentId);
  await assert.rejects(v.cash(4000, { idempotencyKey, selections: [pick(target, 2)] }), /different payment/);
  assert.equal((await v.payments()).length, 1);
  assert.equal((await v.line(target.orderId)).quantityPaid, 1);
});

emulatorTest("IMP-43 a historical unallocated payment stays readable and cannot underpay a selection", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const first = await v.round();
  const second = await v.round();
  const legacy = await legacyUnallocatedPayment(db, v, 3000);
  const floor = await getTableFloor(db, v.managerUid, { sessionId: v.sessionId });
  const shown = floor.payments.find((row) => row.paymentId === legacy);
  assert.equal(shown.billAmountMinor, 3000);
  assert.deepEqual(shown.coverage, []);
  const bill = await getGuestTableBill(db, v.guest, { sessionId: v.sessionId });
  assert.equal(bill.payments.find((row) => row.paymentId === legacy).amountMinor, 3000);
  await assert.rejects(v.cash(1000, { selections: [pick(first)] }), { code: "failed-precondition" });
  assert.equal((await v.line(first.orderId)).quantityPaid, 0);
  await v.cash(1000);
  assert.equal((await v.line(first.orderId)).quantityPaid, 1);
  assert.equal((await v.line(second.orderId)).quantityPaid, 1);
  assert.equal((await v.session()).outstandingMinor, 0);
});

emulatorTest("IMP-43 selecting every remaining item collects the service charge", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db, { price: 20, serviceCharge: { enabled: true, rateBps: 1000, basis: "ITEMS_SUBTOTAL" } });
  const target = await v.round(v.guest, 2);
  await v.cash(2000, { selections: [pick(target)] });
  await v.cash(2400, { selections: [pick(target)] });
  assert.equal((await v.session()).outstandingMinor, 0);
});

emulatorTest("IMP-44 a guest pays a share of a partially voided shared dish once", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  await db.collection("restaurants").doc(v.restaurantId).update({ paymentProviderId: "demo" });
  const dish = await v.shared(2);
  await v.correct(dish, "VOID", { quantity: 1 });
  const bill = await getGuestTableBill(db, ben, { sessionId: v.sessionId });
  const shares = bill.orders[0].lines[0].shares;
  assert.equal(shares.reduce((sum, share) => sum + share.amountMinor, 0), 2000);
  const payload = { sessionId: v.sessionId, providerId: "demo", last4: "4242", billAmountMinor: 1000,
    selections: [sharePick(dish, ben.uid)], idempotencyKey: key("share") };
  const paid = await completeGuestCheckout(db, ben, payload);
  const replay = await completeGuestCheckout(db, ben, payload);
  assert.equal(replay.paymentId, paid.paymentId);
  await assert.rejects(completeGuestCheckout(db, ben, { ...payload, idempotencyKey: key("again") }), { code: "failed-precondition" });
  assert.equal((await v.payments()).length, 1);
  assert.equal((await v.session()).outstandingMinor, 1000);
  await assert.rejects(v.correct(dish, "VOID", { quantity: 1 }), /Reserved or paid/);
  assert.equal(statusOf(await v.line(dish.orderId), ben.uid), "PAID");
});

emulatorTest("IMP-44 reserved, held and written-off shares cannot be voided", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  const dish = await v.shared(2);
  await v.correct(dish, "VOID", { quantity: 1 });
  const reserve = { sessionId: v.sessionId, idempotencyKey: key("hold"), selections: [sharePick(dish, ben.uid)] };
  const account = await createItemPaymentAccount(db, ben, reserve);
  const again = await createItemPaymentAccount(db, ben, reserve);
  assert.equal(again.accountId, account.accountId);
  assert.equal((await v.session()).reservedMinor, 1000);
  await assert.rejects(v.correct(dish, "VOID", { quantity: 1 }), /Reserved or paid/);
  assert.equal(statusOf(await v.line(dish.orderId), ben.uid), "RESERVED");
  await cancelItemPaymentAccount(db, { auth: ben }, { accountId: account.accountId });
  await v.closeSeat(ben);
  await assert.rejects(v.correct(dish, "VOID", { quantity: 1 }), /Reserved or paid/);
  await v.cash(1000, { selections: [sharePick(dish, v.guest.uid)] });
  assert.equal(statusOf(await v.line(dish.orderId), ben.uid), "WRITTEN_OFF");
  assert.equal((await v.session()).outstandingMinor, 0);

  const held = await v.shared(1);
  const [task] = await v.tasks(held.orderId);
  await db.collection("preparationTasks").doc(task.id).update({ status: "HELD", approvalPending: true });
  await assert.rejects(v.correct(held, "VOID", { quantity: 1 }), /Held items/);
  await assert.rejects(v.cash(2000, { selections: [sharePick(held, v.guest.uid)] }), /Held items/);
});

emulatorTest("IMP-65 closing a seat writes off only the unpaid remainder once", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  const paidRound = await v.round();
  const openRound = await v.round(v.guest, 2);
  const other = await v.round(ben);
  const dish = await v.shared(1);
  await v.cash(4000, { selections: [pick(paidRound), pick(openRound)] });
  const paidLine = await v.line(paidRound.orderId);
  const otherOrder = await v.order(other.orderId);
  const payments = await v.payments();
  await assert.rejects(v.closeSeat(v.guest, v.ownerUid), { code: "permission-denied" });
  const preview = await getTableFloor(db, v.managerUid, { sessionId: v.sessionId });
  assert.equal(preview.participants.find(p => p.participantId === v.guest.uid).unpaidBalanceMinor, 3000);
  await assert.rejects(closeUnpaidSeat(db, v.managerUid, {
    sessionId: v.sessionId, participantId: v.guest.uid, reason: "guest left", expectedUnpaidMinor: 2000,
  }));
  const [closed, replay] = await Promise.all([v.closeSeat(), v.closeSeat()]);
  assert.equal(closed.unpaidMinor, 3000);
  assert.equal(replay.unpaidMinor, 3000);
  assert.equal([closed, replay].filter((row) => row.alreadyClosed).length, 1);
  assert.deepEqual(await v.line(paidRound.orderId), paidLine);
  assert.deepEqual(await v.order(other.orderId), otherOrder);
  assert.deepEqual(await v.payments(), payments);
  const partial = await v.line(openRound.orderId);
  assert.equal(partial.quantityPaid, 1);
  assert.equal(partial.quantityCancelled, 1);
  const split = await v.line(dish.orderId);
  assert.equal(statusOf(split, v.guest.uid), "WRITTEN_OFF");
  assert.deepEqual(split.shares.find((share) => share.participantId === ben.uid), { participantId: ben.uid, status: "OPEN", amountMinor: 1000 });
  assert.equal((await v.audits("UNPAID_SEAT_CLOSED")).length, 1);
  assert.equal((await v.person(v.guest.uid)).unpaidMinor, 3000);
  assert.equal((await v.session()).outstandingMinor, 3000);
});

emulatorTest("IMP-65 a closed seat cannot take on new debt", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  await v.round();
  await v.closeSeat();
  await assert.rejects(v.round(), /seat was closed/);
  await assert.rejects(v.shared(1), /seat was closed/);
  await assert.rejects(v.shared(1, ben, { allocationMode: "SUBSET", allocationParticipantIds: [v.guest.uid, ben.uid] }), /closed seat/);
  const later = await v.shared(1, ben);
  const bill = await getGuestTableBill(db, ben, { sessionId: v.sessionId });
  const shares = bill.orders.find((row) => row.orderId === later.orderId).lines[0].shares;
  assert.deepEqual(shares.map((share) => share.participantId), [ben.uid]);
  await assert.rejects(setSharedDishAllocation(db, ben, { sessionId: v.sessionId, orderId: later.orderId, mode: "SUBSET", participantIds: [v.guest.uid] }), /closed seat/);
});

emulatorTest("IMP-65 a remake charge or cash reversal cannot reopen a closed seat's debt", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 2);
  const { intentId } = await createGuestPaymentRequest(db, v.guest, {
    sessionId: v.sessionId, idempotencyKey: key("intent"), billAmountMinor: 2000, tipAmountMinor: 0, selections: [pick(target)],
  });
  const { paymentId } = await v.cash(2000, { intentId });
  const { remakeId } = await requestGuestComplaint(db, v.guest, {
    sessionId: v.sessionId, kind: "WRONG", note: "wrong dish", remakeRequested: true, ...target,
  });
  await v.closeSeat();
  await assert.rejects(priceRemake(db, v.managerUid, { sessionId: v.sessionId, remakeId, charge: "TWICE", reason: "charge" }), /closed seat/);
  await assert.rejects(recordStaffPayment(db, v.managerUid, { action: "UNDO_CASH", sessionId: v.sessionId, paymentId }), /closed seat/);
  assert.equal((await v.session()).outstandingMinor, 0);
});

emulatorTest("IMP-65 an order racing a seat closure leaves no debt for the closed seat", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  await v.round();
  await v.round(ben);
  await saveGuestDraftCart(db, v.guest, { sessionId: v.sessionId, lines: [{ lineId: id("line"), menuItemId: v.itemId, quantity: 1, modifierOptionIds: [], notes: "" }] });
  const [submitted, closed] = await Promise.allSettled([
    submitGuestOrder(db, v.guest, { sessionId: v.sessionId, idempotencyKey: key("race") }), v.closeSeat(),
  ]);
  assert.equal(closed.status, "fulfilled");
  assert.equal(closed.value.unpaidMinor, submitted.status === "fulfilled" ? 4000 : 2000);
  if (submitted.status === "rejected") assert.match(submitted.reason.message, /seat was closed/);
  assert.equal((await v.session()).outstandingMinor, 2000);
});

emulatorTest("IMP-65 reserved or held items block seat closure", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  const target = await v.round();
  const account = await createItemPaymentAccount(db, ben, { sessionId: v.sessionId, idempotencyKey: key("hold"), selections: [pick(target)] });
  await assert.rejects(v.closeSeat(), /holds and reservations/);
  await cancelItemPaymentAccount(db, { auth: ben }, { accountId: account.accountId });
  const [task] = await v.tasks(target.orderId);
  await db.collection("preparationTasks").doc(task.id).update({ status: "HELD", approvalPending: true });
  await assert.rejects(v.closeSeat(), /Held items/);
  assert.equal((await v.person(v.guest.uid)).unpaidClosed, undefined);
});

emulatorTest("IMP-65 seat closure leaves preparation tasks unchanged", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const served = await v.round();
  await v.serve(served.orderId);
  const pending = await v.round();
  const before = [await v.tasks(served.orderId), await v.tasks(pending.orderId)];
  await v.closeSeat();
  assert.deepEqual([await v.tasks(served.orderId), await v.tasks(pending.orderId)], before);
});

emulatorTest("IMP-65 seat closure keeps every kitchen and bar task and its status", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  const barId = id("bar");
  const drinkId = id("drink");
  const dish = (await db.collection("menuItems").doc(v.itemId).get()).data();
  await db.collection("preparationStations").doc(barId).set({ restaurantId: v.restaurantId, branchId: v.branchId, name: "Bar", status: "ACTIVE" });
  await db.collection("menuItems").doc(drinkId).set({ ...dish, name: "Lemonade", courseType: "drink", preparationStationId: barId });
  const drink = async () => {
    const lineId = id("line");
    await saveGuestDraftCart(db, v.guest, { sessionId: v.sessionId, lines: [{ lineId, menuItemId: drinkId, quantity: 1, modifierOptionIds: [], notes: "" }] });
    const { orderId } = await submitGuestOrder(db, v.guest, { sessionId: v.sessionId, idempotencyKey: key("drink"), drinkTiming: "NOW" });
    return { orderId, lineId };
  };
  const move = async (target, status) => {
    const [task] = await v.tasks(target.orderId);
    await advancePreparationTask(db, v.managerUid, { taskId: task.id, status, ...(status === "CANCELLED" ? { reason: "changed mind" } : {}) });
  };
  for (const place of [() => v.round(), drink]) {
    await place();
    await move(await place(), "IN_PROGRESS");
    await move(await place(), "READY");
    await move(await place(), "SERVED");
    await move(await place(), "CANCELLED");
  }
  await v.round(v.guest, 2, await v.extras());
  await v.shared(1);
  await v.round(ben);
  const all = async () => (await db.collection("preparationTasks").where("tableSessionId", "==", v.sessionId).get()).docs
    .map((doc) => ({ id: doc.id, ...doc.data() })).sort((a, b) => a.id.localeCompare(b.id));
  const before = await all();
  const kitchen = before.filter((task) => task.preparationStationId === v.stationId);
  const bar = before.filter((task) => task.preparationStationId === barId);
  for (const station of [kitchen, bar]) {
    assert.deepEqual([...new Set(station.map((task) => task.status))].sort(), ["CANCELLED", "IN_PROGRESS", "PENDING", "READY", "SERVED"]);
  }
  assert.ok(bar.every((task) => task.isDrink === true));
  const active = (await v.session()).activeTaskCount;
  const closed = await v.closeSeat();
  assert.ok(closed.unpaidMinor > 0);
  assert.equal((await v.closeSeat()).alreadyClosed, true);
  const after = await all();
  assert.deepEqual(after.filter((task) => task.preparationStationId === v.stationId), kitchen);
  assert.deepEqual(after.filter((task) => task.preparationStationId === barId), bar);
  assert.deepEqual(after, before);
  const session = await v.session();
  assert.equal(session.activeTaskCount, active);
  assert.equal(session.outstandingMinor, 3000);
  assert.equal((await v.audits("ORDER_LINE_VOIDED")).length, 0);
});

emulatorTest("IMP-65 preparation is cancelled only by an explicit void or cancellation", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  const voided = await v.round();
  const kept = await v.round();
  const theirs = await v.round(ben);
  const statusOfTask = async (target) => (await v.tasks(target.orderId))[0].status;
  await assert.rejects(v.correct(voided, "VOID", { reason: "" }), { code: "invalid-argument" });
  await assert.rejects(adjustSubmittedOrderLine(db, v.waiterUid, {
    sessionId: v.sessionId, ...voided, action: "VOID", reason: "manager correction", idempotencyKey: key("fix"),
  }), { code: "permission-denied" });
  const idempotencyKey = key("void");
  await v.correct(voided, "VOID", { idempotencyKey });
  assert.equal((await v.correct(voided, "VOID", { idempotencyKey })).alreadyApplied, true);
  assert.equal(await statusOfTask(voided), "CANCELLED");
  assert.equal((await v.audits("ORDER_LINE_VOIDED")).length, 1);

  assert.equal((await v.closeSeat()).unpaidMinor, 2000);
  assert.equal(await statusOfTask(kept), "PENDING");
  assert.equal(await statusOfTask(voided), "CANCELLED");
  await v.correct(theirs, "VOID");
  assert.equal(await statusOfTask(theirs), "CANCELLED");
  assert.equal(await statusOfTask(kept), "PENDING");

  // A written-off line has no billable units left for VOID; the explicit task cancellation still applies.
  await assert.rejects(v.correct(kept, "VOID"), { code: "invalid-argument" });
  const [task] = await v.tasks(kept.orderId);
  await advancePreparationTask(db, v.managerUid, { taskId: task.id, status: "CANCELLED", reason: "stop preparation" });
  assert.equal(await statusOfTask(kept), "CANCELLED");
  assert.equal((await v.person(v.guest.uid)).unpaidMinor, 2000);
  assert.equal((await v.line(kept.orderId)).unpaidSeatMinor, 2000);
  assert.equal((await v.session()).outstandingMinor, 0);
  assert.equal((await v.audits("UNPAID_SEAT_CLOSED")).length, 1);
});

emulatorTest("IMP-45 exceptional closure is rejected and recovery is authorized and idempotent", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  const served = await v.round();
  await v.serve(served.orderId);
  const pending = await v.round(ben);
  await assert.rejects(closeTableSession(db, v.managerUid, { sessionId: v.sessionId, mode: "EXCEPTIONAL", reason: "party left" }), { code: "failed-precondition" });
  await assert.rejects(v.recover(), { code: "failed-precondition" });
  await v.strand();
  await assert.rejects(v.clear(), { code: "failed-precondition" });
  const scope = { restaurantId: v.restaurantId, branchId: v.branchId };
  assert.deepEqual((await getBranchFloor(db, v.managerUid, scope)).stuckTables.map((row) => row.sessionId), [v.sessionId]);
  assert.deepEqual((await getBranchFloor(db, v.ownerUid, scope)).stuckTables, []);
  const servedBefore = await v.tasks(served.orderId);
  await assert.rejects(v.recover(v.ownerUid), { code: "permission-denied" });
  const foreign = await place(db);
  await assert.rejects(v.recover(foreign.managerUid), { code: "permission-denied" });
  await assert.rejects(v.recover(v.managerUid, " "), { code: "invalid-argument" });
  const results = await Promise.all([v.recover(), v.recover()]);
  assert.equal(results.filter((row) => row.alreadyRecovered).length, 1);
  assert.equal((await v.audits("EXCEPTIONAL_CLOSURE_RECOVERED")).length, 1);
  assert.equal((await v.audits("UNPAID_SEAT_CLOSED")).length, 2);
  const session = await v.session();
  assert.equal(session.closureType, "EXCEPTIONAL");
  assert.equal(session.exceptionalReason, "party left");
  assert.equal(session.outstandingAtCloseMinor, 4000);
  assert.equal(session.exceptionalRecovery.priorOutstandingMinor, 4000);
  assert.equal(session.outstandingMinor, 0);
  assert.equal((await v.person(ben.uid)).unpaidMinor, 2000);
  assert.deepEqual(await v.tasks(served.orderId), servedBefore);
  const [task] = await v.tasks(pending.orderId);
  assert.equal(task.status, "CANCELLED");
  assert.equal(task.recoveryPriorStatus, "PENDING");
  assert.deepEqual((await getBranchFloor(db, v.managerUid, scope)).stuckTables, []);
  assert.equal((await v.clear()).seatingStatus, "FREE");
  assert.equal((await v.recover()).alreadyRecovered, true);
});

emulatorTest("IMP-45 platform admins and unauthorized shift managers cannot recover", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round();
  await v.strand();
  const scope = { restaurantId: v.restaurantId, branchId: v.branchId };
  const user = async (name, profile) => {
    const uid = id(name);
    await db.collection("users").doc(uid).set(profile);
    return uid;
  };
  const memberships = (rows) => staffMembershipFields(new Map(rows.map((row) => [row.restaurantId, row])));
  const admin = await user("admin", { active: true, role: "PLATFORM_ADMIN", restaurantIds: [], restaurantId: null, branchId: null });
  const scopedAdmin = await user("admin", {
    active: true, role: "PLATFORM_ADMIN", restaurantIds: [v.restaurantId], ...scope,
    memberships: { [v.restaurantId]: { role: "SHIFT_MANAGER", branchId: v.branchId, active: true } },
  });
  const elsewhere = id("restaurant");
  const foreign = await user("foreign", { active: true, role: "SHIFT_MANAGER", restaurantId: elsewhere, branchId: v.branchId });
  const foreignMember = await user("foreign", memberships([{ restaurantId: elsewhere, role: "SHIFT_MANAGER", branchId: id("branch"), active: true }]));
  const otherBranch = await user("branch", { active: true, role: "SHIFT_MANAGER", restaurantId: v.restaurantId, branchId: id("branch") });
  const inactive = await user("inactive", { active: false, role: "SHIFT_MANAGER", ...scope });
  const inactiveMember = await user("inactive", memberships([
    { ...scope, role: "SHIFT_MANAGER", active: false },
    { restaurantId: elsewhere, role: "SHIFT_MANAGER", branchId: id("branch"), active: true },
  ]));
  const ownerMember = await user("owner", memberships([
    { restaurantId: v.restaurantId, role: "RESTAURANT_OWNER", branchId: null, active: true },
    { restaurantId: elsewhere, role: "SHIFT_MANAGER", branchId: id("branch"), active: true },
  ]));
  const denied = [admin, scopedAdmin, foreign, foreignMember, otherBranch, inactive, inactiveMember, ownerMember, v.ownerUid];

  assert.deepEqual((await getBranchFloor(db, admin, scope)).stuckTables, []);
  const stranded = await v.session();
  const tasks = await v.tasks(target.orderId);
  for (const uid of denied) await assert.rejects(v.recover(uid), { code: "permission-denied" });
  assert.deepEqual(await v.session(), stranded);
  assert.deepEqual(await v.tasks(target.orderId), tasks);
  assert.equal((await v.audits("EXCEPTIONAL_CLOSURE_RECOVERED")).length, 0);

  const member = await user("member", memberships([
    { ...scope, role: "SHIFT_MANAGER", active: true },
    { restaurantId: elsewhere, role: "RESTAURANT_OWNER", branchId: null, active: true },
  ]));
  assert.deepEqual((await getBranchFloor(db, member, scope)).stuckTables.map((row) => row.sessionId), [v.sessionId]);
  assert.equal((await v.recover(member)).alreadyRecovered, false);
  const recovered = await v.session();
  for (const uid of denied) await assert.rejects(v.recover(uid), { code: "permission-denied" });
  assert.equal((await v.recover(member)).alreadyRecovered, true);
  assert.equal((await v.recover()).alreadyRecovered, true);
  assert.deepEqual(await v.session(), recovered);
  assert.deepEqual((await v.audits("EXCEPTIONAL_CLOSURE_RECOVERED")).map((row) => [row.actorId, row.role]), [[member, "SHIFT_MANAGER"]]);
  await db.collection("users").doc(v.managerUid).update({ active: false });
  await assert.rejects(v.recover(), { code: "permission-denied" });
});

emulatorTest("IMP-45 recovery with a service charge and a prior payment can be cleared", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db, { price: 20, serviceCharge: { enabled: true, rateBps: 1000, basis: "ITEMS_SUBTOTAL" } });
  const target = await v.round(v.guest, 2);
  await v.cash(2000, { selections: [pick(target)] });
  const payments = await v.payments();
  await v.strand();
  await v.recover();
  assert.deepEqual(await v.payments(), payments);
  const session = await v.session();
  assert.equal(session.paidMinor, 2000);
  assert.equal(session.grossTotalMinor, 2000);
  assert.equal(session.exceptionalRecovery.priorServiceChargeMinor, 400);
  assert.equal((await v.clear()).seatingStatus, "FREE");
});

emulatorTest("IMP-64 editing keeps the bill, dish and option tasks aligned", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 3, await v.extras());
  const quantities = async () => (await v.tasks(target.orderId)).map((task) => task.quantity);
  await v.correct(target, "EDIT", { quantity: 2, notes: "" });
  assert.equal((await v.session()).grossTotalMinor, 5000);
  assert.deepEqual(await quantities(), [2, 2, 2]);
  await v.correct(target, "EDIT", { notes: "no salt" });
  await v.correct(target, "EDIT", { quantity: 2, notes: "less salt" });
  assert.equal((await v.line(target.orderId)).quantityCancelled, 1);
  assert.deepEqual(await quantities(), [2, 2, 2]);
  assert.ok((await v.tasks(target.orderId)).every((task) => task.notes === "less salt"));
});

emulatorTest("IMP-64 a partial void is applied once per key and cannot exceed the remainder", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 3, await v.extras());
  const idempotencyKey = key("void");
  const results = await Promise.all([
    v.correct(target, "VOID", { quantity: 1, idempotencyKey }), v.correct(target, "VOID", { quantity: 1, idempotencyKey }),
  ]);
  assert.equal(results.filter((row) => row.alreadyApplied).length, 1);
  await assert.rejects(v.correct(target, "VOID", { quantity: 2, idempotencyKey }), /different action/);
  await assert.rejects(v.correct(target, "VOID", { quantity: 3 }), /no longer available/);
  await assert.rejects(v.correct(target, "VOID", { quantity: 1, idempotencyKey: "" }), { code: "invalid-argument" });
  const line = await v.line(target.orderId);
  assert.deepEqual([line, ...line.modifiers].map((item) => item.quantity - item.quantityCancelled), [2, 2, 2]);
  assert.deepEqual((await v.tasks(target.orderId)).map((task) => task.quantity), [2, 2, 2]);
  assert.equal((await v.audits("ORDER_LINE_VOIDED")).length, 1);
});

emulatorTest("IMP-64 legacy cancellation requires a reason", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round();
  const [task] = await v.tasks(target.orderId);
  await assert.rejects(advancePreparationTask(db, v.managerUid, { taskId: task.id, status: "CANCELLED" }), { code: "invalid-argument" });
  assert.equal((await v.tasks(target.orderId))[0].status, "PENDING");
  await advancePreparationTask(db, v.managerUid, { taskId: task.id, status: "CANCELLED", reason: "wrong dish" });
  assert.equal((await v.audits("ORDER_ADJUSTED"))[0].detail.reason, "wrong dish");
});

emulatorTest("IMP-64 corrections do not reopen or recreate finished tasks", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 3, await v.extras());
  await v.serve(target.orderId);
  const ids = (await v.tasks(target.orderId)).map((task) => task.id).sort();
  await v.correct(target, "EDIT", { quantity: 2 });
  await v.correct(target, "VOID", { quantity: 1 });
  const after = await v.tasks(target.orderId);
  assert.deepEqual(after.map((task) => task.id).sort(), ids);
  assert.ok(after.every((task) => task.status === "SERVED"));
  await v.correct(target, "VOID", { quantity: 1 });
  const finished = await v.tasks(target.orderId);
  assert.deepEqual(finished.map((task) => task.id).sort(), ids);
  assert.ok(finished.every((task) => ["SERVED", "CANCELLED"].includes(task.status)));
});

emulatorTest("Integration A partial void, partial cash and final settlement of a shared dish", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db, { price: 30.01 });
  const ben = await v.join();
  const dish = await v.shared(3);
  await v.correct(dish, "VOID", { quantity: 1 });
  assert.equal((await v.session()).grossTotalMinor, 6002);
  await v.cash(3001, { selections: [sharePick(dish, ben.uid)] });
  let session = await v.session();
  assert.deepEqual([session.paidMinor, session.outstandingMinor], [3001, 3001]);
  await v.cash(3001);
  session = await v.session();
  assert.deepEqual([session.paidMinor, session.outstandingMinor, session.sharedPayableMinor], [6002, 0, 0]);
  const line = await v.line(dish.orderId);
  assert.ok(line.shares.every((share) => share.status === "PAID" && share.amountMinor === 3001));
  assert.equal(line.quantityPaid, 2);
  const covered = (await v.payments()).flatMap((row) => row.coverage.map((item) => item.shareParticipantId)).sort();
  assert.deepEqual(covered, [ben.uid, v.guest.uid].sort());
});

emulatorTest("Integration B a paid round survives closing the guest's remainder", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const first = await v.round();
  const second = await v.round(v.guest, 2);
  await v.cash(2000, { selections: [pick(first)] });
  const payments = await v.payments();
  const closed = await v.closeSeat();
  assert.equal(closed.unpaidMinor, 4000);
  assert.deepEqual(await v.payments(), payments);
  assert.equal((await v.line(first.orderId)).quantityCancelled, 0);
  assert.equal((await v.line(second.orderId)).quantityCancelled, 2);
  const session = await v.session();
  assert.deepEqual([session.grossTotalMinor, session.paidMinor, session.outstandingMinor], [2000, 2000, 0]);
  const [audit] = await v.audits("UNPAID_SEAT_CLOSED");
  assert.deepEqual(audit.detail.writtenOff.map((row) => row.orderId), [second.orderId]);
});

emulatorTest("Integration C recovery after a seat closure keeps balances, history and the report consistent", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const ben = await v.join();
  const eli = await v.join("Eli");
  const ada = await v.round();
  const bens = await v.round(ben);
  const elis = await v.round(eli, 2);
  await v.serve(bens.orderId);
  await v.cash(2000, { selections: [pick(elis)] });
  await v.closeSeat();
  const adaSeat = await v.person(v.guest.uid);
  const servedTasks = await v.tasks(bens.orderId);
  const stranded = await v.strand();
  assert.equal(stranded.outstandingMinor, 4000);
  await v.recover();
  assert.deepEqual(await v.person(v.guest.uid), adaSeat);
  assert.equal((await v.person(ben.uid)).unpaidMinor, 2000);
  assert.equal((await v.person(eli.uid)).unpaidMinor, 2000);
  assert.deepEqual(await v.tasks(bens.orderId), servedTasks);
  for (const target of [ada, elis]) assert.equal((await v.tasks(target.orderId))[0].recoveryPriorStatus, "PENDING");
  const session = await v.session();
  assert.deepEqual([session.grossTotalMinor, session.paidMinor, session.outstandingMinor, session.activeTaskCount], [2000, 2000, 0, 0]);
  assert.equal((await v.order(elis.orderId)).status, "SERVED");
  const report = await v.report();
  assert.equal(report.cashMinor, 2000);
  assert.deepEqual(report.adjustments.map((row) => [row.kind, row.amountMinor]).sort(), [["SEAT", -2000], ["TABLE", -4000]]);
  assert.equal((await v.clear()).seatingStatus, "FREE");
});

emulatorTest("Integration D edit then partial void keeps every quantity aligned", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 3, await v.extras());
  await v.correct(target, "EDIT", { quantity: 2 });
  await v.correct(target, "VOID", { quantity: 1 });
  const line = await v.line(target.orderId);
  assert.deepEqual([line, ...line.modifiers].map((item) => item.quantity - item.quantityCancelled), [1, 1, 1]);
  assert.deepEqual((await v.tasks(target.orderId)).map((task) => task.quantity), [1, 1, 1]);
  assert.equal((await v.session()).grossTotalMinor, 2500);
  const bill = await getGuestTableBill(db, v.guest, { sessionId: v.sessionId });
  assert.equal(bill.orders[0].lines[0].quantity, 1);
});

emulatorTest("Integration E a lost response retried with the same key applies once", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const target = await v.round(v.guest, 3);
  const payment = { idempotencyKey: key("lost-pay"), selections: [pick(target)] };
  await v.cash(2000, payment);
  assert.equal((await v.cash(2000, payment)).alreadyRecorded, true);
  const correction = { idempotencyKey: key("lost-fix"), quantity: 1 };
  const other = await v.round(v.guest, 3);
  await v.correct(other, "VOID", correction);
  assert.equal((await v.correct(other, "VOID", correction)).alreadyApplied, true);
  assert.equal((await v.payments()).length, 1);
  assert.equal((await v.audits("PAYMENT_RECORDED")).length, 1);
  assert.equal((await v.audits("ORDER_LINE_VOIDED")).length, 1);
  assert.equal((await v.line(target.orderId)).quantityPaid, 1);
  assert.equal((await v.line(other.orderId)).quantityCancelled, 1);
  assert.equal((await v.tasks(other.orderId))[0].quantity, 2);
});

async function remakeVisit(db) {
  const v = await integrityVisit(db);
  await db.collection("restaurants").doc(v.restaurantId).update({ paymentProviderId: "demo" });
  const extras = await v.extras();
  const pay = (billAmountMinor, selections, guest = v.guest) => completeGuestCheckout(db, guest, {
    sessionId: v.sessionId, providerId: "demo", last4: "4242", billAmountMinor, selections, idempotencyKey: key("pay"),
  });
  const hold = (selections, guest = v.guest) => createItemPaymentAccount(db, guest, {
    sessionId: v.sessionId, idempotencyKey: key("hold"), selections,
  });
  const request = async (target) => {
    const { remakeId } = await requestGuestComplaint(db, v.guest, {
      sessionId: v.sessionId, kind: "WRONG", note: "wrong dish", remakeRequested: true, ...target, idempotencyKey: key("remake"),
    });
    return { remakeId, orderId: target.orderId, lineId: `remake-${remakeId}` };
  };
  const price = (remake, charge = "TWICE") => priceRemake(db, v.managerUid, {
    sessionId: v.sessionId, remakeId: remake.remakeId, charge, reason: "charge remake",
  });
  const find = async (target) => (await v.order(target.orderId)).lines.find((row) => row.lineId === target.lineId);
  const cancelOption = async (target, optionId) => {
    const task = (await v.tasks(target.orderId)).find((row) => row.orderComponentId === `${target.lineId}:${optionId}`);
    await advancePreparationTask(db, v.managerUid, { taskId: task.id, status: "CANCELLED", reason: "out of stock" });
  };
  const twoLines = async () => {
    const lineId = id("line");
    await saveGuestDraftCart(db, v.guest, { sessionId: v.sessionId, lines: [
      { lineId, menuItemId: v.itemId, quantity: 1, notes: "", ...extras },
      { lineId: id("other"), menuItemId: v.itemId, quantity: 1, modifierOptionIds: [], notes: "" },
    ] });
    const { orderId } = await submitGuestOrder(db, v.guest, { sessionId: v.sessionId, idempotencyKey: key("pair") });
    return { orderId, lineId };
  };
  return { ...v, extras, pay, hold, request, price, find, cancelOption, twoLines };
}

const parts = (line) => [line, ...line.modifiers];
const counters = (line) => parts(line).map((item) => [item.quantity, item.quantityPaid, item.quantityReserved, item.quantityCancelled]);
const unpaid = (quantity, count = 3) => Array.from({ length: count }, () => [quantity, 0, 0, 0]);
const identity = (line) => line.modifiers.map(({ optionId, groupId, nameSnapshot, unitPriceMinor, preparationStationId }) =>
  ({ optionId, groupId, nameSnapshot, unitPriceMinor, preparationStationId }));
const options = (line) => line.modifiers.map((item) => item.optionId).sort();

emulatorTest("IMP-39 a remake of a paid dish with extras starts unpaid and keeps the original", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const target = await v.round(v.guest, 1, v.extras);
  await v.pay(2500, [pick(target)]);
  const original = await v.find(target);
  assert.deepEqual(counters(original), [[1, 1, 0, 0], [1, 1, 0, 0], [1, 1, 0, 0]]);
  const remake = await v.request(target);
  const priced = await v.price(remake);
  const line = await v.find(remake);
  assert.equal(priced.chargeMinor, 2500);
  assert.equal(line.remakeOf, target.lineId);
  assert.equal(line.unitPriceMinor, original.unitPriceMinor);
  assert.deepEqual(counters(line), unpaid(1));
  assert.deepEqual(identity(line), identity(original));
  assert.deepEqual(await v.find(target), original);
  assert.equal((await v.order(target.orderId)).subtotalMinor, 5000);
  assert.equal((await v.session()).outstandingMinor, 2500);
});

emulatorTest("IMP-39 a remake does not inherit the comped state", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const target = await v.round(v.guest, 2, v.extras);
  const remake = await v.request(target);
  await v.correct(target, "COMP");
  const comped = await v.find(target);
  assert.equal(comped.comped, true);
  assert.equal((await v.price(remake)).chargeMinor, 2500);
  const line = await v.find(remake);
  for (const item of parts(line)) assert.equal("comped" in item, false);
  assert.deepEqual(counters(line), unpaid(1));
  assert.deepEqual(identity(line), identity(comped));
  await v.pay(2500, [pick(remake)]);
  assert.deepEqual(counters(await v.find(remake)), [[1, 1, 0, 0], [1, 1, 0, 0], [1, 1, 0, 0]]);
  assert.deepEqual(await v.find(target), comped);

  // COMP only flags the dish. A flagged option is stored directly to prove the copy drops it there too.
  const other = await v.round(v.guest, 1, v.extras);
  const order = await v.order(other.orderId);
  order.lines[0].modifiers[0].comped = true;
  await db.collection("orders").doc(other.orderId).update({ lines: order.lines });
  const second = await v.request(other);
  assert.equal((await v.price(second)).chargeMinor, 2500);
  for (const item of parts(await v.find(second))) assert.equal("comped" in item, false);
  assert.equal((await v.find(other)).modifiers[0].comped, true);
});

emulatorTest("IMP-39 remake quantities follow the dish and ignore partial payments and reservations", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const target = await v.round(v.guest, 3, v.extras);
  await v.pay(2500, [pick(target)]);
  await v.hold([pick(target)]);
  const original = await v.find(target);
  assert.deepEqual(counters(original), [[3, 1, 1, 0], [3, 1, 1, 0], [3, 1, 1, 0]]);
  const remake = await v.request(target);
  assert.equal((await v.price(remake)).chargeMinor, 7500);
  assert.deepEqual(counters(await v.find(remake)), unpaid(3));
  assert.deepEqual(await v.find(target), original);

  const mixed = await v.round(v.guest, 2, v.extras);
  await v.pay(200, [{ ...pick(mixed), optionId: "sauce" }]);
  await v.hold([{ ...pick(mixed), optionId: "cheese" }]);
  const before = await v.find(mixed);
  const option = (optionId) => before.modifiers.find((item) => item.optionId === optionId);
  assert.equal(option("sauce").quantityPaid, 1);
  assert.equal(option("cheese").quantityReserved, 1);
  const second = await v.request(mixed);
  assert.equal((await v.price(second)).chargeMinor, 5000);
  assert.deepEqual(counters(await v.find(second)), unpaid(2));
  assert.deepEqual(await v.find(mixed), before);

  const reduced = await v.round(v.guest, 3, v.extras);
  const third = await v.request(reduced);
  await v.correct(reduced, "VOID", { quantity: 1 });
  assert.equal((await v.price(third)).chargeMinor, 5000);
  assert.deepEqual(counters(await v.find(third)), unpaid(2));
});

emulatorTest("IMP-39 an option cancelled on its own is left off the remake", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const target = await v.round(v.guest, 2, v.extras);
  await v.cancelOption(target, "sauce");
  const original = await v.find(target);
  const remake = await v.request(target);
  assert.equal((await v.price(remake)).chargeMinor, 4600);
  const line = await v.find(remake);
  assert.deepEqual(options(line), ["cheese"]);
  assert.deepEqual(counters(line), unpaid(2, 2));
  await v.pay(4600, [pick(remake, 2)]);
  assert.deepEqual(counters(await v.find(remake)), [[2, 2, 0, 0], [2, 2, 0, 0]]);
  assert.deepEqual(await v.find(target), original);
});

emulatorTest("IMP-39 a fully removed dish does not bring back an option cancelled earlier", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const cases = [
    { action: "COMP", before: true }, { action: "COMP", before: false },
    { action: "VOID", before: true }, { action: "VOID", before: false },
  ];
  for (const { action, before } of cases) {
    const target = await v.twoLines();
    if (before) await v.cancelOption(target, "sauce");
    const remake = await v.request(target);
    if (!before) await v.cancelOption(target, "sauce");
    await v.correct(target, action);
    const original = await v.find(target);
    assert.equal((await v.price(remake)).chargeMinor, 2300, `${action} ${before}`);
    const line = await v.find(remake);
    assert.deepEqual(options(line), ["cheese"]);
    assert.deepEqual(counters(line), unpaid(1, 2));
    assert.deepEqual(await v.find(target), original);
  }
  const plain = await v.twoLines();
  const remake = await v.request(plain);
  await v.correct(plain, "VOID");
  assert.equal((await v.price(remake)).chargeMinor, 2500);
  assert.deepEqual(options(await v.find(remake)), ["cheese", "sauce"]);

  const legacy = await v.twoLines();
  const last = await v.request(legacy);
  await v.cancelOption(legacy, "cheese");
  const dish = (await v.tasks(legacy.orderId)).find((row) => row.orderComponentId === legacy.lineId);
  await advancePreparationTask(db, v.managerUid, { taskId: dish.id, status: "CANCELLED", reason: "wrong dish" });
  assert.equal((await v.price(last)).chargeMinor, 2200);
  assert.deepEqual(options(await v.find(last)), ["sauce"]);
});

emulatorTest("IMP-39 a guest pays the full remake price including extras", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const target = await v.round(v.guest, 2, v.extras);
  await v.pay(5000, [pick(target, 2)]);
  const original = await v.find(target);
  const remake = await v.request(target);
  const priced = await v.price(remake);
  assert.equal(priced.chargeMinor, 5000);
  assert.equal((await v.audits("REMAKE_PRICED"))[0].detail.chargeMinor, 5000);
  const bill = await getGuestTableBill(db, v.guest, { sessionId: v.sessionId });
  const shown = bill.orders[0].lines.find((row) => row.lineId === remake.lineId);
  assert.deepEqual([shown.availableQuantity, shown.unitPriceMinor, shown.extrasMinor, shown.lock], [2, 2000, 500, "open"]);
  const floor = await getTableFloor(db, v.managerUid, { sessionId: v.sessionId });
  const item = floor.cashItems.find((row) => row.lineId === remake.lineId);
  assert.deepEqual([item.quantity, item.unitMinor], [2, 2500]);
  await assert.rejects(v.pay(4000, [pick(remake, 2)]), /amount changed/);
  const paid = await v.pay(5000, [pick(remake, 2)]);
  const payment = (await v.payments()).find((row) => row.id === paid.paymentId);
  assert.equal(payment.billAmountMinor, 5000);
  assert.ok(payment.coverage.every((row) => row.lineId === remake.lineId && row.quantity === 2));
  assert.deepEqual(payment.coverage.map((row) => [row.optionId ?? "", row.unitPriceMinor]).sort(), [["", 2000], ["cheese", 300], ["sauce", 200]]);
  assert.deepEqual(counters(await v.find(remake)), [[2, 2, 0, 0], [2, 2, 0, 0], [2, 2, 0, 0]]);
  assert.deepEqual(await v.find(target), original);
  const session = await v.session();
  assert.deepEqual([session.paidMinor, session.outstandingMinor], [10000, 0]);
});

emulatorTest("IMP-39 a shared remake gets its own shares", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const ben = await v.join();
  const lineId = id("shared");
  const { orderId } = await submitGuestOrder(db, v.guest, {
    sessionId: v.sessionId, shared: true, allocationMode: "ALL", idempotencyKey: key("shared"),
    lines: [{ lineId, menuItemId: v.itemId, quantity: 1, ...v.extras }],
  });
  const target = { orderId, lineId };
  await v.pay(1250, [sharePick(target, v.guest.uid)]);
  await v.pay(1250, [sharePick(target, ben.uid)], ben);
  const original = await v.find(target);
  assert.deepEqual(counters(original), [[1, 1, 0, 0], [1, 1, 0, 0], [1, 1, 0, 0]]);
  const remake = await v.request(target);
  assert.equal((await v.price(remake)).chargeMinor, 2500);
  const line = await v.find(remake);
  assert.equal(line.shares, undefined);
  assert.deepEqual(counters(line), unpaid(1));
  const bill = await getGuestTableBill(db, ben, { sessionId: v.sessionId });
  const shares = bill.orders[0].lines.find((row) => row.lineId === remake.lineId).shares;
  assert.deepEqual(shares.map((share) => [share.status, share.amountMinor]), [["OPEN", 1250], ["OPEN", 1250]]);
  await v.pay(1250, [sharePick(remake, ben.uid)], ben);
  await v.pay(1250, [sharePick(remake, v.guest.uid)]);
  const settled = await v.find(remake);
  assert.ok(settled.shares.every((share) => share.status === "PAID"));
  assert.deepEqual(counters(settled), [[1, 1, 0, 0], [1, 1, 0, 0], [1, 1, 0, 0]]);
  assert.deepEqual(await v.find(target), original);
});

emulatorTest("IMP-39 repeated and concurrent pricing create one remake line", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const target = await v.round(v.guest, 1, v.extras);
  const remake = await v.request(target);
  assert.equal((await v.price(remake)).alreadyPriced, false);
  assert.equal((await v.price(remake)).alreadyPriced, true);
  await assert.rejects(v.price(remake, "ONCE"), /already priced/);
  await assert.rejects(v.price(remake, "NONE"), /already priced/);
  const order = await v.order(target.orderId);
  assert.equal(order.lines.filter((row) => row.remakeOf === target.lineId).length, 1);
  assert.equal(order.subtotalMinor, 5000);
  assert.equal((await v.audits("REMAKE_PRICED")).length, 1);

  const other = await v.round(v.guest, 1, v.extras);
  const raced = await v.request(other);
  const results = await Promise.all([v.price(raced), v.price(raced)]);
  assert.deepEqual(results.map((row) => row.alreadyPriced).sort(), [false, true]);
  const after = await v.order(other.orderId);
  assert.equal(after.lines.filter((row) => row.remakeOf === other.lineId).length, 1);
  assert.equal(after.subtotalMinor, 5000);
  assert.equal((await v.audits("REMAKE_PRICED")).filter((row) => row.detail.remakeId === raced.remakeId).length, 1);
  assert.equal((await v.session()).outstandingMinor, 10000);
});

emulatorTest("IMP-39 replaying pricing keeps remake payments and reservations", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const target = await v.round(v.guest, 2, v.extras);
  const remake = await v.request(target);
  await v.price(remake);
  await v.pay(2500, [pick(remake)]);
  const account = await v.hold([pick(remake)]);
  const held = await v.find(remake);
  assert.deepEqual(counters(held), [[2, 1, 1, 0], [2, 1, 1, 0], [2, 1, 1, 0]]);
  const payments = await v.payments();
  const session = await v.session();
  assert.equal((await v.price(remake)).alreadyPriced, true);
  assert.deepEqual(await v.find(remake), held);

  // Clearing the task marker is the only way to reach the guard for an existing remake line.
  for (const task of (await v.tasks(target.orderId)).filter((row) => row.remakeId === remake.remakeId)) {
    await db.collection("preparationTasks").doc(task.id).update({ remakeCharge: null });
  }
  assert.equal((await v.price(remake)).alreadyPriced, false);
  const order = await v.order(target.orderId);
  assert.equal(order.lines.filter((row) => row.lineId === remake.lineId).length, 1);
  assert.deepEqual(await v.find(remake), held);
  assert.equal(order.subtotalMinor, 10000);
  assert.deepEqual(await v.payments(), payments);
  const after = await v.session();
  assert.deepEqual([after.paidMinor, after.reservedMinor, after.outstandingMinor], [session.paidMinor, session.reservedMinor, session.outstandingMinor]);
  await completeGuestCheckout(db, v.guest, {
    sessionId: v.sessionId, providerId: "demo", last4: "4242", accountId: account.accountId, billAmountMinor: 2500, idempotencyKey: key("settle"),
  });
  assert.deepEqual(counters(await v.find(remake)), [[2, 2, 0, 0], [2, 2, 0, 0], [2, 2, 0, 0]]);
});

emulatorTest("IMP-39 ordinary orders with extras keep their allocation", async () => {
  const db = getFirestore();
  const v = await remakeVisit(db);
  const target = await v.round(v.guest, 3, v.extras);
  await v.pay(2500, [pick(target)]);
  const account = await v.hold([pick(target)]);
  assert.equal(account.billAmountMinor, 2500);
  assert.deepEqual(counters(await v.find(target)), [[3, 1, 1, 0], [3, 1, 1, 0], [3, 1, 1, 0]]);
  await cancelItemPaymentAccount(db, { auth: v.guest }, { accountId: account.accountId });
  await v.cash(2500, { selections: [pick(target)] });
  assert.deepEqual(counters(await v.find(target)), [[3, 2, 0, 0], [3, 2, 0, 0], [3, 2, 0, 0]]);
  await v.cash(2500);
  assert.deepEqual(counters(await v.find(target)), [[3, 3, 0, 0], [3, 3, 0, 0], [3, 3, 0, 0]]);
  const order = await v.order(target.orderId);
  assert.equal(order.lines.length, 1);
  assert.equal(order.subtotalMinor, 7500);
  assert.equal((await v.session()).outstandingMinor, 0);
});

emulatorTest("IMP-56 bounded preparation queries follow serve, undo, approvals and remakes", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const live = ["HELD", "PENDING", "IN_PROGRESS", "READY"];
  const branch = db.collection("preparationTasks").where("restaurantId", "==", v.restaurantId).where("branchId", "==", v.branchId);
  const station = branch.where("preparationStationId", "==", v.stationId);
  const ids = async (query) => (await query.get()).docs.map((doc) => doc.id).sort();
  const liveIds = () => ids(station.where("status", "in", live));
  const servedIds = () => ids(station.where("status", "==", "SERVED").where("servedAt", ">=", new Date(Date.now() - 15 * 60 * 1000)));
  const approvalIds = () => ids(station.where("approvalPending", "==", true).where("primaryComponent", "==", true).where("status", "in", live));
  const remakeIds = () => ids(branch.where("remake", "==", true).where("primaryComponent", "==", true)
    .where("remakeCharge", "==", null).where("status", "in", [...live, "SERVED"]));
  const base = { restaurantId: v.restaurantId, branchId: v.branchId, preparationStationId: v.stationId, tableSessionId: v.sessionId };
  const batch = db.batch();
  for (let i = 0; i < 300; i += 1) {
    batch.set(db.collection("preparationTasks").doc(), { ...base, status: i % 2 ? "SERVED" : "CANCELLED", primaryComponent: true,
      approvalPending: false, servedAt: Timestamp.fromMillis(Date.now() - 16 * 60 * 1000) });
  }
  await batch.commit();

  const target = await v.round();
  const [task] = await v.tasks(target.orderId);
  const card = async (action, batchId = "") => advancePreparationTask(db, v.managerUid, {
    action, sessionId: v.sessionId, batchId,
    tasks: [{ taskId: task.id, version: (await db.collection("preparationTasks").doc(task.id).get()).data().preparationVersion }],
  });
  const ready = await card("READY");
  assert.deepEqual(await liveIds(), [task.id]);
  assert.deepEqual(await servedIds(), []);
  const served = await card("SERVED", ready.batchId);
  assert.deepEqual(await liveIds(), []);
  assert.deepEqual(await servedIds(), [task.id]);
  await card("UNDO_SERVED", served.batchId);
  assert.deepEqual(await liveIds(), [task.id]);
  assert.deepEqual(await servedIds(), []);
  const [back] = await v.tasks(target.orderId);
  assert.equal(back.status, "READY");
  assert.equal(back.preparationVersion, 3);
  assert.equal(back.preparationStationId, v.stationId);

  const allergy = await v.round(v.guest, 1, { allergyFlag: true, guestAllergens: ["sesame"], allergyText: "sesame oil" });
  const [held] = await v.tasks(allergy.orderId);
  assert.deepEqual(await approvalIds(), [held.id]);
  const disclosure = db.collection("allergyDisclosures").doc(held.id);
  assert.equal((await disclosure.get()).exists, true);
  await approveGuestOrderLine(db, v.managerUid, { sessionId: v.sessionId, taskId: held.id, decision: "APPROVE" });
  assert.deepEqual(await approvalIds(), []);
  assert.equal((await disclosure.get()).exists, false);

  const { remakeId } = await requestGuestComplaint(db, v.guest, { sessionId: v.sessionId, kind: "COLD", note: "cold", remakeRequested: true, ...target });
  const remade = (await v.tasks(target.orderId)).find((row) => row.remake === true && row.primaryComponent);
  assert.deepEqual(await remakeIds(), [remade.id]);
  await priceRemake(db, v.managerUid, { sessionId: v.sessionId, remakeId, charge: "ONCE", reason: "kept" });
  assert.deepEqual(await remakeIds(), []);
});

async function floorTable(db, v, label) {
  const tableId = id("table");
  const publicToken = generateTableEntryToken();
  await db.collection("tables").doc(tableId).set({
    restaurantId: v.restaurantId, branchId: v.branchId, label, active: true, publicToken, publicTokenState: "ACTIVE", activeTableSessionId: null,
  });
  return { tableId, publicToken };
}

emulatorTest("IMP-57 reloading the original link resumes the moved visit with its order and bill", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const publicToken = (await db.collection("tables").doc(v.tableId).get()).data().publicToken;
  const guest = await v.join("Dana");
  const target = await v.round(guest);
  const to = await floorTable(db, v, "14");
  await performMoveTable(db, v.managerUid, { sessionId: v.sessionId, fromTableId: v.tableId, toTableId: to.tableId });
  const state = async () => ({
    session: await v.session(), order: await v.order(target.orderId), person: await v.person(guest.uid),
    people: (await db.collection("tableSessions").doc(v.sessionId).collection("participants").get()).size,
    sessions: (await db.collection("tableSessions").where("branchId", "==", v.branchId).get()).size,
    bill: await getGuestTableBill(db, guest, { sessionId: v.sessionId }),
  });
  const before = await state();
  assert.equal(before.order.participantAuthUid ?? before.order.beneficiaryParticipantId, guest.uid);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const shown = await performGuestTablePreview(db, guest, { publicToken });
    assert.equal(shown.movedVisit, true);
    assert.equal(shown.tableLabel, "14");
    assert.equal(shown.ownDisplayName, "Dana");
    const resumed = await performGuestJoin(db, guest, { publicToken, resumeMovedVisit: true, tableId: v.tableId, displayName: "Changed" });
    assert.equal(resumed.session.id, v.sessionId);
    assert.equal(resumed.session.tableId, to.tableId);
    assert.equal(resumed.session.tableLabel, "14");
    assert.equal(resumed.participant.authUid, guest.uid);
    assert.equal(resumed.participant.displayName, "Dana");
    assert.equal(resumed.sessionCreated, false);
    assert.equal(resumed.participantCreated, false);
    assert.deepEqual(await state(), before);
  }
});

emulatorTest("IMP-57 open service and cash jobs carry the move and keep it after a cash undo", async () => {
  const db = getFirestore();
  const v = await integrityVisit(db);
  const scope = { restaurantId: v.restaurantId, branchId: v.branchId };
  const runner = id("runner");
  await db.collection("stationDevices").doc(runner).set({ ...scope, active: true, mode: "RUNNERS" });
  const floor = () => getBranchFloor(db, runner, scope);
  const target = await v.round(v.guest, 2);
  await v.serve(target.orderId);
  const service = await sendGuestServiceRequest(db, v.guest, { sessionId: v.sessionId, kind: "WATER" });
  const cash = await createGuestPaymentRequest(db, v.guest, { sessionId: v.sessionId, idempotencyKey: key("cash"), billAmountMinor: 2000, tipAmountMinor: 0,
    selections: [{ ...target, quantity: 1 }] });

  const plainTable = await floorTable(db, v, "3");
  const { sessionId: plainSession } = await performOpenTableSession(db, v.managerUid, { tableId: plainTable.tableId, guestLimit: 4 });
  const plainGuest = anonymous(id("plain"));
  await performGuestJoin(db, plainGuest, { publicToken: plainTable.publicToken, displayName: "Eli" });
  const plainOrder = await send(db, { ...v, guest: plainGuest, sessionId: plainSession });
  await v.serve(plainOrder.orderId);
  const plainService = await sendGuestServiceRequest(db, plainGuest, { sessionId: plainSession, kind: "WATER" });
  const plainCash = await createGuestPaymentRequest(db, plainGuest, { sessionId: plainSession, idempotencyKey: key("plain"), billAmountMinor: 2000, tipAmountMinor: 0 });

  const before = await floor();
  for (const row of [...before.serviceRequests, ...before.cashRequests]) assert.equal(row.movedFromTableId, undefined);
  assert.equal(before.serviceRequests.length + before.cashRequests.length, 4);

  const to = await floorTable(db, v, "14");
  await new Promise((done) => setTimeout(done, 5));
  await performMoveTable(db, v.managerUid, { sessionId: v.sessionId, fromTableId: v.tableId, toTableId: to.tableId });
  const moved = (row) => {
    assert.equal(row.tableLabel, "14");
    assert.equal(row.movedFromTableId, v.tableId);
    assert.equal(row.movedFromTableLabel, "7");
  };
  const after = await floor();
  moved(after.serviceRequests.find((row) => row.id === service.requestId));
  moved(after.cashRequests.find((row) => row.intentId === cash.intentId));
  for (const row of [after.serviceRequests.find((r) => r.id === plainService.requestId), after.cashRequests.find((r) => r.intentId === plainCash.intentId)]) {
    assert.equal(row.tableLabel, "3");
    assert.equal(row.movedFromTableId, undefined);
  }

  let intentId = cash.intentId;
  for (let round = 0; round < 2; round += 1) {
    const paid = await recordStaffPayment(db, runner, { sessionId: v.sessionId, method: "CASH", intentId, idempotencyKey: key("collect"), billAmountMinor: 2000, tipAmountMinor: 0 });
    const done = (await floor()).doneCashRequests.find((row) => row.paymentId === paid.paymentId);
    assert.equal(done.movedFromTableId, undefined);
    intentId = (await recordStaffPayment(db, runner, { action: "UNDO_CASH", sessionId: v.sessionId, paymentId: paid.paymentId })).intentId;
    moved((await floor()).cashRequests.find((row) => row.intentId === intentId));
  }

  await completeGuestServiceRequest(db, runner, { sessionId: v.sessionId, requestId: service.requestId, requestVersion: 0 });
  const finished = (await floor()).doneServiceRequests.find((row) => row.id === service.requestId);
  assert.equal(finished.tableLabel, "14");
  assert.equal(finished.movedFromTableId, undefined);
  await recallGuestServiceRequest(db, runner, { sessionId: v.sessionId, requestId: service.requestId, requestVersion: finished.requestVersion });
  moved((await floor()).serviceRequests.find((row) => row.id === service.requestId));

  // Known gaps: work created after the move and the other stations' service queue carry no badge.
  await new Promise((done) => setTimeout(done, 5));
  const later = await sendGuestServiceRequest(db, v.guest, { sessionId: v.sessionId, kind: "NAPKINS" });
  const laterCash = await createGuestPaymentRequest(db, v.guest, { sessionId: v.sessionId, idempotencyKey: key("later"), billAmountMinor: 2000, tipAmountMinor: 0 });
  const next = await floor();
  const laterService = next.serviceRequests.find((row) => row.id === later.requestId);
  const laterIntent = next.cashRequests.find((row) => row.intentId === laterCash.intentId);
  for (const row of [laterService, laterIntent]) {
    assert.equal(row.tableLabel, "14");
    assert.equal(row.movedFromTableId, undefined);
  }
  await db.collection("tableSessions").doc(v.sessionId).collection("serviceRequests").doc(service.requestId).update({ targetStation: "KITCHEN" });
  const queued = (await getStationServiceQueue(db, v.kitchenUid, scope)).find((row) => row.requestId === service.requestId);
  assert.equal(queued.table, "14");
  assert.equal(queued.movedFromTableId, undefined);
});
