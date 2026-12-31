import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { assertBranchStock } from "./branchStock.js";
import { recordManualStockOut } from "./branchStock.js";
import { loadStaffOrderEntry, loadGuestBranchMenu } from "./guestExperience.js";
import { readGuestCartLines, readGuestLiveCart, submitGuestLiveCart } from "./guestLiveCart.js";
import { advancePreparationTask, approveGuestOrderLine, closeUnpaidSeat, getTableFloor, releaseGuestMains, releaseStaffMains } from "./phoneFloor.js";
import {
  billedQuantity,
  getGuestTableBill,
  guestBillIdentity,
  orderGrossMinor,
  saveGuestDraftCart,
  setPreparationStationStatus,
  submitGuestOrder,
  submitStaffOrder,
} from "./phoneOrdering.js";
import { sharesFor } from "./payments/allocations.js";

test("IMP-27 identifies unavailable items for item and branch stock failures", () => {
  const item = { id: "soup", name: "Soup" };
  for (const [dish, setting, quantity] of [
    [{ ...item, stockStatus: "OUT_OF_STOCK" }, null, 1],
    [item, { stockStatus: "LIMITED", stockLeft: 1 }, 2],
  ]) {
    assert.throws(() => assertBranchStock(dish, setting, quantity), error => {
      assert.equal(error.code, "failed-precondition");
      assert.deepEqual(error.orderFailure, { reason: "ITEM_UNAVAILABLE", menuItemId: "soup" });
      return true;
    });
  }
});

test("IMP-09 rejects a stale cart write after the visit closes", async () => {
  const ref = { doc: () => ref, collection: () => ref };
  const db = {
    collection: () => ref,
    runTransaction: callback => callback({ get: async () => ({ data: () => ({ status: "CLOSED" }) }) }),
  };
  await assert.rejects(saveGuestDraftCart(db, { uid: "guest" }, { sessionId: "visit", lines: [] }),
    /This table session is not open/);
});
import { generateTableEntryToken, performGuestJoin, performOpenTableSession, TableSessionError } from "./tableSession.js";

const EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (EMULATOR && getApps().length === 0) {
  initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-voice-iot-waiter" });
}

test("a fully cancelled line is not a billed quantity", () => {
  assert.equal(billedQuantity({ quantity: 1, quantityCancelled: 1 }), 0);
  assert.equal(billedQuantity({ quantity: 2, quantityCancelled: 1 }), 1);
  assert.equal(billedQuantity({ quantity: 1, quantityCancelled: 0 }), 1);
});

test("a friend's bill row keeps the beneficiary and who ordered it", () => {
  const names = new Map([["grandma", "Grandma"], ["dana", "Dana"]]);
  assert.deepEqual(guestBillIdentity({
    beneficiaryParticipantId: "grandma",
    participantAuthUid: "dana",
    participantDisplayName: "Dana",
  }, names), {
    guestId: "grandma",
    guestName: "Grandma",
    orderedByName: "Dana",
    shared: false,
  });
  assert.equal(guestBillIdentity({ participantAuthUid: "dana", shared: true, participantDisplayName: "Dana" }, names).shared, true);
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

  const joined = await performGuestJoin(db, guest, { displayName: "Guest", publicToken: token });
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

  const paced = [
    { name: "Starter", courseType: "starter" },
    { name: "Main", courseType: "main" },
    { name: "Wine", courseType: "drink", isAlcohol: true },
  ];
  for (const dish of paced) {
    dish.id = id("paced-item");
    await db.collection("menuItems").doc(dish.id).set({
      restaurantId, branchId, menuId, categoryId, price: 10, currency: "ILS",
      available: true, preparationStationId: stationId, ...dish,
    });
  }
  await saveGuestDraftCart(db, guest, { sessionId, lines: paced.map((dish) => ({ ...line, lineId: dish.id, menuItemId: dish.id })) });
  const secondGuest = anonymous(id("secondGuest-guest"));
  await performGuestJoin(db, secondGuest, { publicToken: token, displayName: "Second guest" });
  const pacedOrder = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-paced-01", drinkTiming: "WITH_MAINS" });
  const pacedTasks = await db.collection("preparationTasks").where("orderId", "==", pacedOrder.orderId).get();
  const task = (name) => pacedTasks.docs.find((doc) => doc.data().nameSnapshot === name).ref;
  const status = async (name) => (await task(name).get()).data().status;
  assert.equal(await status("Starter"), "PENDING");
  assert.equal(await status("Main"), "PENDING");
  assert.equal(await status("Wine"), "HELD");
  await assert.rejects(releaseGuestMains(db, guest, { sessionId }), { code: "failed-precondition" });
  await assert.rejects(approveGuestOrderLine(db, guest.uid, { sessionId, taskId: task("Wine").id, decision: "APPROVE" }), { code: "permission-denied" });
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: task("Wine").id, decision: "APPROVE" });
  assert.equal(await status("Wine"), "HELD");
  const softDrink = id("soft-drink");
  await db.collection("menuItems").doc(softDrink).set({
    restaurantId, branchId, menuId, categoryId, price: 10, currency: "ILS",
    available: true, preparationStationId: stationId, name: "Sparkling water", courseType: "drink",
  });
  const drinkLine = { ...line, lineId: softDrink, menuItemId: softDrink };
  const waterTask = async (orderId) => (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs[0].data();
  assert.deepEqual((await getGuestTableBill(db, secondGuest, { sessionId })).activeFoodCourses, []);
  await saveGuestDraftCart(db, secondGuest, { sessionId, lines: [drinkLine] });
  const now = await submitGuestOrder(db, secondGuest, { sessionId, idempotencyKey: "secondGuest-drinks-only" });
  assert.equal((await waterTask(now.orderId)).status, "PENDING");
  assert.equal((await waterTask(now.orderId)).serviceTiming, "NOW");
  await saveGuestDraftCart(db, secondGuest, { sessionId, lines: [{ ...line, menuItemId: paced[0].id }] });
  await submitGuestOrder(db, secondGuest, { sessionId, idempotencyKey: "secondGuest-starter-now" });

  await saveGuestDraftCart(db, guest, { sessionId, lines: [drinkLine] });
  await assert.rejects(submitGuestOrder(db, guest, { sessionId, idempotencyKey: "later-unresolved-timing" }), { code: "failed-precondition" });
  const later = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "later-drinks-with-mains", drinkTiming: "WITH_MAINS" });
  assert.equal((await waterTask(later.orderId)).status, "HELD");
  assert.equal((await waterTask(later.orderId)).serviceTiming, "WITH_MAINS");
  await advancePreparationTask(db, managerUid, { taskId: task("Starter").id, status: "SERVED" });
  assert.deepEqual((await getGuestTableBill(db, guest, { sessionId })).activeFoodCourses, ["main"]);
  await assert.rejects(releaseGuestMains(db, guest, { sessionId }), { code: "failed-precondition" });
  assert.equal(await status("Main"), "PENDING");
  assert.equal((await waterTask(later.orderId)).serviceOrderId, pacedOrder.orderId);
  const anotherMain = async (person, key) => {
    await saveGuestDraftCart(db, person, { sessionId, lines: [{ ...line, menuItemId: paced[1].id }] });
    const round = await submitGuestOrder(db, person, { sessionId, idempotencyKey: key });
    const food = (await db.collection("preparationTasks").where("orderId", "==", round.orderId).get()).docs[0];
    await advancePreparationTask(db, managerUid, { taskId: food.id, status: "READY" });
    assert.equal(await status("Wine"), "HELD");
    assert.equal((await waterTask(later.orderId)).status, "HELD");
  };
  await anotherMain(secondGuest, "another-person-main");
  await anotherMain(guest, "another-round-main");
  const scope = { sessionId, authUid: guest.uid, restaurant: { id: restaurantId }, branch: { id: branchId } };
  const mixed = [
    { ...drinkLine, drinkTiming: "WITH_MAINS", serviceOrderId: pacedOrder.orderId },
    { ...drinkLine, lineId: "now-water", drinkTiming: "NOW" },
  ];
  await saveGuestDraftCart(db, guest, { sessionId, lines: mixed });
  const reloaded = await readGuestCartLines(db, scope);
  assert.deepEqual(reloaded.map((row) => row.drinkTiming), ["WITH_MAINS", "NOW"]);
  assert.equal(reloaded[0].serviceOrderId, pacedOrder.orderId);
  const voice = { guestConfirmed: true, guestUtterance: "yes, send the order" };
  const live = await submitGuestLiveCart(db, scope, guest, voice, submitGuestOrder);
  assert.equal(live.sentToKitchen, true);
  const drinks = (await db.collection("preparationTasks").where("orderId", "==", live.orderId).get()).docs;
  const timed = drinks.find((doc) => doc.data().serviceTiming === "WITH_MAINS");
  assert.equal(timed.data().status, "HELD");
  assert.equal(timed.data().serviceOrderId, pacedOrder.orderId);
  assert.equal(drinks.find((doc) => doc.data().serviceTiming === "NOW").data().status, "PENDING");
  await assert.rejects(advancePreparationTask(db, managerUid, { taskId: task("Main").id, status: "SERVED" }), /ready/);
  await advancePreparationTask(db, managerUid, { taskId: task("Main").id, status: "READY" });
  await advancePreparationTask(db, managerUid, { taskId: task("Main").id, status: "READY" });
  assert.equal((await timed.ref.get()).data().status, "PENDING");
  assert.equal(await status("Wine"), "PENDING");
  assert.equal((await waterTask(later.orderId)).status, "PENDING");
  assert.equal((await waterTask(later.orderId)).serviceTiming, "WITH_MAINS");

  const staff = { uid: managerUid, token: { firebase: { sign_in_provider: "password" } } };
  const staffData = {
    sessionId, displayName: "No phone", idempotencyKey: "staff-create-diner-1",
    lines: paced.slice(0, 2).map((dish, index) => ({ ...line, lineId: dish.id, menuItemId: dish.id, allergyFlag: index === 1 })),
  };
  const outsider = { ...staff, uid: id("outsider") };
  await db.collection("users").doc(outsider.uid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId: id("other-branch") });
  await assert.rejects(() => loadStaffOrderEntry(db, outsider, { sessionId }), { code: "permission-denied" });
  await assert.rejects(() => submitStaffOrder(db, outsider, staffData), { code: "permission-denied" });
  await assert.rejects(() => submitStaffOrder(db, guest, staffData), { code: "permission-denied" });

  const staffOrder = await submitStaffOrder(db, staff, staffData);
  const staffReplay = await submitStaffOrder(db, staff, staffData);
  assert.equal(staffReplay.orderId, staffOrder.orderId);
  assert.equal(staffReplay.participantId, staffOrder.participantId);
  assert.equal(staffReplay.alreadySubmitted, true);
  const context = await loadStaffOrderEntry(db, staff, { sessionId });
  assert.equal(context.participants.length, 1);
  assert.equal(context.participants[0].displayName, "No phone");
  assert.equal(context.participants[0].id, staffOrder.participantId);
  assert.equal(context.participants[0].canStartMains, false);
  const staffTasks = await db.collection("preparationTasks").where("orderId", "==", staffOrder.orderId).get();
  const staffStarter = staffTasks.docs.find((doc) => doc.data().course === "starter");
  const staffMain = staffTasks.docs.find((doc) => doc.data().course === "main");
  assert.equal(staffStarter.data().status, "PENDING");
  assert.equal(staffMain.data().status, "HELD");
  assert.equal(staffMain.data().approvalPending, true);
  await advancePreparationTask(db, managerUid, { taskId: staffStarter.id, status: "SERVED" });
  await assert.rejects(releaseStaffMains(db, staff, { sessionId, participantId: staffOrder.participantId }), { code: "failed-precondition" });
  assert.equal((await staffMain.ref.get()).data().status, "HELD");
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: staffMain.id, decision: "APPROVE" });
  assert.equal((await staffMain.ref.get()).data().status, "PENDING");

  const staffLater = await submitStaffOrder(db, staff, {
    sessionId, idempotencyKey: "staff-add-round-01", participantId: staffOrder.participantId, lines: [drinkLine], drinkTiming: "WITH_MAINS",
  });
  assert.equal((await waterTask(staffLater.orderId)).status, "HELD");
  await advancePreparationTask(db, managerUid, { taskId: staffMain.id, status: "READY" });
  assert.equal((await waterTask(staffLater.orderId)).status, "PENDING");
  assert.equal(staffLater.participantId, staffOrder.participantId);
  assert.equal((await loadStaffOrderEntry(db, staff, { sessionId })).participants.length, 1);
  const staffBill = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(staffBill.orders.filter((order) => order.guestName === "No phone").length, 2);

  const stockRef = db.collection("menuItemBranchSettings").doc(`${branchId}_${softDrink}`);
  await stockRef.set({ restaurantId, branchId, menuItemId: softDrink, available: true, stockStatus: "LIMITED", stockLeft: 1 });
  const staffStock = await loadStaffOrderEntry(db, staff, { sessionId });
  assert.equal(staffStock.orderingAvailable, true);
  assert.equal(staffStock.items.find((item) => item.id === softDrink).stockLeft, 1);
  const confirmDrink = {
    sessionId, idempotencyKey: "staff-stock-final-round", participantId: staffOrder.participantId,
    lines: [{ ...drinkLine, drinkTiming: "NOW", expectedUnitPriceMinor: 900 }],
  };
  await assert.rejects(submitStaffOrder(db, staff, confirmDrink), /menu price changed/i);
  assert.equal((await stockRef.get()).data().stockLeft, 1);
  const correct = { ...confirmDrink, lines: [{ ...confirmDrink.lines[0], expectedUnitPriceMinor: 1000 }] };
  const finalRound = await submitStaffOrder(db, staff, correct);
  assert.equal((await stockRef.get()).data().stockStatus, "OUT_OF_STOCK");
  assert.equal((await submitStaffOrder(db, staff, correct)).orderId, finalRound.orderId);
  assert.equal((await loadStaffOrderEntry(db, staff, { sessionId })).items.find((item) => item.id === softDrink).available, false);
  await assert.rejects(submitStaffOrder(db, staff, { ...correct, idempotencyKey: "staff-sold-out-round" }), /unavailable/i);
});

emulatorTest("IMP-28 a shared drink links to the personal main in the same submission", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const main = await addDish(db, place, "Pasta", { courseType: "main" });
  const drink = await addDish(db, place, "Tea", { courseType: "drink" });
  const guest = anonymous(id("guest"));
  const { session } = await performGuestJoin(db, guest, { publicToken: place.token, displayName: "Ada" });
  const sessionId = session.id;
  await saveGuestDraftCart(db, guest, { sessionId, lines: [
    { lineId: "tea", menuItemId: drink, quantity: 1, shared: true, allocationMode: "ALL", drinkTiming: "WITH_MAINS" },
    { lineId: "pasta", menuItemId: main, quantity: 1 },
  ] });
  const { orderId } = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: id("split-timing") });
  const tasks = (await db.collection("preparationTasks").where("tableSessionId", "==", sessionId).get()).docs;
  const tea = tasks.find(task => task.get("isDrink"));
  assert.notEqual(tea.get("orderId"), orderId);
  assert.equal(tea.get("serviceOrderId"), orderId);
  assert.equal(tea.get("status"), "HELD");
  const food = tasks.find(task => task.get("course") === "main");
  await advancePreparationTask(db, place.managerUid, { taskId: food.id, status: "READY" });
  assert.equal((await tea.ref.get()).get("status"), "PENDING");
});

emulatorTest("mixed-order drink timing offers and accepts only courses that exist", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const managerUid = (await db.collection("users").where("restaurantId", "==", place.restaurantId).limit(1).get()).docs[0].id;
  const dish = {};
  for (const [name, courseType] of [["Salad", "starter"], ["Pasta", "main"], ["Sorbet", "dessert"], ["Lemonade", "drink"]]) {
    dish[name] = await addDish(db, place, name, { courseType });
  }
  const guest = anonymous(id("guest"));
  const other = anonymous(id("guest"));
  const sessionId = (await performGuestJoin(db, guest, { publicToken: place.token, displayName: "Ada" })).session.id;
  await performGuestJoin(db, other, { publicToken: place.token, displayName: "Ben" });
  const scope = { sessionId, authUid: guest.uid, restaurant: { id: place.restaurantId }, branch: { id: place.branchId } };
  const line = (name, extra = {}) => ({ lineId: name, menuItemId: dish[name], quantity: 1, modifierOptionIds: [], notes: "", ...extra });
  const draft = (lines, who = guest) => saveGuestDraftCart(db, who, { sessionId, lines });
  const send = (drinkTiming, who = guest) => submitGuestOrder(db, who, { sessionId, idempotencyKey: id("timing-key"), ...(drinkTiming ? { drinkTiming } : {}) });
  const offered = async (lines) => {
    await draft(lines);
    return (await readGuestLiveCart(db, scope)).drinkTimingOptions;
  };
  const tasksOf = async (orderId) => (await db.collection("preparationTasks").where("orderId", "==", orderId).get()).docs;
  const drinkOf = async (orderId) => (await tasksOf(orderId)).map((doc) => doc.data()).find((task) => task.isDrink);
  const orderCount = async () => (await db.collection("orders").where("tableSessionId", "==", sessionId).get()).size;
  const unavailable = { code: "failed-precondition", message: "That course is unavailable. Review drink timing." };

  const staff = { uid: managerUid, token: { firebase: { sign_in_provider: "password" } } };
  const menu = (await loadStaffOrderEntry(db, staff, { sessionId })).items;
  assert.equal(menu.find((item) => item.id === dish.Salad).course, "starter");
  assert.equal(menu.find((item) => item.id === dish.Pasta).course, "main");
  assert.equal(menu.find((item) => item.id === dish.Sorbet).course, undefined);
  assert.equal(menu.find((item) => item.id === dish.Lemonade).course, undefined);

  assert.deepEqual(await offered([line("Pasta"), line("Lemonade")]), ["NOW", "WITH_MAINS"]);
  await assert.rejects(send("WITH_STARTERS"), unavailable);
  await assert.rejects(send("WITH_DESSERT"), { code: "invalid-argument" });
  assert.equal(await orderCount(), 0);
  assert.equal((await readGuestCartLines(db, scope)).length, 2);
  assert.deepEqual(await offered([line("Salad"), line("Lemonade")]), ["NOW", "WITH_STARTERS"]);
  assert.deepEqual(await offered([line("Salad"), line("Pasta"), line("Lemonade")]), ["NOW", "WITH_STARTERS", "WITH_MAINS"]);
  assert.deepEqual(await offered([line("Pasta", { shared: true, allocationMode: "ALL" }), line("Lemonade")]), ["NOW", "WITH_MAINS"]);
  assert.deepEqual(await offered([line("Sorbet"), line("Lemonade")]), ["NOW"]);
  const dessert = await send();
  assert.equal((await drinkOf(dessert.orderId)).serviceTiming, "NOW");

  await draft([line("Pasta"), line("Lemonade")]);
  const mixed = await send("WITH_MAINS");
  assert.equal((await drinkOf(mixed.orderId)).serviceOrderId, mixed.orderId);
  assert.equal((await drinkOf(mixed.orderId)).status, "HELD");

  assert.deepEqual(await offered([line("Salad"), line("Lemonade")]), ["NOW", "WITH_STARTERS", "WITH_MAINS"]);
  await draft([line("Salad")], other);
  const foreign = await send(undefined, other);
  const foreignStarter = (await tasksOf(foreign.orderId))[0];
  await advancePreparationTask(db, managerUid, { taskId: foreignStarter.id, status: "READY" });
  assert.equal((await drinkOf(mixed.orderId)).status, "HELD");
  assert.deepEqual(await offered([line("Lemonade")]), ["NOW", "WITH_MAINS"]);
  await draft([line("Lemonade", { drinkTiming: "WITH_MAINS", serviceOrderId: foreign.orderId })]);
  await assert.rejects(send(), unavailable);

  await draft([line("Lemonade", { drinkTiming: "WITH_MAINS" })]);
  const main = (await tasksOf(mixed.orderId)).find((doc) => doc.data().course === "main");
  await advancePreparationTask(db, managerUid, { taskId: main.id, status: "READY" });
  await advancePreparationTask(db, managerUid, { taskId: main.id, status: "SERVED" });
  const before = await orderCount();
  await assert.rejects(send(), unavailable);
  const live = await submitGuestLiveCart(db, scope, guest, { guestConfirmed: true, guestUtterance: "yes, send the order" }, submitGuestOrder);
  assert.equal(live.sentToKitchen, false);
  assert.equal(live.drinkCourseUnavailable, true);
  assert.deepEqual(live.drinkTimingOptions, ["NOW"]);
  assert.equal(await orderCount(), before);
  assert.equal((await readGuestCartLines(db, scope))[0].drinkTiming, "WITH_MAINS");
  await draft([line("Lemonade", { drinkTiming: "NOW" })]);
  assert.equal((await drinkOf((await send()).orderId)).serviceTiming, "NOW");

  await draft([line("Salad")]);
  const cancelled = await send();
  await db.collection("orders").doc(cancelled.orderId).update({ status: "CANCELLED" });
  assert.deepEqual(await offered([line("Lemonade")]), ["NOW"]);
  await assert.rejects(send("WITH_STARTERS"), unavailable);
});

emulatorTest("course release then manager approval both unlock a held drink, and unpaid rejection updates the bill", async () => {
  const db = getFirestore();
  const restaurantId = id("restaurant");
  const branchId = id("branch");
  const tableId = id("table");
  const stationId = id("station");
  const menuId = id("menu");
  const categoryId = id("category");
  const token = generateTableEntryToken();
  const guest = anonymous(id("guest"));
  const managerUid = id("manager");

  await db.collection("restaurants").doc(restaurantId).set({ name: "Harbor House", active: true, currency: "ILS", defaultLanguage: "he" });
  await db.collection("branches").doc(branchId).set({
    restaurantId, name: "Port Branch", active: true, orderingEnabled: true, kitchenStatus: "OPEN",
    serviceCharge: { enabled: false, rateBps: 0, basis: "ITEMS_SUBTOTAL" },
  });
  await db.collection("tables").doc(tableId).set({
    restaurantId, branchId, label: "9", active: true, publicToken: token, publicTokenState: "ACTIVE", activeTableSessionId: null,
  });
  await db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, name: "Hot line", status: "ACTIVE" });
  await db.collection("menus").doc(menuId).set({ restaurantId, name: "Dinner", currency: "ILS", language: "he", branchIds: [branchId], active: true });
  await db.collection("menuCategories").doc(categoryId).set({ restaurantId, menuId, name: "Mains", sortOrder: 1, active: true });
  await db.collection("users").doc(managerUid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId });
  await performOpenTableSession(db, managerUid, { tableId, guestLimit: 8 });
  const joined = await performGuestJoin(db, guest, { displayName: "Guest", publicToken: token });
  const sessionId = joined.session.id;

  const dishes = [
    { name: "Starter", courseType: "starter", price: 20 },
    { name: "Main", courseType: "main", price: 40 },
    { name: "Wine", courseType: "drink", isAlcohol: true, price: 30 },
  ];
  for (const dish of dishes) {
    dish.id = id("paced-item");
    await db.collection("menuItems").doc(dish.id).set({
      restaurantId, branchId, menuId, categoryId, currency: "ILS", available: true, preparationStationId: stationId, ...dish,
    });
  }
  const cartLine = (dish) => ({ lineId: dish.id, menuItemId: dish.id, quantity: 1, modifierOptionIds: [], notes: "" });
  await saveGuestDraftCart(db, guest, { sessionId, lines: dishes.map(cartLine) });
  const order = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-release-first", drinkTiming: "WITH_MAINS" });
  const beforeRejectBill = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(beforeRejectBill.grossTotalMinor, 9000);

  const pacedTasks = await db.collection("preparationTasks").where("orderId", "==", order.orderId).get();
  const task = (name) => pacedTasks.docs.find((doc) => doc.data().nameSnapshot === name).ref;
  const status = async (name) => (await task(name).get()).data().status;
  assert.equal(await status("Wine"), "HELD");
  await advancePreparationTask(db, managerUid, { taskId: task("Starter").id, status: "SERVED" });
  assert.equal(await status("Main"), "PENDING");
  await advancePreparationTask(db, managerUid, { taskId: task("Main").id, status: "READY" });
  assert.equal(await status("Wine"), "HELD");
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: task("Wine").id, decision: "APPROVE" });
  assert.equal(await status("Wine"), "PENDING");

  // Legacy metadata alone must not hold a dish. A declared allergy still requires approval.
  const rejectDish = { id: id("reject-item"), name: "Rejectable", courseType: "main", price: 15, requiresManagerApproval: true };
  await db.collection("menuItems").doc(rejectDish.id).set({
    restaurantId, branchId, menuId, categoryId, currency: "ILS", available: true, preparationStationId: stationId, ...rejectDish,
  });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [cartLine(rejectDish)] });
  const rejectOrder = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-reject-01", drinkTiming: "NOW" });
  const legacy = await db.collection("preparationTasks").where("orderId", "==", rejectOrder.orderId).get();
  assert.equal(legacy.docs[0].data().status, "PENDING");
  assert.equal(legacy.docs[0].data().approvalPending, false);
  await saveGuestDraftCart(db, guest, { sessionId, lines: [{ ...cartLine(rejectDish), allergyFlag: true }] });
  const allergyOrder = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-reject-02", drinkTiming: "NOW" });
  const midBill = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(midBill.grossTotalMinor, 12000);
  const rejectTasks = await db.collection("preparationTasks").where("orderId", "==", allergyOrder.orderId).get();
  const rejectTask = rejectTasks.docs.find((doc) => doc.data().primaryComponent === true);
  assert.equal(rejectTask.data().status, "HELD");
  assert.equal(rejectTask.data().approvalPending, true);
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: rejectTask.id, decision: "REJECT", reason: "Not for this table" });
  assert.equal((await rejectTask.ref.get()).data().status, "CANCELLED");
  const afterReject = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(afterReject.grossTotalMinor, 10500);
  assert.equal(afterReject.rejectedItems[0].menuItemId, rejectDish.id);
});

emulatorTest("a guest allergy flag is held until an explicit decision, then keeps the flag through course release", async () => {
  const db = getFirestore();
  const restaurantId = id("restaurant");
  const branchId = id("branch");
  const otherBranchId = id("branch");
  const tableId = id("table");
  const stationId = id("station");
  const menuId = id("menu");
  const categoryId = id("category");
  const token = generateTableEntryToken();
  const guest = anonymous(id("guest"));
  const managerUid = id("manager");
  const waiterUid = id("waiter");
  const otherManagerUid = id("manager");

  await db.collection("restaurants").doc(restaurantId).set({ name: "Harbor House", active: true, currency: "ILS", defaultLanguage: "he" });
  await db.collection("branches").doc(branchId).set({
    restaurantId, name: "Port Branch", active: true, orderingEnabled: true, kitchenStatus: "OPEN",
    serviceCharge: { enabled: false, rateBps: 0, basis: "ITEMS_SUBTOTAL" },
  });
  await db.collection("branches").doc(otherBranchId).set({
    restaurantId, name: "Other Branch", active: true, orderingEnabled: true, kitchenStatus: "OPEN",
  });
  await db.collection("tables").doc(tableId).set({
    restaurantId, branchId, label: "4", active: true, publicToken: token, publicTokenState: "ACTIVE", activeTableSessionId: null,
  });
  await db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, name: "Hot line", status: "ACTIVE" });
  await db.collection("menus").doc(menuId).set({ restaurantId, name: "Dinner", currency: "ILS", language: "he", branchIds: [branchId], active: true });
  await db.collection("menuCategories").doc(categoryId).set({ restaurantId, menuId, name: "Mains", sortOrder: 1, active: true });
  await db.collection("users").doc(managerUid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId, displayName: "Noa" });
  await db.collection("users").doc(waiterUid).set({ active: true, role: "WAITER", restaurantId, branchId, displayName: "Dan" });
  await db.collection("users").doc(otherManagerUid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId: otherBranchId, displayName: "Lia" });
  await performOpenTableSession(db, managerUid, { tableId, guestLimit: 8 });
  const joined = await performGuestJoin(db, guest, { publicToken: token, displayName: "Ada" });
  const sessionId = joined.session.id;

  const salad = { id: id("salad"), name: "Salad", courseType: "starter", price: 10 };
  const shakshuka = { id: id("shakshuka"), name: "Shakshuka", courseType: "main", price: 20 };
  const flatbread = { id: id("flatbread"), name: "Flatbread", courseType: "dessert", price: 8 };
  const water = { id: id("water"), name: "Water", courseType: "dessert", price: 4 };
  const pasta = { id: id("pasta"), name: "Pasta", courseType: "dessert", price: 15 };
  for (const dish of [salad, shakshuka, flatbread, water, pasta]) {
    await db.collection("menuItems").doc(dish.id).set({
      restaurantId, branchId, menuId, categoryId, currency: "ILS", available: true, preparationStationId: stationId, ...dish,
    });
  }
  await db.collection("modifierGroups").doc(id("group")).set({
    restaurantId, menuItemId: shakshuka.id, name: "Extra", required: false, minSelections: 0, maxSelections: 1,
    options: [{ id: "cheese", name: "Cheese", priceDelta: 5, available: true }],
  });
  await db.collection("modifierGroups").doc(id("group")).set({
    restaurantId, menuItemId: pasta.id, name: "Sauce", required: false, minSelections: 0, maxSelections: 1,
    options: [{ id: "pesto", name: "Pesto", priceDelta: 4, available: true }],
  });

  const cartLine = (dish, extra = {}) => ({
    lineId: dish.id,
    menuItemId: dish.id,
    quantity: extra.quantity ?? 1,
    modifierOptionIds: extra.modifierOptionIds ?? [],
    notes: extra.notes ?? "",
    allergyFlag: extra.allergyFlag === true,
    ...(extra.guestAllergens ? { guestAllergens: extra.guestAllergens } : {}),
    ...(extra.allergyText ? { allergyText: extra.allergyText } : {}),
  });
  const scope = { sessionId, authUid: guest.uid };
  await saveGuestDraftCart(db, guest, { sessionId, lines: [cartLine(shakshuka, { allergyFlag: true, modifierOptionIds: ["cheese"] })] });
  assert.equal((await readGuestCartLines(db, scope))[0].allergyFlag, true);
  await saveGuestDraftCart(db, guest, { sessionId, lines: [cartLine(shakshuka, { modifierOptionIds: ["cheese"] })] });
  assert.equal((await readGuestCartLines(db, scope))[0].allergyFlag, false);
  await assert.rejects(
    saveGuestDraftCart(db, guest, { sessionId, lines: [{ ...cartLine(shakshuka), allergyFlag: "yes" }] }),
    { code: "invalid-argument" },
  );
  await assert.rejects(
    saveGuestDraftCart(db, guest, { sessionId, lines: [{ ...cartLine(shakshuka), allergyFlag: true, guestAllergens: ["not-an-allergen"] }] }),
    { code: "invalid-argument" },
  );
  await saveGuestDraftCart(db, guest, { sessionId, lines: [cartLine(shakshuka, { guestAllergens: ["egg", "gluten"] })] });
  const named = (await readGuestCartLines(db, scope))[0];
  assert.equal(named.allergyFlag, true);
  assert.deepEqual(named.guestAllergens, ["gluten", "egg"]);

  await saveGuestDraftCart(db, guest, {
    sessionId,
    lines: [
      cartLine(salad, { notes: "allergy-free" }),
      cartLine(shakshuka, { allergyFlag: true, modifierOptionIds: ["cheese"], guestAllergens: ["egg", "gluten"], allergyText: "Unlisted poppy seed" }),
    ],
  });
  const paced = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-allergy-course-01", drinkTiming: "NOW" });
  const pacedTasks = await db.collection("preparationTasks").where("orderId", "==", paced.orderId).get();
  const taskDoc = (name) => pacedTasks.docs.find((doc) => doc.data().primaryComponent === true && doc.data().nameSnapshot === name);
  const saladTask = taskDoc("Salad");
  const mainTask = taskDoc("Shakshuka");
  assert.equal(saladTask.data().status, "PENDING");
  assert.equal(saladTask.data().allergyFlag, false);
  assert.equal(mainTask.data().status, "HELD");
  assert.equal(mainTask.data().approvalPending, true);
  assert.equal(mainTask.data().allergyFlag, true);
  assert.equal(mainTask.data().allergyText, undefined);
  const floor = await getTableFloor(db, managerUid, { sessionId });
  assert.equal(floor.tasks.find((task) => task.taskId === mainTask.id).allergyText, "Unlisted poppy seed");
  assert.deepEqual(mainTask.data().guestAllergens, ["gluten", "egg"]);
  assert.equal(mainTask.data().quantityApproval, false);
  assert.equal(mainTask.data().guestDisplayName, "Ada");
  assert.equal(mainTask.data().releaseAt, "NOW");
  const order = await db.collection("orders").doc(paced.orderId).get();
  const mainLine = order.data().lines.find((line) => line.nameSnapshot === "Shakshuka");
  assert.equal(mainLine.allergyFlag, true);
  assert.equal(mainLine.allergyText, undefined);
  assert.deepEqual(mainLine.guestAllergens, ["gluten", "egg"]);
  assert.equal(mainLine.modifiers[0].nameSnapshot, "Cheese");
  const beforeDecision = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(beforeDecision.grossTotalMinor, 3500);
  await assert.rejects(advancePreparationTask(db, managerUid, { taskId: mainTask.id, status: "IN_PROGRESS" }), { code: "failed-precondition" });
  await assert.rejects(approveGuestOrderLine(db, managerUid, { sessionId, taskId: mainTask.id }), { code: "invalid-argument" });
  await assert.rejects(approveGuestOrderLine(db, managerUid, { sessionId, taskId: mainTask.id, decision: "MAYBE" }), { code: "invalid-argument" });
  await assert.rejects(approveGuestOrderLine(db, managerUid, { sessionId, taskId: mainTask.id, decision: "REJECT", reason: "   " }), { code: "invalid-argument" });
  assert.equal((await mainTask.ref.get()).data().status, "HELD");
  assert.equal((await getGuestTableBill(db, guest, { sessionId })).grossTotalMinor, 3500);

  await assert.rejects(approveGuestOrderLine(db, guest.uid, { sessionId, taskId: mainTask.id, decision: "APPROVE" }), { code: "permission-denied" });
  await assert.rejects(approveGuestOrderLine(db, waiterUid, { sessionId, taskId: mainTask.id, decision: "APPROVE" }), { code: "permission-denied" });
  await assert.rejects(approveGuestOrderLine(db, otherManagerUid, { sessionId, taskId: mainTask.id, decision: "APPROVE" }), { code: "permission-denied" });

  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: mainTask.id, decision: "APPROVE" });
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: mainTask.id, decision: "APPROVE" });
  let approvedMain = (await mainTask.ref.get()).data();
  assert.equal(approvedMain.status, "PENDING");
  assert.equal(approvedMain.approvalPending, false);
  assert.equal(approvedMain.approvalGranted, true);
  assert.equal(approvedMain.allergyText, "Unlisted poppy seed");
  assert.equal((await db.collection("allergyDisclosures").doc(mainTask.id).get()).exists, false);
  assert.equal(approvedMain.allergyFlag, true);
  assert.deepEqual(approvedMain.guestAllergens, ["gluten", "egg"]);
  assert.equal(approvedMain.approvedByName, "Noa");
  assert.equal((await getGuestTableBill(db, guest, { sessionId })).grossTotalMinor, 3500);
  await assert.rejects(
    approveGuestOrderLine(db, managerUid, { sessionId, taskId: mainTask.id, decision: "REJECT", reason: "Too late" }),
    { code: "failed-precondition" },
  );
  assert.equal((await mainTask.ref.get()).data().status, "PENDING");

  await advancePreparationTask(db, managerUid, { taskId: saladTask.id, status: "SERVED" });
  approvedMain = (await mainTask.ref.get()).data();
  assert.equal(approvedMain.status, "PENDING");
  assert.equal(approvedMain.allergyFlag, true);
  assert.deepEqual(approvedMain.guestAllergens, ["gluten", "egg"]);
  assert.equal(approvedMain.approvedByName, "Noa");
  assert.equal(approvedMain.guestDisplayName, "Ada");

  await saveGuestDraftCart(db, guest, { sessionId, lines: [
    cartLine(flatbread, { quantity: 2 }), { ...cartLine(flatbread, { quantity: 2 }), lineId: "second-bread" },
  ] });
  const submitFour = { sessionId, idempotencyKey: "submit-quantity-four-01", drinkTiming: "NOW" };
  await assert.rejects(submitGuestOrder(db, guest, submitFour), /Confirm quantities/);
  assert.equal((await readGuestCartLines(db, scope)).length, 2);
  const quantityHold = await submitGuestOrder(db, guest, { ...submitFour, quantityConfirmed: true });
  const heldQuantity = (await db.collection("preparationTasks").where("orderId", "==", quantityHold.orderId).get()).docs
    .find((doc) => doc.data().primaryComponent === true);
  assert.equal(heldQuantity.data().status, "HELD");
  assert.equal(heldQuantity.data().approvalPending, true);
  assert.equal(heldQuantity.data().allergyFlag, false);
  assert.equal(heldQuantity.data().quantityApproval, true);

  await saveGuestDraftCart(db, guest, { sessionId, lines: [cartLine(water, { quantity: 3 })] });
  const quantityPass = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-quantity-three-01", drinkTiming: "NOW" });
  const passedQuantity = (await db.collection("preparationTasks").where("orderId", "==", quantityPass.orderId).get()).docs
    .find((doc) => doc.data().primaryComponent === true);
  assert.equal(passedQuantity.data().status, "PENDING");
  assert.equal(passedQuantity.data().allergyFlag, false);
  assert.equal(passedQuantity.data().quantityApproval, false);

  await saveGuestDraftCart(db, guest, { sessionId, lines: [cartLine(pasta, { allergyFlag: true, modifierOptionIds: ["pesto"] })] });
  const rejectOrder = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-allergy-reject-01", drinkTiming: "NOW" });
  const beforeReject = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(beforeReject.grossTotalMinor, 9800);
  const rejectTask = (await db.collection("preparationTasks").where("orderId", "==", rejectOrder.orderId).get()).docs
    .find((doc) => doc.data().primaryComponent === true);
  assert.equal(rejectTask.data().status, "HELD");
  assert.equal(rejectTask.data().allergyFlag, true);
  const reason = "Contains pesto";
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: rejectTask.id, decision: "REJECT", reason });
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: rejectTask.id, decision: "REJECT", reason: "A different reason" });
  const rejectedTask = (await rejectTask.ref.get()).data();
  assert.equal(rejectedTask.status, "CANCELLED");
  assert.equal(rejectedTask.rejectedReason, reason);
  assert.equal(rejectedTask.allergyFlag, true);
  const rejectedOrder = await db.collection("orders").doc(rejectOrder.orderId).get();
  const rejectedLine = rejectedOrder.data().lines[0];
  assert.equal(rejectedLine.rejectedReason, reason);
  assert.equal(rejectedLine.quantityCancelled, 1);
  assert.equal(rejectedLine.modifiers[0].quantityCancelled, 1);
  const afterRejectBill = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(afterRejectBill.grossTotalMinor, 7900);
  assert.equal(afterRejectBill.orders.some((ticket) => ticket.orderId === rejectOrder.orderId), false);
  assert.equal(afterRejectBill.orders.flatMap((ticket) => ticket.lines).some((line) => line.lineId === rejectedLine.lineId), false);
  const audits = await db.collection("auditLogs").where("restaurantId", "==", restaurantId).get();
  const rejection = audits.docs.map((doc) => doc.data()).find((entry) => entry.action === "ORDER_LINE_REJECTED" && entry.detail?.taskId === rejectTask.id);
  assert.equal(rejection.detail.decision, "REJECT");
  assert.equal(rejection.detail.reason, reason);
  await assert.rejects(
    approveGuestOrderLine(db, managerUid, { sessionId, taskId: rejectTask.id, decision: "APPROVE" }),
    { code: "failed-precondition" },
  );
  assert.equal((await getGuestTableBill(db, guest, { sessionId })).grossTotalMinor, 7900);
});

emulatorTest("a multi-hold alcohol and allergy line stays held until one manager decision, and shared reject is not charged", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const wineId = await addDish(db, place, "House wine", { courseType: "wine", isAlcohol: true, price: 40 });
  const breadId = await addDish(db, place, "Bread", { price: 40 });
  const ada = anonymous(id("guest"));
  const ben = anonymous(id("guest"));
  const joined = await performGuestJoin(db, ada, { publicToken: place.token, displayName: "Ada" });
  await performGuestJoin(db, ben, { publicToken: place.token, displayName: "Ben" });
  const sessionId = joined.session.id;
  const managerUid = (await db.collection("users").where("restaurantId", "==", place.restaurantId).limit(1).get()).docs[0].id;
  await saveGuestDraftCart(db, ada, {
    sessionId,
      lines: [{ lineId: "wine", menuItemId: wineId, quantity: 1, modifierOptionIds: [], notes: "", allergyFlag: true, guestAllergens: ["sesame"] }],
  });
  const submitted = await submitGuestOrder(db, ada, { sessionId, idempotencyKey: "multi-hold-wine-01", drinkTiming: "NOW" });
  const wineTask = (await db.collection("preparationTasks").where("orderId", "==", submitted.orderId).get()).docs
    .find((doc) => doc.data().primaryComponent === true);
  assert.equal(wineTask.data().status, "HELD");
  assert.equal(wineTask.data().alcoholApproval, true);
  assert.equal(wineTask.data().allergyFlag, true);
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: wineTask.id, decision: "APPROVE" });
  const afterApprove = (await wineTask.ref.get()).data();
  assert.equal(afterApprove.approvalPending, false);
  assert.equal(afterApprove.status, "PENDING");
  assert.equal((await db.collection("tableSessions").doc(sessionId).get()).data().alcoholApproved, true);

  await saveGuestDraftCart(db, ada, {
    sessionId,
    lines: [{
      lineId: "bread", menuItemId: breadId, quantity: 1, modifierOptionIds: [], notes: "",
      shared: true, allocationMode: "ALL", allergyFlag: true, allergyText: "sesame oil",
    }],
  });
  const shared = await submitGuestOrder(db, ada, { sessionId, idempotencyKey: "shared-reject-01" });
  const sharedOrder = (await db.collection("orders").where("tableSessionId", "==", sessionId).get()).docs
    .find((doc) => doc.data().shared === true);
  const sharedTask = (await db.collection("preparationTasks").where("orderId", "==", sharedOrder.id).get()).docs
    .find((doc) => doc.data().primaryComponent === true);
  assert.equal(sharedTask.data().status, "HELD");
  const reason = "Cannot confirm ingredients";
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: sharedTask.id, decision: "REJECT", reason });
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: sharedTask.id, decision: "REJECT", reason: "retry" });
  assert.equal((await sharedTask.ref.get()).data().status, "CANCELLED");
  const adaBill = await getGuestTableBill(db, ada, { sessionId });
  const benBill = await getGuestTableBill(db, ben, { sessionId });
  assert.deepEqual(adaBill.visitAllergens, ["sesame"]);
  assert.deepEqual(benBill.visitAllergens, []);
  assert.equal(adaBill.visitHasUnverifiedAllergy, true);
  assert.equal(benBill.visitHasUnverifiedAllergy, false);
  assert.equal(adaBill.rejectedItems[0].menuItemId, breadId);
  assert.equal(adaBill.rejectedItems.some((item) => item.name === "Bread" && item.notCharged === true && item.rejectedReason === reason), true);
  assert.equal(benBill.rejectedItems.some((item) => item.name === "Bread" && item.notCharged === true && item.rejectedReason == null), true);
  assert.equal(adaBill.outstandingMinor, 4000);
  assert.equal(benBill.heldItems.some((item) => item.approvalRejected && item.rejectedReason === reason), false);
  const view = (await db.collection("tableSessions").doc(sessionId).collection("guestView").doc("current").get()).data();
  assert.equal(JSON.stringify(view).includes("sesame oil"), false);
  assert.equal(JSON.stringify(view).includes(reason), false);
  await assert.rejects(
    approveGuestOrderLine(db, managerUid, { sessionId, taskId: sharedTask.id, decision: "APPROVE" }),
    { code: "failed-precondition" },
  );
  const audits = (await db.collection("auditLogs").where("restaurantId", "==", place.restaurantId).get()).docs
    .map((doc) => doc.data()).filter((entry) => entry.action === "ORDER_LINE_REJECTED" && entry.detail?.taskId === sharedTask.id);
  assert.equal(audits.length, 1);
});

emulatorTest("first alcohol needs management and clears only the alcohol condition across concurrent holds", async () => {
  const db = getFirestore();
  const restaurantId = id("restaurant");
  const branchId = id("branch");
  const tableId = id("table");
  const stationId = id("station");
  const menuId = id("menu");
  const alcoholCategoryId = id("category");
  const wineCategoryId = id("category");
  const softCategoryId = id("category");
  const token = generateTableEntryToken();
  const guest = anonymous(id("guest"));
  const managerUid = id("manager");
  const waiterUid = id("waiter");

  await db.collection("restaurants").doc(restaurantId).set({ name: "Harbor House", active: true, currency: "ILS", defaultLanguage: "he" });
  await db.collection("branches").doc(branchId).set({
    restaurantId, name: "Port Branch", active: true, orderingEnabled: true, kitchenStatus: "OPEN",
    serviceCharge: { enabled: false, rateBps: 0, basis: "ITEMS_SUBTOTAL" },
  });
  await db.collection("tables").doc(tableId).set({
    restaurantId, branchId, label: "4", active: true, publicToken: token, publicTokenState: "ACTIVE", activeTableSessionId: null,
  });
  await db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, name: "Bar", status: "ACTIVE" });
  await db.collection("menus").doc(menuId).set({ restaurantId, name: "Dinner", currency: "ILS", language: "he", branchIds: [branchId], active: true });
  await db.collection("menuCategories").doc(alcoholCategoryId).set({ restaurantId, menuId, name: "אלכוהול", parentCategoryId: null, active: true });
  await db.collection("menuCategories").doc(wineCategoryId).set({ restaurantId, menuId, name: "יינות אדומים", parentCategoryId: alcoholCategoryId, active: true });
  await db.collection("menuCategories").doc(softCategoryId).set({ restaurantId, menuId, name: "שתיה קלה", parentCategoryId: null, active: true });
  await db.collection("users").doc(managerUid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId, displayName: "Noa" });
  await db.collection("users").doc(waiterUid).set({ active: true, role: "WAITER", restaurantId, branchId, displayName: "Dan" });
  await performOpenTableSession(db, managerUid, { tableId, guestLimit: 4 });
  const joined = await performGuestJoin(db, guest, { displayName: "Guest", publicToken: token });
  const sessionId = joined.session.id;

  const wineId = id("wine");
  const vodkaId = id("vodka");
  const colaId = id("cola");
  await db.collection("menuItems").doc(wineId).set({
    restaurantId, menuId, categoryId: wineCategoryId, name: "קיאנטי", price: 46, currency: "ILS",
    available: true, preparationStationId: stationId, courseType: "wine", portionDescription: "יין",
  });
  await db.collection("menuItems").doc(vodkaId).set({
    restaurantId, menuId, categoryId: alcoholCategoryId, name: "וודקה", price: 42, currency: "ILS",
    available: true, preparationStationId: stationId, courseType: "drink", portionDescription: "אלכוהול",
  });
  await db.collection("menuItems").doc(colaId).set({
    restaurantId, menuId, categoryId: softCategoryId, name: "פפסי", price: 14, currency: "ILS",
    available: true, preparationStationId: stationId, courseType: "drink", portionDescription: "שתיה קלה",
  });

  const line = (menuItemId) => ({ lineId: menuItemId, menuItemId, quantity: 1, modifierOptionIds: [], notes: "" });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [line(wineId), line(colaId)] });
  const first = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-wine-hold1" });
  const firstTasks = await db.collection("preparationTasks").where("orderId", "==", first.orderId).get();
  const named = (docs, name) => docs.find((doc) => doc.data().primaryComponent === true && doc.data().nameSnapshot === name);
  const wineTask = named(firstTasks.docs, "קיאנטי");
  const colaTask = named(firstTasks.docs, "פפסי");
  assert.equal(wineTask.data().status, "HELD");
  assert.equal(wineTask.data().approvalPending, true);
  assert.equal(wineTask.data().alcoholApproval, true);
  assert.equal(colaTask.data().status, "PENDING");
  assert.equal(colaTask.data().alcoholApproval, false);
  await assert.rejects(approveGuestOrderLine(db, waiterUid, { sessionId, taskId: wineTask.id, decision: "APPROVE" }), { code: "permission-denied" });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [
    line(vodkaId), { ...line(wineId), allergyFlag: true },
  ] });
  const concurrent = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "second-pending-alcohol" });
  const pending = (await db.collection("preparationTasks").where("orderId", "==", concurrent.orderId).get()).docs;
  assert.ok(pending.every((doc) => doc.data().status === "HELD"));
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: wineTask.id, decision: "APPROVE" });
  assert.equal((await named(pending, "וודקה").ref.get()).data().status, "PENDING");
  assert.equal((await named(pending, "קיאנטי").ref.get()).data().status, "HELD");
  assert.equal((await wineTask.ref.get()).data().status, "PENDING");
  assert.equal((await wineTask.ref.get()).data().approvalPending, false);

  await saveGuestDraftCart(db, guest, { sessionId, lines: [line(vodkaId)] });
  const followUp = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-vodka-next" });
  const vodkaTask = named((await db.collection("preparationTasks").where("orderId", "==", followUp.orderId).get()).docs, "וודקה");
  assert.equal(vodkaTask.data().status, "PENDING");
  assert.equal(vodkaTask.data().alcoholApproval, false);
});

test("order gross subtracts written-off shared shares without double-counting cancelled personal quantity", () => {
  assert.equal(orderGrossMinor({
    lines: [{ unitPriceMinor: 2000, quantity: 1, quantityCancelled: 0, writeOffMinor: 1000, modifiers: [] }],
  }), 1000);
  assert.equal(orderGrossMinor({
    lines: [{ unitPriceMinor: 4000, quantity: 1, quantityCancelled: 1, modifiers: [] }],
  }), 0);
  assert.equal(orderGrossMinor({
    lines: [
      { unitPriceMinor: 4000, quantity: 1, quantityCancelled: 1, modifiers: [] },
      { unitPriceMinor: 2000, quantity: 1, quantityCancelled: 0, writeOffMinor: 1000, modifiers: [] },
    ],
  }), 1000);
});

test("subset shares fail closed when a selected guest is missing", () => {
  assert.throws(
    () => sharesFor({
      shared: true,
      allocationMode: "SUBSET",
      allocationParticipantIds: ["ada", "missing"],
    }, { quantity: 1, unitPriceMinor: 1000, modifiers: [] }, ["ada", "ben"]),
    (error) => error instanceof TableSessionError && error.message.includes("not at this table"),
  );
});

async function openStockVisit(db) {
  const restaurantId = id("restaurant");
  const branchId = id("branch");
  const tableId = id("table");
  const stationId = id("station");
  const menuId = id("menu");
  const categoryId = id("category");
  const token = generateTableEntryToken();
  const managerUid = id("manager");
  await db.collection("restaurants").doc(restaurantId).set({ name: "Harbor House", active: true, currency: "ILS", defaultLanguage: "he" });
  await db.collection("branches").doc(branchId).set({
    restaurantId, name: "Port Branch", active: true, orderingEnabled: true, kitchenStatus: "OPEN",
    serviceCharge: { enabled: false, rateBps: 0 },
  });
  await db.collection("tables").doc(tableId).set({
    restaurantId, branchId, label: "7", active: true, publicToken: token, publicTokenState: "ACTIVE", activeTableSessionId: null,
  });
  await db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, name: "Hot line", status: "ACTIVE" });
  await db.collection("menus").doc(menuId).set({
    restaurantId, name: "Dinner", currency: "ILS", language: "he", branchIds: [branchId], active: true,
  });
  await db.collection("menuCategories").doc(categoryId).set({ restaurantId, menuId, name: "Mains", sortOrder: 1, active: true });
  await db.collection("users").doc(managerUid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId });
  await performOpenTableSession(db, managerUid, { tableId, guestLimit: 8 });
  return { restaurantId, branchId, stationId, menuId, categoryId, token, managerUid };
}

async function addDish(db, place, name, extras = {}) {
  const itemId = id("item");
  await db.collection("menuItems").doc(itemId).set({
    restaurantId: place.restaurantId,
    branchId: place.branchId,
    menuId: place.menuId,
    categoryId: place.categoryId,
    name,
    price: 20,
    currency: "ILS",
    available: true,
    preparationStationId: place.stationId,
    ...extras,
  });
  return itemId;
}

emulatorTest("IMP-69 menu changes affect new orders only", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const menuItemId = await addDish(db, place, "Soup", { courseType: "main" });
  const group = db.collection("modifierGroups").doc();
  const option = { id: "side", name: "Bread", priceDelta: 2, available: true };
  await group.set({ restaurantId: place.restaurantId, menuItemId, name: "Sides", minSelections: 0, maxSelections: 1,
    required: false, options: [option, { ...option, id: "old", name: "Rice" }] });
  const guest = anonymous(id("guest"));
  const { session } = await performGuestJoin(db, guest, { publicToken: place.token, displayName: "Dana" });
  const sessionId = session.id;
  const submit = async optionId => {
    await saveGuestDraftCart(db, guest, { sessionId, lines: [{ lineId: id("line"), menuItemId, quantity: 1, modifierOptionIds: [optionId] }] });
    return submitGuestOrder(db, guest, { sessionId, idempotencyKey: id("menu-update") });
  };
  const previous = await submit("side");
  const category = await db.collection("menuCategories").add({ restaurantId: place.restaurantId, menuId: place.menuId,
    name: "Starters", active: true, sortOrder: 2 });
  await db.collection("menuItems").doc(menuItemId).update({ categoryId: category.id, price: 30, allergens: ["soy"],
    dietaryTags: ["vegan"], courseType: "starter" });
  await group.update({ options: [{ ...option, name: "Toast", priceDelta: 4 }] });
  const menu = await loadGuestBranchMenu(db, guest, { sessionId });
  const item = menu.items.find(row => row.id === menuItemId);
  assert.equal(item.price, 30);
  assert.equal(item.categoryId, category.id);
  assert.equal(item.course, "starter");
  assert.deepEqual(item.allergens, ["soy"]);
  assert.deepEqual(item.dietaryTags, ["vegan"]);
  assert.deepEqual(item.modifierGroups[0].options.map(row => row.id), ["side"]);
  await assert.rejects(submit("old"), { code: "failed-precondition" });
  const current = await submit("side");
  assert.equal((await db.collection("orders").doc(previous.orderId).get()).get("subtotalMinor"), 2200);
  assert.equal((await db.collection("orders").doc(current.orderId).get()).get("subtotalMinor"), 3400);
});

emulatorTest("shared draft fields persist, reload, and submit with stored subset allocation", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const breadId = await addDish(db, place, "Bread", { shareable: false, isShareable: false });
  const saladId = await addDish(db, place, "Salad");
  const ada = anonymous(id("guest"));
  const ben = anonymous(id("guest"));
  const joined = await performGuestJoin(db, ada, { publicToken: place.token, displayName: "Ada" });
  await performGuestJoin(db, ben, { publicToken: place.token, displayName: "Ben" });
  const sessionId = joined.session.id;
  const sharedLine = {
    lineId: "line-bread",
    menuItemId: breadId,
    quantity: 1,
    modifierOptionIds: [],
    notes: "",
    shared: true,
    allocationMode: "SUBSET",
    allocationParticipantIds: [ben.uid, ada.uid],
  };
  const saved = await saveGuestDraftCart(db, ada, {
    sessionId,
    lines: [
      { lineId: "line-salad", menuItemId: saladId, quantity: 1, modifierOptionIds: [], notes: "" },
      sharedLine,
    ],
  });
  assert.equal(saved.lines[1].shared, true);
  assert.equal(saved.lines[1].allocationMode, "SUBSET");
  assert.deepEqual(saved.lines[1].allocationParticipantIds, [ada.uid, ben.uid].sort());
  const scope = { sessionId, authUid: ada.uid, restaurant: { id: place.restaurantId }, branch: { id: place.branchId } };
  const reloaded = await readGuestCartLines(db, scope);
  assert.equal(reloaded[0].shared, undefined);
  assert.equal(reloaded[0].allocationMode, undefined);
  assert.equal(reloaded[1].shared, true);
  assert.equal(reloaded[1].allocationMode, "SUBSET");
  assert.deepEqual(reloaded[1].allocationParticipantIds, [ada.uid, ben.uid].sort());
  const bill = await getGuestTableBill(db, ada, { sessionId });
  assert.equal(bill.sharedDraftsEnabled, true);
  await assert.rejects(
    () => saveGuestDraftCart(db, ada, {
      sessionId,
      lines: [{ ...sharedLine, allocationParticipantIds: ["not-at-table"] }],
    }),
    (error) => error instanceof TableSessionError && error.message.includes("not at this table"),
  );
  const submitted = await submitGuestOrder(db, ada, { sessionId, idempotencyKey: "shared-draft-submit1" });
  const orders = (await db.collection("orders").where("tableSessionId", "==", sessionId).get())
    .docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  assert.equal(orders.length, 2);
  const personal = orders.find((order) => order.shared !== true);
  const shared = orders.find((order) => order.shared === true);
  assert.equal(personal.lines[0].menuItemId, saladId);
  assert.equal(shared.allocationMode, "SUBSET");
  assert.deepEqual(shared.allocationParticipantIds, [ada.uid, ben.uid].sort());
  assert.equal(submitted.orderId, personal.id);
  const replay = await submitGuestOrder(db, ada, { sessionId, idempotencyKey: "shared-draft-submit1" });
  assert.equal(replay.alreadySubmitted, true);
  assert.equal((await db.collection("orders").where("tableSessionId", "==", sessionId).get()).size, 2);
});

emulatorTest("submit without an explicit shared allocation fails closed", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const breadId = await addDish(db, place, "Bread", { price: 40 });
  const ada = anonymous(id("guest"));
  const joined = await performGuestJoin(db, ada, { publicToken: place.token, displayName: "Ada" });
  await saveGuestDraftCart(db, ada, {
    sessionId: joined.session.id,
    lines: [{ lineId: "bread", menuItemId: breadId, quantity: 1, modifierOptionIds: [], notes: "", shared: true }],
  });
  await assert.rejects(
    () => submitGuestOrder(db, ada, { sessionId: joined.session.id, idempotencyKey: "shared-no-mode-01" }),
    (error) => error instanceof TableSessionError && error.message.includes("Choose who shares"),
  );
  assert.equal((await db.collection("orders").where("tableSessionId", "==", joined.session.id).get()).size, 0);
});

emulatorTest("IMP-21 decrements item and branch stock together and records one depletion", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const { restaurantId, branchId } = place;
  const menuItemId = await addDish(db, place, "Cake", { stockStatus: "LIMITED", stockLeft: 2 });
  const item = db.collection("menuItems").doc(menuItemId);
  const setting = db.collection("menuItemBranchSettings").doc(`${branchId}_${menuItemId}`);
  await setting.set({ restaurantId, branchId, menuItemId, stockStatus: "LIMITED", stockLeft: 2, available: true });
  const guest = anonymous(id("guest"));
  const { session } = await performGuestJoin(db, guest, { publicToken: place.token, displayName: "Ada" });
  const sessionId = session.id;
  await saveGuestDraftCart(db, guest, { sessionId, lines: [{ lineId: "cake", menuItemId, quantity: 2 }] });
  const before = await Promise.all([item.get(), setting.get()]);
  const request = { sessionId, idempotencyKey: "stock-both-levels" };
  await submitGuestOrder(db, guest, request);
  await submitGuestOrder(db, guest, request);
  for (const [index, ref] of [item, setting].entries()) {
    const after = await ref.get();
    assert.equal(after.get("stockLeft"), 0);
    assert.equal(after.get("stockStatus"), "OUT_OF_STOCK");
    assert.equal(after.get("available"), false);
    assert.ok(after.get("stockOutAt"));
    await recordManualStockOut(db, before[index], after);
  }
  const events = (await db.collection("auditLogs").where("branchId", "==", branchId).get()).docs
    .filter(doc => doc.get("action") === "STOCK_CHANGED");
  assert.equal(events.length, 1);
  assert.equal(events[0].get("restaurantId"), restaurantId);
  assert.equal(events[0].get("detail.menuItemId"), menuItemId);
  assert.ok(events[0].get("createdAt"));
});

emulatorTest("IMP-22 staff and guest submissions use the same kitchen availability", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const menuItemId = await addDish(db, place, "Soup");
  const branch = db.collection("branches").doc(place.branchId);
  const restaurant = db.collection("restaurants").doc(place.restaurantId);
  const guest = anonymous(id("guest"));
  const staff = { uid: place.managerUid, token: { firebase: { sign_in_provider: "password" } } };
  const { session } = await performGuestJoin(db, guest, { publicToken: place.token, displayName: "Ada" });
  const sessionId = session.id;
  const lines = [{ lineId: "soup", menuItemId, quantity: 1 }];
  const submitStaff = () => submitStaffOrder(db, staff, { sessionId, lines, displayName: "Ben", idempotencyKey: id("staff-order") });
  const submitGuest = () => submitGuestOrder(db, guest, { sessionId, idempotencyKey: id("guest-order") });
  await branch.update({ kitchenStatus: "BUSY" });
  assert.equal((await loadStaffOrderEntry(db, staff, { sessionId })).orderingAvailable, true);
  await saveGuestDraftCart(db, guest, { sessionId, lines });
  await submitGuest();
  await submitStaff();
  await saveGuestDraftCart(db, guest, { sessionId, lines });
  for (const status of ["PAUSED", "CLOSED", "OPEN"]) {
    await branch.update({ kitchenStatus: status });
    if (status === "OPEN") await restaurant.update({ orderingEnabled: false });
    assert.equal((await loadStaffOrderEntry(db, staff, { sessionId })).orderingAvailable, false);
    await assert.rejects(submitGuest, { code: "failed-precondition" });
    await assert.rejects(submitStaff, { code: "failed-precondition" });
  }
});

emulatorTest("submit decrements limited stock, marks zero out of stock, and rejects hidden dishes", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const limitedId = await addDish(db, place, "Sea bass");
  const hiddenId = await addDish(db, place, "Secret");
  const soldOutId = await addDish(db, place, "Sold out");
  const binaryId = await addDish(db, place, "Binary");
  await db.collection("menuItemBranchSettings").doc(`${place.branchId}_${limitedId}`).set({
    restaurantId: place.restaurantId, branchId: place.branchId, menuItemId: limitedId,
    available: true, stockStatus: "LIMITED", stockLeft: 2,
  });
  await db.collection("menuItemBranchSettings").doc(`${place.branchId}_${hiddenId}`).set({
    restaurantId: place.restaurantId, branchId: place.branchId, menuItemId: hiddenId,
    available: true, stockStatus: "HIDDEN",
  });
  await db.collection("menuItemBranchSettings").doc(`${place.branchId}_${soldOutId}`).set({
    restaurantId: place.restaurantId, branchId: place.branchId, menuItemId: soldOutId,
    available: true, stockStatus: "OUT_OF_STOCK", stockLeft: 0,
  });
  await db.collection("menuItemBranchSettings").doc(`${place.branchId}_${binaryId}`).set({
    restaurantId: place.restaurantId, branchId: place.branchId, menuItemId: binaryId, available: false,
  });
  const guest = anonymous(id("guest"));
  const joined = await performGuestJoin(db, guest, { publicToken: place.token, displayName: "Ada" });
  const sessionId = joined.session.id;
  const line = (menuItemId, lineId, quantity = 1) => ({ lineId, menuItemId, quantity, modifierOptionIds: [], notes: "" });

  await saveGuestDraftCart(db, guest, { sessionId, lines: [line(hiddenId, "line-hidden")] });
  await assert.rejects(
    () => submitGuestOrder(db, guest, { sessionId, idempotencyKey: "stock-hidden-reject1" }),
    (error) => error instanceof TableSessionError && error.message.includes("unavailable"),
  );
  await saveGuestDraftCart(db, guest, { sessionId, lines: [line(soldOutId, "line-sold")] });
  await assert.rejects(
    () => submitGuestOrder(db, guest, { sessionId, idempotencyKey: "stock-soldout-reject" }),
    (error) => error instanceof TableSessionError && error.message.includes("unavailable"),
  );
  await saveGuestDraftCart(db, guest, { sessionId, lines: [line(binaryId, "line-binary")] });
  await assert.rejects(
    () => submitGuestOrder(db, guest, { sessionId, idempotencyKey: "stock-binary-reject1" }),
    (error) => error instanceof TableSessionError && error.message.includes("unavailable"),
  );

  await saveGuestDraftCart(db, guest, {
    sessionId,
    lines: [line(limitedId, "line-bass-a", 1), line(limitedId, "line-bass-b", 1)],
  });
  await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "stock-limited-zero1" });
  const afterZero = (await db.collection("menuItemBranchSettings").doc(`${place.branchId}_${limitedId}`).get()).data();
  assert.equal(afterZero.stockLeft, 0);
  assert.equal(afterZero.stockStatus, "OUT_OF_STOCK");
  assert.equal(afterZero.available, false);
  assert.ok(afterZero.stockOutAt);

  await saveGuestDraftCart(db, guest, { sessionId, lines: [line(limitedId, "line-bass-c")] });
  await assert.rejects(
    () => submitGuestOrder(db, guest, { sessionId, idempotencyKey: "stock-after-zero01" }),
    (error) => error instanceof TableSessionError && error.message.includes("unavailable"),
  );

  const legacyId = await addDish(db, place, "Legacy cake");
  await db.collection("menuItemBranchSettings").doc(`${place.branchId}_${legacyId}`).set({
    restaurantId: place.restaurantId, branchId: place.branchId, menuItemId: legacyId,
    available: true, availability: "LIMITED", stockLeft: 1,
  });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [line(legacyId, "line-legacy")] });
  await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "stock-legacy-limit1" });
  const legacy = (await db.collection("menuItemBranchSettings").doc(`${place.branchId}_${legacyId}`).get()).data();
  assert.equal(legacy.stockLeft, 0);
  assert.equal(legacy.stockStatus, "OUT_OF_STOCK");
});

for (const level of ["item", "branch"]) {
  emulatorTest(`concurrent last-unit orders cannot both take limited stock at ${level} level`, async () => {
    const db = getFirestore();
    const place = await openStockVisit(db);
    const limitedId = await addDish(db, place, "Last cake");
    const stock = level === "item" ? db.collection("menuItems").doc(limitedId)
      : db.collection("menuItemBranchSettings").doc(`${place.branchId}_${limitedId}`);
    await stock.set({
      restaurantId: place.restaurantId, branchId: place.branchId, menuItemId: limitedId,
      available: true, stockStatus: "LIMITED", stockLeft: 1,
    }, { merge: true });
    const first = anonymous(id("guest"));
    const second = anonymous(id("guest"));
    const joined = await performGuestJoin(db, first, { publicToken: place.token, displayName: "Ada" });
    await performGuestJoin(db, second, { publicToken: place.token, displayName: "Ben" });
    const sessionId = joined.session.id;
    const line = (lineId) => ({ lineId, menuItemId: limitedId, quantity: 1, modifierOptionIds: [], notes: "" });
    await saveGuestDraftCart(db, first, { sessionId, lines: [line("line-cake-a")] });
    await saveGuestDraftCart(db, second, { sessionId, lines: [line("line-cake-b")] });
    const results = await Promise.allSettled([
      submitGuestOrder(db, first, { sessionId, idempotencyKey: "stock-race-first01" }),
      submitGuestOrder(db, second, { sessionId, idempotencyKey: "stock-race-second1" }),
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const setting = (await stock.get()).data();
    assert.equal(setting.stockLeft, 0);
    assert.equal(setting.stockStatus, "OUT_OF_STOCK");
    assert.equal((await db.collection("orders").where("tableSessionId", "==", sessionId).get()).size, 1);
  });
}

emulatorTest("shared unpaid write-off drops gross and outstanding without double-counting cancelled personal items", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const saladId = await addDish(db, place, "Salad");
  const breadId = await addDish(db, place, "Bread");
  const ada = anonymous(id("guest"));
  const ben = anonymous(id("guest"));
  const joined = await performGuestJoin(db, ada, { publicToken: place.token, displayName: "Ada" });
  await performGuestJoin(db, ben, { publicToken: place.token, displayName: "Ben" });
  const sessionId = joined.session.id;
  await saveGuestDraftCart(db, ada, {
    sessionId,
    lines: [
      { lineId: "line-salad", menuItemId: saladId, quantity: 1, modifierOptionIds: [], notes: "" },
      {
        lineId: "line-bread", menuItemId: breadId, quantity: 1, modifierOptionIds: [], notes: "",
        shared: true, allocationMode: "ALL", allocationParticipantIds: [],
      },
    ],
  });
  await submitGuestOrder(db, ada, { sessionId, idempotencyKey: "shared-writeoff-submit1" });
  const before = (await db.collection("tableSessions").doc(sessionId).get()).data();
  assert.equal(before.grossItemsMinor, 4000);
  assert.equal(before.outstandingMinor, 4000);
  const managerUid = (await db.collection("users").where("restaurantId", "==", place.restaurantId).limit(1).get()).docs[0].id;
  const closed = await closeUnpaidSeat(db, managerUid, {
    sessionId, participantId: ada.uid, reason: "guest left",
  });
  assert.equal(closed.unpaidMinor, 3000);
  const orders = (await db.collection("orders").where("tableSessionId", "==", sessionId).get())
    .docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const personal = orders.find((order) => order.shared !== true);
  const shared = orders.find((order) => order.shared === true);
  assert.equal(personal.lines[0].quantityCancelled, 1);
  assert.equal(Number(personal.lines[0].writeOffMinor ?? 0), 0);
  assert.equal(orderGrossMinor(personal), 0);
  assert.equal(shared.lines[0].writeOffMinor, 1000);
  assert.equal(orderGrossMinor(shared), 1000);
  assert.equal(shared.subtotalMinor, 1000);
  const session = (await db.collection("tableSessions").doc(sessionId).get()).data();
  assert.equal(session.grossItemsMinor, 1000);
  assert.equal(session.outstandingMinor, 1000);
  const bill = await getGuestTableBill(db, ben, { sessionId });
  assert.equal(bill.grossItemsMinor, 1000);
  assert.equal(bill.outstandingMinor, 1000);
  assert.equal(bill.orders.find((order) => order.shared).subtotalMinor, 1000);
});

emulatorTest("submit rejects a foreign modifier and keeps the canonical hummus price", async () => {
  const db = getFirestore();
  const place = await openStockVisit(db);
  const hummusId = await addDish(db, place, "Hummus", { price: 32 });
  await db.collection("modifierGroups").doc(id("extras")).set({
    restaurantId: place.restaurantId, menuItemId: hummusId, name: "Extras", required: false, minSelections: 0, maxSelections: 1,
    options: [{ id: "cheese", name: "Cheese", priceDelta: 5, available: true }],
  });
  const guest = anonymous(id("guest"));
  const joined = await performGuestJoin(db, guest, { publicToken: place.token, displayName: "Ada" });
  const sessionId = joined.session.id;
  await saveGuestDraftCart(db, guest, {
    sessionId,
    lines: [{ lineId: "hummus", menuItemId: hummusId, quantity: 1, modifierOptionIds: ["cheese"], notes: "" }],
  });
  const submitted = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "canonical-mod-ok-01" });
  const order = (await db.collection("orders").doc(submitted.orderId).get()).data();
  assert.equal(order.lines[0].unitPriceMinor, 3200);
  assert.equal(order.lines[0].modifiers[0].nameSnapshot, "Cheese");
  assert.equal(order.subtotalMinor, 3700);
  await saveGuestDraftCart(db, guest, {
    sessionId,
    lines: [{ lineId: "hummus-bad", menuItemId: hummusId, quantity: 1, modifierOptionIds: ["not-a-modifier"], notes: "" }],
  });
  await assert.rejects(
    () => submitGuestOrder(db, guest, { sessionId, idempotencyKey: "canonical-mod-bad-01" }),
    (error) => error instanceof TableSessionError && /modifier/i.test(error.message),
  );
  assert.equal((await db.collection("orders").where("tableSessionId", "==", sessionId).get()).size, 1);
});
