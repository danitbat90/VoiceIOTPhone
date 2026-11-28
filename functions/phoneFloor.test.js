import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  advancePreparationTask,
  cancelItemPaymentAccount,
  closeItemPaymentAccount,
  closeTableSession,
  completeGuestCheckout,
  createItemPaymentAccount,
  listKitchenStations,
  recordStaffPayment,
} from "./phoneFloor.js";
import { saveGuestDraftCart, submitGuestOrder } from "./phoneOrdering.js";
import { generateTableEntryToken, performGuestJoin, performOpenTableSession, TableSessionError } from "./tableSession.js";

const EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (EMULATOR && getApps().length === 0) {
  initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-voice-iot-waiter" });
}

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
  await db.collection("users").doc(kitchenUid).set({ active: true, role: "KITCHEN_EMPLOYEE", restaurantId, branchId });
  await db.collection("users").doc(managerUid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId });
  await db.collection("users").doc(ownerUid).set({ active: true, role: "RESTAURANT_OWNER", restaurantIds: [restaurantId] });
  await performOpenTableSession(db, managerUid, { tableId, guestLimit: 8 });
  const joined = await performGuestJoin(db, guest, { publicToken: token });
  return { restaurantId, branchId, tableId, stationId, itemId, guest, waiterUid, kitchenUid, managerUid, ownerUid, sessionId: joined.session.id };
}

async function send(db, place, quantity = 1) {
  await saveGuestDraftCart(db, place.guest, {
    sessionId: place.sessionId,
    lines: [{ lineId: id("line"), menuItemId: place.itemId, quantity, modifierOptionIds: [], notes: "" }],
  });
  return submitGuestOrder(db, place.guest, { sessionId: place.sessionId, idempotencyKey: key("submit") });
}

emulatorTest("shared payment, item cap, tips, and closure stay on one visit", async () => {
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
  await advancePreparationTask(db, table.waiterUid, { taskId: task.id, status: "SERVED" });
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

  const sharedKey = key("shared");
  const shared = await recordStaffPayment(db, table.waiterUid, {
    sessionId: table.sessionId,
    idempotencyKey: sharedKey,
    method: "CASH",
    billAmountMinor: 10000,
    tipAmountMinor: 500,
  });
  const replay = await recordStaffPayment(db, table.waiterUid, {
    sessionId: table.sessionId,
    idempotencyKey: sharedKey,
    method: "CASH",
    billAmountMinor: 10000,
    tipAmountMinor: 500,
  });
  assert.equal(replay.paymentId, shared.paymentId);
  assert.equal(replay.alreadyRecorded, true);
  const afterShared = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(afterShared.paidMinor, 10000);
  assert.equal(afterShared.outstandingMinor, 10000);
  assert.equal(afterShared.tipTotalMinor, 500);
  assert.equal(afterShared.paymentsWithTipsCount, 1);
  assert.equal(afterShared.sharedPayableMinor, 0);
  await assert.rejects(
    () => recordStaffPayment(db, table.waiterUid, {
      sessionId: table.sessionId,
      idempotencyKey: key("over"),
      method: "CASH",
      billAmountMinor: 1,
      tipAmountMinor: 0,
    }),
    (error) => error instanceof TableSessionError,
  );

  const paid = await recordStaffPayment(db, table.waiterUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("item"),
    method: "EXTERNAL_CARD_TERMINAL",
    accountId: account.accountId,
    billAmountMinor: 1,
    tipAmountMinor: 200,
  });
  const payment = (await db.collection("payments").doc(paid.paymentId).get()).data();
  assert.equal(payment.recordingSource, "STAFF_RECORDED");
  assert.equal(payment.billAmountMinor, 10000);
  assert.equal(payment.tipAmountMinor, 200);
  assert.equal(payment.totalCollectedMinor, 10200);
  const accountDoc = (await db.collection("itemPaymentAccounts").doc(account.accountId).get()).data();
  assert.equal(accountDoc.status, "PAID");
  const settled = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(settled.outstandingMinor, 0);
  assert.equal(settled.paidMinor, 20000);
  assert.equal(settled.tipTotalMinor, 700);

  await assert.rejects(
    () => closeTableSession(db, table.waiterUid, { sessionId: table.sessionId, mode: "NORMAL" }),
    (error) => error instanceof TableSessionError,
  );
  const secondTask = (await db.collection("preparationTasks").where("orderId", "==", second.orderId).get()).docs[0];
  await advancePreparationTask(db, table.waiterUid, { taskId: secondTask.id, status: "SERVED" });
  const closedAccount = await closeItemPaymentAccount(db, table.waiterUid, { accountId: account.accountId });
  assert.equal(closedAccount.status, "CLOSED");
  assert.equal(closedAccount.sessionStatus, "OPEN");
  const closed = await closeTableSession(db, table.waiterUid, { sessionId: table.sessionId, mode: "NORMAL" });
  assert.equal(closed.status, "CLOSED");
  const storedPayment = (await db.collection("payments").doc(paid.paymentId).get()).data();
  assert.equal(storedPayment.billAmountMinor, 10000);
  assert.equal(storedPayment.tipAmountMinor, 200);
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
  await recordStaffPayment(db, table.waiterUid, {
    sessionId: table.sessionId,
    idempotencyKey: key("part"),
    method: "CASH",
    billAmountMinor: 8000,
    tipAmountMinor: 0,
  });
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
    method: "EXTERNAL_CARD_TERMINAL",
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
  const closed = await closeTableSession(db, table.managerUid, { sessionId: table.sessionId, mode: "EXCEPTIONAL", reason: "guest left" });
  assert.equal(closed.outstandingMinor, 4000);
  const session = (await db.collection("tableSessions").doc(table.sessionId).get()).data();
  assert.equal(session.status, "CLOSED");
  assert.equal(session.outstandingAtCloseMinor, 4000);
  const audit = (await db.collection("auditLogs").where("action", "==", "TABLE_SESSION_CLOSED_EXCEPTIONAL").get()).docs
    .find((doc) => doc.data().detail.sessionId === table.sessionId);
  assert.equal(audit.data().detail.reason, "guest left");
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
  const closed = await closeTableSession(db, adminUid, { sessionId: table.sessionId, mode: "EXCEPTIONAL", reason: "admin close" });
  assert.equal(closed.status, "CLOSED");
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
