import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  getGuestTableBill,
  saveGuestDraftCart,
  setPreparationStationStatus,
  submitGuestOrder,
} from "./phoneOrdering.js";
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

emulatorTest("a submitted cart stays on the open visit and a paused station rejects the next one", async () => {
  const db = getFirestore();
  const restaurantId = id("restaurant");
  const branchId = id("branch");
  const tableId = id("table");
  const stationId = id("station");
  const menuId = id("menu");
  const categoryId = id("category");
  const itemId = id("item");
  const token = generateTableEntryToken();
  const guest = anonymous(id("guest"));
  const managerUid = id("manager");

  await db.collection("restaurants").doc(restaurantId).set({
    name: "Harbor House",
    active: true,
    currency: "ILS",
    defaultLanguage: "he",
  });
  await db.collection("branches").doc(branchId).set({
    restaurantId,
    name: "Port Branch",
    active: true,
    orderingEnabled: true,
    kitchenStatus: "OPEN",
    serviceCharge: { enabled: true, rateBps: 1000, basis: "ITEMS_SUBTOTAL" },
  });
  await db.collection("tables").doc(tableId).set({
    restaurantId,
    branchId,
    label: "7",
    active: true,
    publicToken: token,
    publicTokenState: "ACTIVE",
    activeTableSessionId: null,
  });
  await db.collection("preparationStations").doc(stationId).set({
    restaurantId,
    branchId,
    name: "Hot line",
    status: "ACTIVE",
  });
  await db.collection("menus").doc(menuId).set({
    restaurantId,
    name: "Dinner",
    currency: "ILS",
    language: "he",
    branchIds: [branchId],
    active: true,
  });
  await db.collection("menuCategories").doc(categoryId).set({
    restaurantId,
    menuId,
    name: "Mains",
    sortOrder: 1,
    active: true,
  });
  await db.collection("menuItems").doc(itemId).set({
    restaurantId,
    branchId,
    menuId,
    categoryId,
    name: "Sea bass",
    price: 32,
    currency: "ILS",
    available: true,
    preparationStationId: stationId,
  });
  await db.collection("users").doc(managerUid).set({
    active: true,
    role: "SHIFT_MANAGER",
    restaurantId,
    branchId,
  });
  await performOpenTableSession(db, managerUid, { tableId, guestLimit: 8 });

  const joined = await performGuestJoin(db, guest, { publicToken: token });
  const sessionId = joined.session.id;
  const line = {
    lineId: "line-sea-bass",
    menuItemId: itemId,
    quantity: 1,
    modifierOptionIds: [],
    notes: "",
  };
  await saveGuestDraftCart(db, guest, { sessionId, lines: [line] });

  const firstKey = "submit-key-aaaaaa";
  const first = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: firstKey });
  const replay = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: firstKey });
  assert.equal(replay.orderId, first.orderId);
  assert.equal(replay.alreadySubmitted, true);
  assert.equal(first.grossTotalMinor, 3520);

  await assert.rejects(
    () => submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-bbbbbb" }),
    (error) => error instanceof TableSessionError && error.message.includes("empty"),
  );

  const bill = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(bill.orders.length, 1);
  assert.equal(bill.orders[0].lines[0].name, "Sea bass");
  assert.equal(bill.grossTotalMinor, 3520);
  assert.equal(bill.outstandingMinor, 3520);

  const tasks = await db.collection("preparationTasks").where("orderId", "==", first.orderId).get();
  assert.equal(tasks.size, 1);
  assert.equal(tasks.docs[0].data().status, "PENDING");
  assert.equal(tasks.docs[0].data().unitPriceMinor, undefined);

  await setPreparationStationStatus(db, managerUid, { stationId, status: "PAUSED" });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [line] });
  await assert.rejects(
    () => submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-cccccc" }),
    (error) => error instanceof TableSessionError && error.message.includes("not accepting"),
  );
  const afterReject = await db.collection("orders").where("tableSessionId", "==", sessionId).get();
  assert.equal(afterReject.size, 1);

  await setPreparationStationStatus(db, managerUid, { stationId, status: "ACTIVE" });
  const second = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-cccccc" });
  assert.notEqual(second.orderId, first.orderId);
  assert.equal(second.grossTotalMinor, 7040);

  const combined = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(combined.orders.length, 2);
  assert.equal(combined.grossItemsMinor, 6400);
  assert.equal(combined.serviceChargeMinor, 640);
  const session = (await db.collection("tableSessions").doc(sessionId).get()).data();
  assert.equal(session.status, "OPEN");
  assert.equal(session.outstandingMinor, 7040);

  // A branch-level menu override must be enforced at the final submit boundary,
  // even if the guest already has the item in their phone cart.
  await db.collection("menuItemBranchSettings").doc(`${branchId}_${itemId}`).set({
    restaurantId,
    branchId,
    menuItemId: itemId,
    available: false,
  });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [line] });
  await assert.rejects(
    () => submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-dddddd" }),
    (error) => error instanceof TableSessionError && error.message.includes("unavailable"),
  );
  const afterBranchUnavailable = await db.collection("orders").where("tableSessionId", "==", sessionId).get();
  assert.equal(afterBranchUnavailable.size, 2);
  const finalBill = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(finalBill.orders.length, 2);
  assert.equal(finalBill.grossTotalMinor, 7040);
});
