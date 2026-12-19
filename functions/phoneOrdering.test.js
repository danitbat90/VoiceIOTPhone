import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { loadStaffOrderEntry } from "./guestExperience.js";
import { readGuestCartLines, submitGuestLiveCart } from "./guestLiveCart.js";
import { advancePreparationTask, approveGuestOrderLine, getTableFloor, releaseGuestMains, releaseStaffMains } from "./phoneFloor.js";
import {
  getGuestTableBill,
  guestBillIdentity,
  saveGuestDraftCart,
  setPreparationStationStatus,
  submitGuestOrder,
  submitStaffOrder,
} from "./phoneOrdering.js";
import { generateTableEntryToken, performGuestJoin, performOpenTableSession, TableSessionError } from "./tableSession.js";

const EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (EMULATOR && getApps().length === 0) {
  initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-voice-iot-waiter" });
}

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
  const joined = await performGuestJoin(db, guest, { publicToken: token });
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

  // After alcohol is approved on the visit, use manager-approval metadata so rejection still holds.
  const rejectDish = { id: id("reject-item"), name: "Rejectable", courseType: "main", price: 15, requiresManagerApproval: true };
  await db.collection("menuItems").doc(rejectDish.id).set({
    restaurantId, branchId, menuId, categoryId, currency: "ILS", available: true, preparationStationId: stationId, ...rejectDish,
  });
  await saveGuestDraftCart(db, guest, { sessionId, lines: [cartLine(rejectDish)] });
  const rejectOrder = await submitGuestOrder(db, guest, { sessionId, idempotencyKey: "submit-key-reject-01", drinkTiming: "NOW" });
  const midBill = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(midBill.grossTotalMinor, 10500);
  const rejectTasks = await db.collection("preparationTasks").where("orderId", "==", rejectOrder.orderId).get();
  const rejectTask = rejectTasks.docs.find((doc) => doc.data().primaryComponent === true);
  assert.equal(rejectTask.data().status, "HELD");
  assert.equal(rejectTask.data().approvalPending, true);
  await approveGuestOrderLine(db, managerUid, { sessionId, taskId: rejectTask.id, decision: "REJECT", reason: "Not for this table" });
  assert.equal((await rejectTask.ref.get()).data().status, "CANCELLED");
  const afterReject = await getGuestTableBill(db, guest, { sessionId });
  assert.equal(afterReject.grossTotalMinor, 9000);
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
  assert.equal((await getGuestTableBill(db, guest, { sessionId })).grossTotalMinor, 7900);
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
  const joined = await performGuestJoin(db, guest, { publicToken: token });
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
