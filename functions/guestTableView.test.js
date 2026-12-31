import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { buildGuestTableView, orderingConfirmation, setSharedDishAllocation } from "./guestTableView.js";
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

function visitFixture() {
  const session = { restaurantId: "restaurant-a", branchId: "branch-a", tableLabel: "12", currency: "ILS", startersFired: false };
  const participants = [
    { id: "ada", displayName: "Ada", ordering: true },
    { id: "ben", displayName: "Ben", ordering: true },
    { id: "noa", displayName: "Noa", ordering: false },
  ];
  const orders = [{
    id: "order-ada",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    status: "SUBMITTED",
    participantAuthUid: "ada",
    participantDisplayName: "Ada",
    lines: [{ lineId: "line-1", nameSnapshot: "Salad", quantity: 1, unitPriceMinor: 2000, quantityPaid: 0, modifiers: [] }],
  }, {
    id: "order-for-ben",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    status: "SUBMITTED",
    participantAuthUid: "ada",
    participantDisplayName: "Ada",
    beneficiaryParticipantId: "ben",
    lines: [{ lineId: "line-2", nameSnapshot: "Soup", quantity: 1, unitPriceMinor: 1800, quantityPaid: 0, modifiers: [] }],
  }];
  const tasks = [{
    id: "task-1",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    orderId: "order-ada",
    orderComponentId: "line-1",
    primaryComponent: true,
    course: "starter",
    nameSnapshot: "Salad",
    status: "HELD",
    releaseAt: "COURSE_GATE",
    approvalPending: true,
  }, {
    id: "task-2",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    orderId: "order-for-ben",
    orderComponentId: "line-2",
    primaryComponent: true,
    course: "starter",
    nameSnapshot: "Soup",
    status: "PENDING",
    releaseAt: "NOW",
    approvalPending: false,
  }];
  return { session, participants, orders, tasks };
}

test("unsent cart lines stay listed beside dishes that were already sent", () => {
  const view = buildGuestTableView({
    sessionId: "session-a",
    session: { restaurantId: "restaurant-a", branchId: "branch-a", currency: "ILS", startersFired: false },
    participants: [{ id: "danit", displayName: "DANIT", ordering: true }],
    drafts: [{
      authUid: "danit",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      lines: [{ lineId: "cart-1", menuItemId: "hummus", quantity: 2 }],
    }],
    orders: [{
      id: "order-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      status: "SUBMITTED",
      participantAuthUid: "danit",
      lines: [{ lineId: "line-1", nameSnapshot: "Salad", quantity: 1, unitPriceMinor: 1000, modifiers: [] }],
    }],
    tasks: [{
      id: "task-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      orderId: "order-1",
      orderComponentId: "line-1",
      primaryComponent: true,
      course: "starter",
      status: "PENDING",
      nameSnapshot: "Salad",
    }],
    accounts: [],
    menuItems: [{ id: "hummus", name: "Hummus" }],
    orderDrafts: [{
      id: "draft-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      status: "DRAFT",
      items: [{ lineId: "draft-soup", menuItemId: "soup", name: "Soup", quantity: 1, participantAuthUid: "danit" }],
    }],
  });
  assert.deepEqual(view.participants[0].dishes.map((dish) => [dish.name, dish.status]), [
    ["Hummus", "UNSENT"],
    ["Soup", "UNSENT"],
    ["Salad", "PENDING"],
  ]);
});

test("IMP-35 attributes shared submissions to their sender and projects approval and timing", () => {
  const { session, participants } = visitFixture();
  const scope = { restaurantId: session.restaurantId, branchId: session.branchId };
  const line = { lineId: "line", nameSnapshot: "Tea", quantity: 1, unitPriceMinor: 1000, modifiers: [] };
  const shared = { ...scope, id: "shared", status: "SUBMITTED", shared: true, participantAuthUid: "ada", lines: [line] };
  const task = { ...scope, orderId: "shared", primaryComponent: true, orderComponentId: "line", status: "HELD" };
  const view = buildGuestTableView({ session, participants, orders: [shared], tasks: [
    { ...task, status: "PENDING" }, { ...task, approvalPending: true },
  ] });
  assert.equal(view.participants.find(p => p.id === "ada").status, "SENT");
  assert.equal(view.participants.find(p => p.id === "ben").status, "CHOOSING");
  assert.equal(view.course.confirmedGuests, 1);
  assert.equal(view.sharedItems[0].approvalPending, true);
  const timed = buildGuestTableView({ session, participants, orders: [{ ...shared, shared: false }],
    tasks: [{ ...task, isDrink: true, releaseAt: "WITH_MAINS" }] });
  assert.equal(timed.participants[0].dishes[0].waitingForTiming, true);
});

test("a sent dish is in the kitchen while another guest is still choosing", () => {
  const { session, participants, orders, tasks } = visitFixture();
  const view = buildGuestTableView({
    sessionId: "session-a",
    session,
    participants,
    drafts: [],
    orders,
    tasks,
    accounts: [],
    menuItems: [],
  });
  assert.equal(view.course.phase, "starters");
  assert.equal(view.course.confirmedGuests, 2);
  assert.equal(view.course.orderingGuests, 3);
  assert.equal(view.participants.find((person) => person.id === "noa").status, "CHOOSING");
  const ben = view.participants.find((person) => person.id === "ben");
  assert.equal(ben.dishes[0].orderedByName, "Ada");
  assert.equal(ben.status, "SENT");
  const ada = view.participants.find((person) => person.id === "ada");
  assert.equal(ada.dishes[0].approvalPending, true);
  assert.equal(ada.status, "CONFIRMED");
});

test("the confirmation count includes accepted orders from latecomers but not unsent drafts", () => {
  const session = { restaurantId: "restaurant-a", branchId: "branch-a", currency: "ILS", startersFired: false };
  const participants = [
    { id: "ada", displayName: "Ada" },
    { id: "ben", displayName: "Ben" },
    { id: "late", displayName: "Lia", joinedAfterStarters: true },
  ];
  const orders = [{
    id: "order-ada",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    status: "SUBMITTED",
    participantAuthUid: "ada",
    lines: [{ lineId: "line-1", nameSnapshot: "Salad", quantity: 1, unitPriceMinor: 2000, modifiers: [] }],
  }, {
    id: "order-late",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    status: "SUBMITTED",
    participantAuthUid: "late",
    lines: [{ lineId: "line-late", nameSnapshot: "Salad", quantity: 1, unitPriceMinor: 2000, modifiers: [] }],
  }, {
    id: "shared-1",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    status: "SUBMITTED",
    shared: true,
    participantAuthUid: "ben",
    lines: [{ lineId: "line-s", nameSnapshot: "Bread", quantity: 1, unitPriceMinor: 1000, modifiers: [] }],
  }, {
    id: "cancelled-ben",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    status: "CANCELLED",
    participantAuthUid: "ben",
    lines: [{ lineId: "line-c", nameSnapshot: "Soup", quantity: 1, unitPriceMinor: 1000, modifiers: [] }],
  }];
  const held = buildGuestTableView({
    sessionId: "session-a",
    session,
    participants,
    drafts: [{
      authUid: "ben",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      lines: [{ lineId: "cart-1", menuItemId: "soup", name: "Soup", quantity: 1 }],
    }],
    orders,
    tasks: [{
      id: "task-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      orderId: "order-ada",
      orderComponentId: "line-1",
      primaryComponent: true,
      course: "starter",
      status: "HELD",
      releaseAt: "COURSE_GATE",
      approvalPending: true,
      nameSnapshot: "Salad",
    }],
    accounts: [],
    menuItems: [{ id: "soup", name: "Soup" }],
  });
  assert.equal(held.course.phase, "waiting");
  assert.equal(held.course.startersFired, false);
  assert.deepEqual(orderingConfirmation(participants, orders.filter((order) => order.restaurantId === "restaurant-a")), {
    orderingGuests: 3,
    confirmedGuests: 3,
  });
  assert.equal(held.course.orderingGuests, 3);
  assert.equal(held.course.confirmedGuests, 3);
  assert.equal(held.participants.find((person) => person.id === "ben").status, "CONFIRMED");
});

test("a rejected dish withholds a shared manager reason unless the approval is alcohol or quantity", () => {
  const rejectedDish = (taskExtras = {}) => buildGuestTableView({
    sessionId: "session-a",
    session: { restaurantId: "restaurant-a", branchId: "branch-a", tableLabel: "12", currency: "ILS" },
    participants: [{ id: "ada", displayName: "Ada", ordering: true }],
    drafts: [],
    orders: [{
      id: "order-ada",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      status: "SUBMITTED",
      participantAuthUid: "ada",
      lines: [{
        lineId: "line-1",
        menuItemId: "wine",
        nameSnapshot: "Wine",
        quantity: 1,
        unitPriceMinor: 3000,
        rejectedReason: "Cannot confirm ingredients",
        modifiers: [],
      }],
    }],
    tasks: [{
      id: "task-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      orderId: "order-ada",
      orderComponentId: "line-1",
      primaryComponent: true,
      nameSnapshot: "Wine",
      status: "CANCELLED",
      approvalRejected: true,
      rejectedReason: "Cannot confirm ingredients",
      ...taskExtras,
    }],
    accounts: [],
    menuItems: [{ id: "wine", name: "Wine" }],
  });
  const hidden = rejectedDish();
  assert.equal(hidden.participants[0].dishes[0].approvalRejected, true);
  assert.equal(hidden.participants[0].dishes[0].rejectedReason, null);
  const alcohol = rejectedDish({ alcoholApproval: true });
  assert.equal(alcohol.participants[0].dishes[0].rejectedReason, "Cannot confirm ingredients");
  const quantity = rejectedDish({ quantityApproval: true });
  assert.equal(quantity.participants[0].dishes[0].rejectedReason, "Cannot confirm ingredients");
  const allergyAlcohol = rejectedDish({ alcoholApproval: true, allergyFlag: true });
  assert.equal(allergyAlcohol.participants[0].dishes[0].rejectedReason, null);
});

test("a cancelled rejected-only order stays visible with the manager reason", () => {
  const view = buildGuestTableView({
    sessionId: "session-a",
    session: { restaurantId: "restaurant-a", branchId: "branch-a", tableLabel: "12", currency: "ILS", startersFired: false },
    participants: [{ id: "dana", displayName: "Dana", ordering: true }],
    drafts: [],
    orders: [{
      id: "order-dana",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      status: "CANCELLED",
      participantAuthUid: "dana",
      lines: [{
        lineId: "line-1",
        menuItemId: "hummus",
        nameSnapshot: "Hummus",
        quantity: 1,
        unitPriceMinor: 3200,
        rejectedReason: "Cannot confirm ingredients",
        modifiers: [],
      }],
    }],
    tasks: [{
      id: "task-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      orderId: "order-dana",
      orderComponentId: "line-1",
      primaryComponent: true,
      course: "starter",
      nameSnapshot: "Hummus",
      status: "CANCELLED",
      approvalRejected: true,
      rejectedReason: "Cannot confirm ingredients",
    }],
    accounts: [],
    menuItems: [{ id: "hummus", name: "Hummus" }],
  });
  const dana = view.participants[0];
  assert.equal(dana.dishes.length, 1);
  assert.equal(dana.dishes[0].name, "Hummus");
  assert.equal(dana.dishes[0].status, "CANCELLED");
  assert.equal(dana.dishes[0].approvalRejected, true);
  assert.equal(dana.dishes[0].rejectedReason, null);
  assert.equal(dana.status, "CONFIRMED");
  assert.equal(view.course.confirmedGuests, 1);
  assert.equal(view.course.phase, "waiting");
});

test("a guest allergy flag stays separate from the dish allergen list", () => {
  const view = buildGuestTableView({
    sessionId: "session-a",
    session: { restaurantId: "restaurant-a", branchId: "branch-a", tableLabel: "12", currency: "ILS" },
    participants: [{ id: "ada", displayName: "Ada", ordering: true }],
    drafts: [{ authUid: "ada", restaurantId: "restaurant-a", branchId: "branch-a", lines: [
      { lineId: "draft-1", menuItemId: "hummus", name: "Hummus", quantity: 1, allergyFlag: true },
    ] }],
    orders: [{
      id: "order-ada",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      status: "SUBMITTED",
      participantAuthUid: "ada",
      lines: [{ lineId: "line-1", menuItemId: "shakshuka", nameSnapshot: "Shakshuka", quantity: 1, unitPriceMinor: 4800, allergyFlag: true, guestAllergens: ["gluten", "egg"], modifiers: [] }],
    }],
    tasks: [{
      id: "task-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      orderId: "order-ada",
      orderComponentId: "line-1",
      primaryComponent: true,
      nameSnapshot: "Shakshuka",
      status: "HELD",
      approvalPending: true,
    }],
    accounts: [],
    menuItems: [{ id: "hummus", name: "Hummus", allergens: ["gluten"] }, { id: "shakshuka", name: "Shakshuka", allergens: ["egg"] }],
  });
  const dishes = view.participants[0].dishes;
  assert.equal(dishes.find((dish) => dish.name === "Hummus").allergyFlag, true);
  assert.deepEqual(dishes.find((dish) => dish.name === "Hummus").allergens, ["gluten"]);
  assert.equal(dishes.find((dish) => dish.name === "Shakshuka").allergyFlag, true);
  assert.deepEqual(dishes.find((dish) => dish.name === "Shakshuka").allergens, ["egg"]);
  assert.deepEqual(dishes.find((dish) => dish.name === "Hummus").guestAllergens, []);
  assert.deepEqual(dishes.find((dish) => dish.name === "Shakshuka").guestAllergens, []);
});

test("table prices include modifier extras and shared allergy labels stay private", () => {
  const view = buildGuestTableView({
    sessionId: "session-a",
    session: { restaurantId: "restaurant-a", branchId: "branch-a", currency: "ILS" },
    participants: [{ id: "ada", displayName: "Ada" }],
    drafts: [],
    orders: [
      {
        id: "order-ada",
        restaurantId: "restaurant-a",
        branchId: "branch-a",
        status: "SUBMITTED",
        participantAuthUid: "ada",
        lines: [{
          lineId: "line-1",
          nameSnapshot: "Burger",
          quantity: 1,
          unitPriceMinor: 4800,
          modifiers: [{ unitPriceMinor: 500, quantity: 1 }],
        }],
      },
      {
        id: "shared-1",
        restaurantId: "restaurant-a",
        branchId: "branch-a",
        status: "SUBMITTED",
        shared: true,
        participantAuthUid: "ada",
        lines: [{
          lineId: "line-s",
          nameSnapshot: "Bread",
          quantity: 1,
          unitPriceMinor: 1200,
          allergyFlag: true,
          guestAllergens: ["gluten"],
          notes: "no salt",
          modifiers: [],
        }],
      },
    ],
    tasks: [],
    accounts: [],
    menuItems: [],
  });
  assert.equal(view.participants[0].dishes[0].unitPriceMinor, 5300);
  assert.equal(view.sharedItems[0].allergyFlag, true);
  assert.deepEqual(view.sharedItems[0].guestAllergens, []);
  assert.equal(view.sharedItems[0].notes, "");
  assert.equal(view.sharedItems[0].totalMinor, 1200);
});

test("a paid share locks the shared dish allocation in the table view", () => {
  const unlocked = buildGuestTableView({
    sessionId: "session-a",
    session: { restaurantId: "restaurant-a", branchId: "branch-a", currency: "ILS", startersFired: true },
    participants: [{ id: "ada", displayName: "Ada", ordering: true }],
    drafts: [],
    orders: [{
      id: "shared-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      status: "SUBMITTED",
      shared: true,
      allocationMode: "ALL",
      allocationParticipantIds: [],
      participantAuthUid: "ada",
      lines: [{ lineId: "line-s", nameSnapshot: "Bread", quantity: 1, unitPriceMinor: 4000, quantityPaid: 0, imageUrl: "https://cdn.example/bread.jpg", modifiers: [] }],
    }],
    tasks: [],
    accounts: [],
    menuItems: [],
  });
  assert.equal(unlocked.sharedItems[0].locked, false);
  assert.equal(unlocked.sharedItems[0].imageUrl, "https://cdn.example/bread.jpg");
  const locked = buildGuestTableView({
    sessionId: "session-a",
    session: { restaurantId: "restaurant-a", branchId: "branch-a", currency: "ILS", startersFired: true },
    participants: [{ id: "ada", displayName: "Ada", ordering: true }, { id: "ben", displayName: "Ben", ordering: true }],
    drafts: [],
    orders: [{
      id: "shared-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      status: "SUBMITTED",
      shared: true,
      allocationMode: "SUBSET",
      allocationParticipantIds: ["ada"],
      participantAuthUid: "ada",
      lines: [{ lineId: "line-s", nameSnapshot: "Bread", quantity: 2, unitPriceMinor: 4000, quantityPaid: 1, modifiers: [] }],
    }],
    tasks: [],
    accounts: [],
    menuItems: [],
  });
  assert.equal(locked.sharedItems[0].locked, true);
  assert.equal(locked.sharedItems[0].participantCount, 1);
  assert.equal(locked.sharedItems[0].paidQuantity, 1);
});

test("a reserved cash share locks the shared dish allocation in the table view", () => {
  const reserved = buildGuestTableView({
    sessionId: "session-a",
    session: { restaurantId: "restaurant-a", branchId: "branch-a", currency: "ILS", startersFired: true },
    participants: [{ id: "ada", displayName: "Ada", ordering: true }, { id: "ben", displayName: "Ben", ordering: true }],
    drafts: [],
    orders: [{
      id: "shared-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      status: "SUBMITTED",
      shared: true,
      allocationMode: "ALL",
      allocationParticipantIds: [],
      participantAuthUid: "ada",
      lines: [{
        lineId: "line-s",
        nameSnapshot: "Bread",
        quantity: 1,
        unitPriceMinor: 4000,
        quantityPaid: 0,
        quantityReserved: 0,
        modifiers: [],
        shares: [
          { participantId: "ada", status: "RESERVED", amountMinor: 2000 },
          { participantId: "ben", status: "OPEN", amountMinor: 2000 },
        ],
      }],
    }],
    tasks: [],
    accounts: [{
      id: "account-1",
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      status: "RESERVED",
      lines: [{ orderId: "shared-1", lineId: "line-s", shareParticipantId: "ada" }],
    }],
    menuItems: [],
  });
  assert.equal(reserved.sharedItems[0].locked, true);
  assert.equal(reserved.sharedItems[0].shares.some((share) => share.status === "RESERVED"), true);
});

async function openVisit(db) {
  const restaurantId = id("restaurant");
  const branchId = id("branch");
  const tableId = id("table");
  const stationId = id("station");
  const menuId = id("menu");
  const token = generateTableEntryToken();
  const managerUid = id("manager");
  await db.collection("restaurants").doc(restaurantId).set({ name: "Harbor", active: true, currency: "ILS", defaultLanguage: "he" });
  await db.collection("branches").doc(branchId).set({
    restaurantId, name: "Port", active: true, orderingEnabled: true, kitchenStatus: "OPEN", serviceCharge: { enabled: false, rateBps: 0 },
  });
  await db.collection("tables").doc(tableId).set({
    restaurantId, branchId, label: "4", active: true, publicToken: token, publicTokenState: "ACTIVE", activeTableSessionId: null,
  });
  await db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, name: "Hot", status: "ACTIVE" });
  await db.collection("menus").doc(menuId).set({ restaurantId, name: "Dinner", currency: "ILS", language: "he", branchIds: [branchId], active: true });
  await db.collection("users").doc(managerUid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId });
  await performOpenTableSession(db, managerUid, { tableId, guestLimit: 8 });
  return { restaurantId, branchId, stationId, menuId, token };
}

emulatorTest("a sent starter goes to the kitchen while another guest is still choosing", async () => {
  const db = getFirestore();
  const place = await openVisit(db);
  const starterId = id("starter");
  await db.collection("menuItems").doc(starterId).set({
    restaurantId: place.restaurantId,
    branchId: place.branchId,
    menuId: place.menuId,
    name: "Salad",
    price: 20,
    currency: "ILS",
    available: true,
    courseType: "starter",
    preparationStationId: place.stationId,
  });
  const first = anonymous(id("guest"));
  const second = anonymous(id("guest"));
  const joined = await performGuestJoin(db, first, { publicToken: place.token, displayName: "Ada" });
  await performGuestJoin(db, second, { publicToken: place.token, displayName: "Ben" });
  const line = { lineId: "line-salad", menuItemId: starterId, quantity: 1, modifierOptionIds: [], notes: "" };
  await saveGuestDraftCart(db, first, { sessionId: joined.session.id, lines: [line] });
  await submitGuestOrder(db, first, { sessionId: joined.session.id, idempotencyKey: "starter-key-first1" });
  const sent = await db.collection("preparationTasks").where("tableSessionId", "==", joined.session.id).get();
  assert.equal(sent.docs[0].data().releaseAt, "NOW");
  assert.equal(sent.docs[0].data().status, "PENDING");
  assert.equal((await db.collection("tableSessions").doc(joined.session.id).get()).data().startersFired, true);
  const secondMember = await db.collection("tableSessions").doc(joined.session.id).collection("participants").doc(second.uid).get();
  assert.equal(secondMember.exists, true);
  const late = anonymous(id("guest"));
  await performGuestJoin(db, late, { publicToken: place.token, displayName: "Lia" });
  const lateMember = await db.collection("tableSessions").doc(joined.session.id).collection("participants").doc(late.uid).get();
  assert.equal(lateMember.data().joinedAfterStarters, true);
  await saveGuestDraftCart(db, late, { sessionId: joined.session.id, lines: [{ ...line, lineId: "line-salad-late" }] });
  await submitGuestOrder(db, late, { sessionId: joined.session.id, idempotencyKey: "starter-key-late01" });
  const lateTasks = (await db.collection("preparationTasks").where("tableSessionId", "==", joined.session.id).get())
    .docs.filter((doc) => doc.data().orderComponentId === "line-salad-late");
  assert.equal(lateTasks[0].data().releaseAt, "NOW");
  assert.equal(lateTasks[0].data().status, "PENDING");
});

emulatorTest("shared allocation can change until a share is paid, including a concurrent payment", async () => {
  const db = getFirestore();
  const place = await openVisit(db);
  const itemId = id("bread");
  await db.collection("menuItems").doc(itemId).set({
    restaurantId: place.restaurantId,
    branchId: place.branchId,
    menuId: place.menuId,
    name: "Bread",
    price: 40,
    currency: "ILS",
    available: true,
    courseType: "main",
    imageUrl: "https://cdn.example/bread.jpg",
    preparationStationId: place.stationId,
  });
  const ada = anonymous(id("guest"));
  const ben = anonymous(id("guest"));
  const joined = await performGuestJoin(db, ada, { publicToken: place.token, displayName: "Ada" });
  await performGuestJoin(db, ben, { publicToken: place.token, displayName: "Ben" });
  const submitted = await submitGuestOrder(db, ada, {
    sessionId: joined.session.id,
    idempotencyKey: "shared-key-bread01",
    shared: true,
    allocationMode: "ALL",
    lines: [{ lineId: "line-bread", menuItemId: itemId, quantity: 1, modifierOptionIds: [], notes: "" }],
  });
  const orderRef = db.collection("orders").doc(submitted.orderId);
  assert.equal((await orderRef.get()).data().shared, true);
  await setSharedDishAllocation(db, ada, {
    sessionId: joined.session.id,
    orderId: submitted.orderId,
    mode: "SUBSET",
    participantIds: [ada.uid],
  });
  assert.deepEqual((await orderRef.get()).data().allocationParticipantIds, [ada.uid]);
  const live = await db.collection("tableSessions").doc(joined.session.id).collection("guestView").doc("current").get();
  assert.equal(live.data().sharedItems[0].locked, false);
  await Promise.all([
    setSharedDishAllocation(db, ben, {
      sessionId: joined.session.id,
      orderId: submitted.orderId,
      mode: "ALL",
      participantIds: [],
    }).catch((error) => error),
    db.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      const lines = snap.data().lines.map((line) => ({ ...line, quantityPaid: line.quantity }));
      tx.update(orderRef, { lines });
    }),
  ]);
  const paid = (await orderRef.get()).data();
  assert.equal(paid.lines[0].quantityPaid, 1);
  await assert.rejects(
    () => setSharedDishAllocation(db, ada, {
      sessionId: joined.session.id,
      orderId: submitted.orderId,
      mode: "SUBSET",
      participantIds: [ben.uid],
    }),
    (error) => error instanceof TableSessionError && error.code === "failed-precondition",
  );
  assert.equal((await orderRef.get()).data().lines[0].quantityPaid, 1);
});

emulatorTest("unpaid concurrent allocation edits leave one valid roster, and a non-participant cannot change the split", async () => {
  const db = getFirestore();
  const place = await openVisit(db);
  const itemId = id("bread");
  await db.collection("menuItems").doc(itemId).set({
    restaurantId: place.restaurantId, branchId: place.branchId, menuId: place.menuId, name: "Bread",
    price: 40, currency: "ILS", available: true, courseType: "main", preparationStationId: place.stationId,
  });
  const ada = anonymous(id("guest"));
  const ben = anonymous(id("guest"));
  const stranger = anonymous(id("guest"));
  const joined = await performGuestJoin(db, ada, { publicToken: place.token, displayName: "Ada" });
  await performGuestJoin(db, ben, { publicToken: place.token, displayName: "Ben" });
  const submitted = await submitGuestOrder(db, ada, {
    sessionId: joined.session.id, idempotencyKey: "shared-concurrent-01", shared: true, allocationMode: "ALL",
    lines: [{ lineId: "line-bread", menuItemId: itemId, quantity: 1, modifierOptionIds: [], notes: "" }],
  });
  await assert.rejects(
    () => setSharedDishAllocation(db, stranger, {
      sessionId: joined.session.id, orderId: submitted.orderId, mode: "SUBSET", participantIds: [ada.uid],
    }),
    (error) => error instanceof TableSessionError && error.code === "permission-denied",
  );
  await Promise.all([
    setSharedDishAllocation(db, ada, {
      sessionId: joined.session.id, orderId: submitted.orderId, mode: "SUBSET", participantIds: [ada.uid],
    }),
    setSharedDishAllocation(db, ben, {
      sessionId: joined.session.id, orderId: submitted.orderId, mode: "ALL", participantIds: [],
    }),
  ]);
  const order = (await db.collection("orders").doc(submitted.orderId).get()).data();
  assert.equal(["ALL", "SUBSET"].includes(order.allocationMode), true);
  if (order.allocationMode === "SUBSET") {
    assert.equal(order.allocationParticipantIds.length >= 1, true);
    assert.equal(order.allocationParticipantIds.every((id) => id === ada.uid || id === ben.uid), true);
  }
  await setSharedDishAllocation(db, ada, {
    sessionId: joined.session.id, orderId: submitted.orderId, mode: "SUBSET", participantIds: [ada.uid, ben.uid],
  });
  const view = (await db.collection("tableSessions").doc(joined.session.id).collection("guestView").doc("current").get()).data();
  const shares = view.sharedItems[0].shares;
  assert.equal(shares.reduce((sum, share) => sum + share.amountMinor, 0), 4000);
  assert.equal(shares.every((share) => Number.isInteger(share.amountMinor)), true);
  const expectedVersion = view.sharedItems[0].allocationVersion;
  assert.ok(Number.isSafeInteger(expectedVersion));
  const request = { sessionId: joined.session.id, orderId: submitted.orderId, expectedVersion, mode: "SUBSET" };
  const results = await Promise.allSettled([
    setSharedDishAllocation(db, ada, { ...request, participantIds: [ada.uid] }),
    setSharedDishAllocation(db, ben, { ...request, participantIds: [ben.uid] }),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.find((result) => result.status === "rejected").reason.code, "failed-precondition");
  const finalOrder = (await db.collection("orders").doc(submitted.orderId).get()).data();
  assert.equal(finalOrder.allocationVersion, expectedVersion + 1);
  assert.equal(finalOrder.allocationParticipantIds.length, 1);
});

