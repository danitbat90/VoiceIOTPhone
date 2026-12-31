import assert from "node:assert/strict";
import test from "node:test";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomBytes } from "node:crypto";
import { closeTableSession } from "./phoneFloor.js";
import { resolveGuestTableScope } from "./guestExperience.js";
import {
  parseFloorPlanRequest,
  performAddWaitlistEntry,
  performClearTable,
  performGetSeatingBoard,
  performRemoveWaitlistEntry,
  performSaveFloorPlan,
  performSeatWaitlistParty,
  performUpdateGuestLimit,
  setSeatWaitlistAfterSessionWriteForTests,
  visualStatus,
} from "./seating.js";
import {
  generateTableEntryToken,
  performGuestJoin,
  performGuestTablePreview,
  performIssueTableEntryToken,
  performOpenTableSession,
  TableSessionError,
} from "./tableSession.js";

const EMULATOR = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (EMULATOR && getApps().length === 0) {
  initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-voice-iot-waiter" });
}

function emulatorDb() {
  if (!EMULATOR) throw new Error("Firestore emulator is required.");
  return getFirestore();
}

function emulatorTest(name, fn) {
  test(name, { skip: EMULATOR ? false : "FIRESTORE_EMULATOR_HOST is not set" }, fn);
}

function id(prefix) {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

function anonymous(uid) {
  return { uid, token: { firebase: { sign_in_provider: "anonymous" } } };
}

async function assertRejects(promise, code) {
  await assert.rejects(promise, (error) => error instanceof TableSessionError && error.code === code);
}

async function seed(db, place) {
  await db.collection("restaurants").doc(place.restaurantId).set({ name: "Harbor", active: true, currency: "ILS" });
  await db.collection("branches").doc(place.branchId).set({
    restaurantId: place.restaurantId, name: "Port", active: true, orderingEnabled: true,
  });
  await db.collection("tables").doc(place.tableId).set({
    restaurantId: place.restaurantId,
    branchId: place.branchId,
    label: place.label ?? "4",
    active: place.active !== false,
    area: place.area ?? null,
    posX: place.posX ?? null,
    posY: place.posY ?? null,
    publicToken: place.publicToken ?? null,
    publicTokenState: place.publicToken ? "ACTIVE" : null,
    activeTableSessionId: null,
  });
}

async function staff(db, uid, profile) {
  await db.collection("users").doc(uid).set({
    active: true, restaurantIds: [], restaurantId: null, branchId: null, ...profile,
  });
}

async function station(db, uid, { restaurantId, branchId }, mode = "HOSTESS") {
  await db.collection("stationDevices").doc(uid).set({ active: true, restaurantId, branchId, mode });
}

function place(overrides = {}) {
  return {
    restaurantId: id("restaurant"),
    branchId: id("branch"),
    tableId: id("table"),
    publicToken: generateTableEntryToken(),
    label: "4",
    ...overrides,
  };
}

test("floor states distinguish free, seated, paying, needs clearing and needs attention", () => {
  assert.equal(visualStatus({ seatingStatus: "FREE" }, null, false), "FREE");
  assert.equal(visualStatus({}, { status: "OPEN", outstandingMinor: 0, paidMinor: 0, reservedMinor: 0 }, false), "SEATED");
  assert.equal(visualStatus({}, { status: "OPEN", outstandingMinor: 800, paidMinor: 100, reservedMinor: 0 }, false), "PAYING");
  assert.equal(visualStatus({}, { status: "OPEN", outstandingMinor: 800, paidMinor: 0, reservedMinor: 800 }, false), "PAYING");
  assert.equal(visualStatus({ seatingStatus: "NEEDS_CLEARING" }, null, false), "NEEDS_CLEARING");
  assert.equal(visualStatus({}, { status: "OPEN", outstandingMinor: 0, paidMinor: 0, reservedMinor: 0 }, true), "NEEDS_ATTENTION");
});

test("floor plan parser rejects invalid coordinates and fields that are not layout", () => {
  const rejects = (data) => assert.throws(
    () => parseFloorPlanRequest(data),
    (error) => error instanceof TableSessionError && error.code === "invalid-argument",
  );
  rejects({ branchId: "branch-a", tables: [{ tableId: "table-a", area: "INSIDE", posX: 140, posY: 10 }] });
  rejects({ branchId: "branch-a", tables: [{ tableId: "table-a", area: "INSIDE", posX: -1, posY: 10 }] });
  rejects({ branchId: "branch-a", tables: [{ tableId: "table-a", area: "INSIDE", posX: Number.NaN, posY: 10 }] });
  rejects({ branchId: "branch-a", tables: [{ tableId: "table-a", area: "INSIDE", posX: "10", posY: 10 }] });
  rejects({ branchId: "branch-a", tables: [{ tableId: "table-a", area: "ROOF", posX: 10, posY: 10 }] });
  rejects({ branchId: "branch-a", tables: [{ tableId: "table-a", area: "INSIDE", posX: 10, posY: null }] });
  rejects({ branchId: "branch-a", tables: [{ tableId: "table-a", area: null, posX: 10, posY: 10 }] });
  rejects({ branchId: "branch-a", tables: [{ tableId: "table-a", area: "INSIDE", posX: 10, posY: 10, publicToken: "abc" }] });
  rejects({ branchId: "branch-a", tables: [{ tableId: "table-a", area: "INSIDE", posX: 10, posY: 10, seatingStatus: "FREE" }] });
  const parsed = parseFloorPlanRequest({
    branchId: "branch-a",
    role: "PLATFORM_ADMIN",
    restaurantId: "ignored-restaurant",
    tables: [
      { tableId: "table-b", area: "INSIDE", posX: null, posY: null },
      { tableId: "table-a", area: "PATIO", posX: 0, posY: 100 },
    ],
  });
  assert.deepEqual(parsed, {
    branchId: "branch-a",
    tables: [
      { tableId: "table-b", area: "INSIDE", posX: null, posY: null },
      { tableId: "table-a", area: "PATIO", posX: 0, posY: 100 },
    ],
  });
});

test("named custom floor areas are preserved and malformed names rejected", () => {
  const request = (area) => ({ branchId: "branch-a", tables: [{ tableId: "table-a", area, posX: 20, posY: 40 }] });
  assert.deepEqual(parseFloorPlanRequest(request("CUSTOM:Rooftop")).tables[0], request("CUSTOM:Rooftop").tables[0]);
  assert.deepEqual(parseFloorPlanRequest(request("CUSTOM:מרפסת")).tables[0], request("CUSTOM:מרפסת").tables[0]);
  for (const area of ["CUSTOM:", "CUSTOM: ", "CUSTOM: leading", "CUSTOM:trailing ", "CUSTOM:" + "x".repeat(41)]) {
    assert.throws(() => parseFloorPlanRequest(request(area)), (error) => error.code === "invalid-argument");
  }
});

emulatorTest("only a real in-scope hostess device can seat guests among workers", async () => {
  const db = emulatorDb();
  const row = place();
  const other = place();
  await seed(db, row);
  await seed(db, other);
  const hostess = id("hostess");
  const waiter = id("waiter");
  const kitchen = id("kitchen");
  const outsider = id("hostess");
  await station(db, hostess, row);
  await staff(db, waiter, { role: "WAITER", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, kitchen, { role: "KITCHEN_EMPLOYEE", restaurantId: row.restaurantId, branchId: row.branchId });
  await station(db, outsider, other);

  await assertRejects(performOpenTableSession(db, kitchen, { tableId: row.tableId, guestLimit: 2 }), "permission-denied");
  await assertRejects(performOpenTableSession(db, outsider, { tableId: row.tableId, guestLimit: 2 }), "permission-denied");
  await assertRejects(performOpenTableSession(db, hostess, { tableId: row.tableId }), "invalid-argument");

  const opened = await performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 4, role: "PLATFORM_ADMIN" });
  assert.equal(opened.sessionCreated, true);
  assert.equal(opened.guestLimit, 4);
  const session = (await db.collection("tableSessions").doc(opened.sessionId).get()).data();
  assert.equal(session.guestLimit, 4);
  assert.equal(session.seatedGuestCount, 4);
  assert.equal(session.status, "OPEN");
  const waiterTable = place({ restaurantId: row.restaurantId, branchId: row.branchId, label: "9" });
  await seed(db, waiterTable);
  const legacy = id("legacy");
  await staff(db, legacy, { role: "HOSTESS", mode: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
  await db.collection("stationDevices").doc(hostess).update({ active: false });
  for (const uid of [waiter, legacy, kitchen, hostess]) {
    await assertRejects(performOpenTableSession(db, uid, { tableId: waiterTable.tableId, guestLimit: 2 }), "permission-denied");
    await assertRejects(performGetSeatingBoard(db, uid, row), "permission-denied");
    await assertRejects(performUpdateGuestLimit(db, uid, { tableId: row.tableId, guestLimit: 3 }), "permission-denied");
    await assertRejects(performAddWaitlistEntry(db, uid, { ...row, guestName: "Lia", partySize: 2 }), "permission-denied");
  }
  assert.equal(await openCount(db, waiterTable.tableId), 0);
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().publicToken, row.publicToken);
});

emulatorTest("guest limit counts people, blocks overflow, and allows the same guest back in", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const hostess = id("hostess");
  const manager = id("manager");
  await station(db, hostess, row);
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  const opened = await performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 2 });
  const first = id("guest");
  const second = id("guest");
  const third = id("guest");
  const joined = await performGuestJoin(db, anonymous(first), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal(joined.participantCreated, true);
  const again = await performGuestJoin(db, anonymous(first), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal(again.participantCreated, false);
  assert.equal(again.session.id, opened.sessionId);
  await performGuestJoin(db, anonymous(second), { displayName: "Guest", publicToken: row.publicToken });
  await assertRejects(performGuestJoin(db, anonymous(third), { displayName: "Guest", publicToken: row.publicToken }), "resource-exhausted");
  const people = await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get();
  assert.equal(people.size, 2);
  assert.equal(people.docs.some((doc) => doc.id === first), true);

  const increased = await performUpdateGuestLimit(db, manager, { tableId: row.tableId, guestLimit: 4 });
  assert.equal(increased.guestLimit, 4);
  const decreased = await performUpdateGuestLimit(db, hostess, { tableId: row.tableId, guestLimit: 2 });
  assert.equal(decreased.guestLimit, 2);
  assert.equal(decreased.participantCount, 2);
  await assertRejects(performUpdateGuestLimit(db, hostess, { tableId: row.tableId, guestLimit: 1 }), "failed-precondition");
  await performUpdateGuestLimit(db, manager, { tableId: row.tableId, guestLimit: 3 });
  await performGuestJoin(db, anonymous(third), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal((await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get()).size, 3);
  assert.equal((await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get()).size, 3);

  const kitchen = id("kitchen");
  await staff(db, kitchen, { role: "KITCHEN_EMPLOYEE", restaurantId: row.restaurantId, branchId: row.branchId });
  await assertRejects(performUpdateGuestLimit(db, kitchen, { tableId: row.tableId, guestLimit: 4 }), "permission-denied");
  const other = id("manager");
  await staff(db, other, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: id("branch") });
  await assertRejects(performUpdateGuestLimit(db, other, { tableId: row.tableId, guestLimit: 4 }), "permission-denied");
});

emulatorTest("concurrent joins cannot exceed the guest limit", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const manager = id("manager");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  const opened = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 2 });
  const guests = [1, 2, 3, 4, 5, 6].map((n) => `${row.tableId}-${n}`);
  const results = await Promise.allSettled(guests.map((uid) => performGuestJoin(db, anonymous(uid), { displayName: "Guest", publicToken: row.publicToken })));
  const fulfilled = results.filter((result) => result.status === "fulfilled");
  assert.equal(fulfilled.length, 2);
  assert.equal(results.filter((result) => result.status === "rejected" && result.reason.code === "resource-exhausted").length, 4);
  const people = await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get();
  assert.equal(people.size, 2);
});

emulatorTest("a closed session rejects new guests and guest limit changes, without touching the QR", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const manager = id("manager");
  const hostess = id("hostess");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  await station(db, hostess, row);
  const owner = id("owner");
  await staff(db, owner, { role: "RESTAURANT_OWNER", restaurantIds: [row.restaurantId] });
  const issued = await performIssueTableEntryToken(db, owner, { tableId: row.tableId, action: "issue" });
  assert.equal((await performGetSeatingBoard(db, owner, row)).tables[0].publicToken, issued.publicToken);
  assert.equal((await performGetSeatingBoard(db, manager, row)).tables[0].publicToken, null);
  assert.equal((await performGetSeatingBoard(db, hostess, row)).tables[0].publicToken, null);
  const opened = await performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 2 });
  await performGuestJoin(db, anonymous(id("guest")), { displayName: "Guest", publicToken: issued.publicToken });
  const closed = await closeTableSession(db, manager, { sessionId: opened.sessionId, mode: "NORMAL" });
  assert.equal(closed.status, "CLOSED");
  const table = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(table.publicToken, issued.publicToken);
  assert.equal(table.publicTokenState, "ACTIVE");
  assert.equal(table.activeTableSessionId, null);
  assert.equal(table.seatingStatus, "NEEDS_CLEARING");
  const session = (await db.collection("tableSessions").doc(opened.sessionId).get()).data();
  assert.equal(session.status, "CLOSED");
  await assertRejects(performGuestJoin(db, anonymous(id("guest")), { displayName: "Guest", publicToken: issued.publicToken }), "failed-precondition");
  await assertRejects(performUpdateGuestLimit(db, hostess, { tableId: row.tableId, guestLimit: 3 }), "failed-precondition");
  await assertRejects(performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 2 }), "failed-precondition");

  await assertRejects(performClearTable(db, hostess, { tableId: row.tableId }), "invalid-argument");
  assert.equal((await performGetSeatingBoard(db, hostess, row)).tables[0].clearingSessionId, opened.sessionId);
  const cleared = await performClearTable(db, hostess, { tableId: row.tableId, clearingSessionId: opened.sessionId });
  assert.equal(cleared.seatingStatus, "FREE");
  const afterClear = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(afterClear.publicToken, issued.publicToken);
  assert.equal(afterClear.publicTokenState, "ACTIVE");
  assert.equal(afterClear.seatingStatus, "FREE");
  assert.equal((await db.collection("tableSessions").doc(opened.sessionId).get()).data().status, "CLOSED");

  const replaced = await performIssueTableEntryToken(db, owner, { tableId: row.tableId, action: "issue" });
  assert.notEqual(replaced.publicToken, issued.publicToken);
  await performIssueTableEntryToken(db, owner, { tableId: row.tableId, action: "disable" });
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().publicTokenState, "DISABLED");
  await performIssueTableEntryToken(db, owner, { tableId: row.tableId, action: "enable" });
  await performIssueTableEntryToken(db, owner, { tableId: row.tableId, action: "revoke" });
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().publicTokenState, "REVOKED");
  await assertRejects(performIssueTableEntryToken(db, hostess, { tableId: row.tableId, action: "issue" }), "permission-denied");
});

emulatorTest("clearing does not settle an unpaid balance", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const manager = id("manager");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  const opened = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 2 });
  await db.collection("tableSessions").doc(opened.sessionId).update({ outstandingMinor: 1800 });
  await assertRejects(closeTableSession(db, manager, { sessionId: opened.sessionId, mode: "EXCEPTIONAL", reason: "guest left" }), "failed-precondition");
  // A visit left behind by the retired exceptional closure.
  await db.collection("tableSessions").doc(opened.sessionId).update({
    status: "CLOSED", closureType: "EXCEPTIONAL", exceptionalReason: "guest left", closedByUid: manager, outstandingAtCloseMinor: 1800,
  });
  await db.collection("tables").doc(row.tableId).update({
    seatingStatus: "NEEDS_CLEARING", clearingSessionId: opened.sessionId, clearingOutstandingMinor: 1800, activeTableSessionId: null,
  });
  const input = { tableId: row.tableId, clearingSessionId: opened.sessionId };
  await assertRejects(performClearTable(db, manager, input), "failed-precondition");
  const still = (await db.collection("tableSessions").doc(opened.sessionId).get()).data();
  assert.equal(still.outstandingAtCloseMinor, 1800);
  assert.equal(still.status, "CLOSED");
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().seatingStatus, "NEEDS_CLEARING");
  await assertRejects(performClearTable(db, manager, { ...input, acknowledgeUnpaid: true }), "failed-precondition");
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().seatingStatus, "NEEDS_CLEARING");
  assert.equal((await db.collection("tableSessions").doc(opened.sessionId).get()).data().outstandingAtCloseMinor, 1800);
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().publicToken, row.publicToken);
});

emulatorTest("manager correction after turnover is scoped, historical and idempotent", async () => {
  const db = emulatorDb(), row = place();
  await seed(db, row);
  const { tableId, restaurantId, branchId } = row;
  const manager = id("manager"), runner = id("runner"), other = id("other");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId, branchId });
  await staff(db, other, { role: "SHIFT_MANAGER", restaurantId, branchId: id("otherBranch") });
  await station(db, runner, row, "RUNNERS");
  const first = await performOpenTableSession(db, manager, { tableId, guestLimit: 2 });
  await closeTableSession(db, manager, { sessionId: first.sessionId, mode: "NORMAL" });
  const input = { tableId, clearingSessionId: first.sessionId };
  const cleared = await performClearTable(db, runner, input);
  const current = await performOpenTableSession(db, manager, { tableId, guestLimit: 4 });
  const active = db.collection("tableSessions").doc(current.sessionId);
  const before = (await active.get()).data();
  const board = await performGetSeatingBoard(db, manager, row);
  assert.equal(board.tables[0].previousClearing.eventId, cleared.undoId);
  const correction = { currentSessionId: current.sessionId, eventId: cleared.undoId, reason: "Wrong table" };
  const correct = (uid, patch = {}) => performClearTable(db, uid, { ...input, correction: { ...correction, ...patch } });
  await assertRejects(correct(runner), "permission-denied");
  await assertRejects(correct(other), "permission-denied");
  await assertRejects(correct(manager, { reason: " " }), "invalid-argument");
  await assertRejects(correct(manager, { currentSessionId: first.sessionId }), "failed-precondition");
  await assertRejects(performClearTable(db, runner, { ...input, undoId: cleared.undoId }), "failed-precondition");
  await Promise.all([correct(manager), correct(manager)]);
  assert.deepEqual((await active.get()).data(), before);
  const previous = (await db.collection("tableSessions").doc(first.sessionId).get()).data();
  assert.equal(previous.status, "CLOSED");
  assert.equal(previous.clearingCorrection.actorId, manager);
  assert.equal((await performGetSeatingBoard(db, manager, row)).tables[0].previousClearing, undefined);
  const events = (await db.collection("auditLogs").where("sessionId", "==", first.sessionId).get()).docs
    .map(doc => doc.data()).filter(event => event.action === "TABLE_CLEARING_CORRECTED");
  assert.equal(events.length, 1);
  assert.equal(events[0].reason, correction.reason);
});

emulatorTest("runner clearing checks the exact visit, live orders, payment locks and stale retries", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const { tableId, restaurantId, branchId } = row;
  const manager = id("manager");
  const runner = id("runner");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId, branchId });
  await station(db, runner, row, "RUNNERS");
  async function close() {
    const { sessionId } = await performOpenTableSession(db, manager, { tableId, guestLimit: 2 });
    await closeTableSession(db, manager, { sessionId, mode: "NORMAL" });
    return { tableId, clearingSessionId: sessionId };
  }
  const first = await close();
  const board = await performGetSeatingBoard(db, runner, row);
  assert.equal(board.tables[0].clearingSessionId, first.clearingSessionId);
  assert.equal(board.tables[0].publicToken, undefined);
  const cleared = await performClearTable(db, runner, first);
  const undo = { ...first, undoId: cleared.undoId };
  assert.ok(undo.undoId);
  assert.equal((await performGetSeatingBoard(db, runner, row)).cleared[0].undoId, undo.undoId);
  assert.equal((await performClearTable(db, runner, undo)).seatingStatus, "NEEDS_CLEARING");
  assert.equal((await performClearTable(db, runner, undo)).seatingStatus, "NEEDS_CLEARING");
  const again = await performClearTable(db, runner, first);
  await assertRejects(performClearTable(db, runner, undo), "failed-precondition");
  const next = await close();
  await assertRejects(performClearTable(db, runner, { ...first, undoId: again.undoId }), "failed-precondition");
  await assertRejects(performClearTable(db, runner, first), "failed-precondition");
  for (const [name, status] of [["orders", "SUBMITTED"], ["orders", "SERVED"], ["preparationTasks", "HELD"],
    ["paymentIntents", "OPEN"], ["itemPaymentAccounts", "RESERVED"]]) {
    const ref = await db.collection(name).add({ tableId, restaurantId, branchId, tableSessionId: next.clearingSessionId,
      status, lines: [{ quantity: 1, unitPriceMinor: status === "SERVED" ? 900 : 0 }] });
    await assertRejects(performClearTable(db, runner, next), "failed-precondition");
    await ref.delete();
  }
  const visit = db.collection("tableSessions").doc(next.clearingSessionId);
  await visit.update({ branchId: id("other") });
  await assertRejects(performClearTable(db, runner, next), "failed-precondition");
  await visit.update({ branchId });
  await db.collection("stationDevices").doc(runner).update({ active: false });
  await assertRejects(performClearTable(db, runner, next), "permission-denied");
  await performClearTable(db, manager, next);
  assert.equal((await db.collection("tables").doc(tableId).get()).data().clearingSessionId, null);
  assert.equal((await visit.get()).data().status, "CLOSED");
});

emulatorTest("hostess move carries guest access, bill, locks, drafts and live tickets, not physical QR or history", async () => {
  const db = emulatorDb();
  const from = place();
  const { restaurantId, branchId, tableId } = from;
  const to = place({ restaurantId, branchId, label: "8" });
  await seed(db, from);
  await seed(db, to);
  const host = id("host");
  await station(db, host, from);
  const { sessionId } = await performOpenTableSession(db, host, { tableId, guestLimit: 3 });
  const guest = anonymous(id("guest"));
  await performGuestJoin(db, guest, { publicToken: from.publicToken, displayName: "Lia" });
  const visit = db.collection("tableSessions").doc(sessionId);
  const bill = { grossTotalMinor: 2500, paidMinor: 500, reservedMinor: 1000, outstandingMinor: 2000 };
  await visit.update(bill);
  const scope = { restaurantId, branchId, tableId, tableLabel: from.label, tableSessionId: sessionId };
  const live = await Promise.all([
    ["orders", "SUBMITTED"], ["orderDrafts", "DRAFT"], ["draftCarts", "DRAFT"],
    ["preparationTasks", "PENDING"], ["preparationTasks", "READY"], ["preparationTasks", "IN_PROGRESS"],
    ["itemPaymentAccounts", "RESERVED"], ["paymentIntents", "OPEN"],
  ].map(([name, status]) => db.collection(name).add({ ...scope, status })));
  const history = await Promise.all([
    db.collection("payments").add({ ...scope, billAmountMinor: 500 }),
    db.collection("preparationTasks").add({ ...scope, status: "SERVED" }),
    visit.collection("serviceRequests").add({ ...scope, status: "PENDING" }),
    visit.collection("guestMenuThreads").add({ ...scope, messages: ["hello"] }),
  ]);
  const before = await Promise.all(history.map(async (ref) => (await ref.get()).data()));
  const input = { action: "MOVE_TABLE", sessionId, fromTableId: tableId, toTableId: to.tableId };
  await performSeatWaitlistParty(db, host, input);
  const moved = (await visit.get()).data();
  for (const [key, value] of Object.entries(bill)) assert.equal(moved[key], value);
  for (const ref of [visit, ...live]) {
    const data = (await ref.get()).data();
    assert.equal(data.tableId, to.tableId);
    assert.equal(data.tableLabel, to.label);
    assert.equal(data.movedFromTableId, tableId);
    assert.equal(data.movedFromTableLabel, from.label);
  }
  assert.deepEqual(await Promise.all(history.map(async (ref) => (await ref.get()).data())), before);
  assert.equal((await resolveGuestTableScope(db, guest, { sessionId })).table.id, to.tableId);
  assert.equal((await performGuestJoin(db, guest, { displayName: "Guest", publicToken: to.publicToken })).participantCreated, false);
  await assertRejects(performGuestJoin(db, guest, { displayName: "Guest", publicToken: from.publicToken }), "failed-precondition");
  const board = await performGetSeatingBoard(db, host, from);
  assert.equal(board.tables.find((t) => t.id === tableId).seatingStatus, "FREE");
  assert.equal(board.tables.find((t) => t.id === to.tableId).session.sessionId, sessionId);
  assert.equal((await db.collection("auditLogs").where("sessionId", "==", sessionId).get()).docs
    .filter((doc) => doc.data().action === "TABLE_MOVED" && doc.data().actorId === host).length, 1);
});

emulatorTest("move rejects unauthorized, occupied, undersized and foreign targets; concurrent moves have one winner", async () => {
  const db = emulatorDb();
  const from = place();
  const { restaurantId, branchId, tableId } = from;
  const a = place({ restaurantId, branchId });
  const b = place({ restaurantId, branchId });
  const busy = place({ restaurantId, branchId });
  const away = place({ restaurantId });
  for (const row of [from, a, b, busy, away]) await seed(db, row);
  const host = id("host");
  const runner = id("runner");
  const legacy = id("legacy");
  await station(db, host, from);
  await station(db, runner, from, "RUNNERS");
  await staff(db, legacy, { role: "HOSTESS", restaurantId, branchId });
  const { sessionId } = await performOpenTableSession(db, host, { tableId, guestLimit: 3 });
  await performOpenTableSession(db, host, { tableId: busy.tableId, guestLimit: 2 });
  const move = (target, uid = host) => performSeatWaitlistParty(db, uid, {
    action: "MOVE_TABLE", sessionId, fromTableId: tableId, toTableId: target.tableId,
  });
  await assertRejects(move(a, runner), "permission-denied");
  await assertRejects(move(a, legacy), "permission-denied");
  await assertRejects(move(away), "permission-denied");
  await assertRejects(move(busy), "failed-precondition");
  const dest = db.collection("tables").doc(a.tableId);
  await dest.update({ seats: 2 });
  await assertRejects(move(a), "failed-precondition");
  await dest.update({ seats: 4, seatingStatus: "NEEDS_CLEARING" });
  await assertRejects(move(a), "failed-precondition");
  await dest.update({ seatingStatus: "FREE" });
  assert.equal(await openCount(db, tableId), 1);
  const results = await Promise.allSettled([move(a), move(b)]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.find((result) => result.status === "rejected").reason.code, "failed-precondition");
  const pointers = await db.collection("tables").where("activeTableSessionId", "==", sessionId).get();
  assert.equal(pointers.size, 1);
  assert.equal(pointers.docs[0].id, (await db.collection("tableSessions").doc(sessionId).get()).data().tableId);
  assert.equal(await openCount(db, tableId), 0);
});

emulatorTest("a failed seating keeps the waitlist entry", async () => {
  const db = emulatorDb();
  const row = place({ active: false, label: "2" });
  const free = place({ restaurantId: row.restaurantId, branchId: row.branchId, label: "8" });
  await seed(db, row);
  await seed(db, free);
  const hostess = id("hostess");
  const waiter = id("waiter");
  await station(db, hostess, row);
  await staff(db, waiter, { role: "WAITER", restaurantId: row.restaurantId, branchId: row.branchId });
  await assertRejects(performAddWaitlistEntry(db, waiter, {
    restaurantId: row.restaurantId, branchId: row.branchId, guestName: "Noa", partySize: 4,
  }), "permission-denied");
  const added = await performAddWaitlistEntry(db, hostess, {
    restaurantId: row.restaurantId,
    branchId: row.branchId,
    guestName: "Noa Levi",
    partySize: 4,
    phone: "050-0000000",
    notes: "patio, high chair",
  });
  await assertRejects(performSeatWaitlistParty(db, hostess, { entryId: added.entryId, tableId: row.tableId }), "failed-precondition");
  const kept = await db.collection("waitlistEntries").doc(added.entryId).get();
  assert.equal(kept.exists, true);
  assert.equal(kept.data().status, "WAITING");
  assert.equal(kept.data().guestName, "Noa Levi");

  const seated = await performSeatWaitlistParty(db, hostess, { entryId: added.entryId, tableId: free.tableId });
  assert.equal(seated.guestLimit, 4);
  assert.equal((await db.collection("waitlistEntries").doc(added.entryId).get()).exists, false);
  assert.equal((await db.collection("tableSessions").doc(seated.sessionId).get()).data().guestLimit, 4);
  const board = await performGetSeatingBoard(db, hostess, { restaurantId: row.restaurantId, branchId: row.branchId });
  assert.equal(board.canManageWaitlist, true);
  assert.equal(board.waitlist.length, 0);
  const seatedTable = board.tables.find((table) => table.id === free.tableId);
  assert.equal(seatedTable.seatingStatus, "SEATED");
  assert.equal(seatedTable.session.guestLimit, 4);
  await assertRejects(performGetSeatingBoard(db, waiter, row), "permission-denied");
  const manager = id("manager");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  const managerBoard = await performGetSeatingBoard(db, manager, row);
  assert.equal(managerBoard.canManageWaitlist, false);
  assert.equal(managerBoard.waitlist.length, 0);
  assert.equal(managerBoard.tables.every((table) => table.publicToken == null), true);

  const extra = await performAddWaitlistEntry(db, hostess, {
    restaurantId: row.restaurantId, branchId: row.branchId, guestName: "Adam", partySize: 2,
  });
  await performRemoveWaitlistEntry(db, hostess, { entryId: extra.entryId });
  assert.equal((await db.collection("waitlistEntries").doc(extra.entryId).get()).exists, false);
});

emulatorTest("concurrent guest-limit updates and joins cannot pass the limit", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const manager = id("manager");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  const opened = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 4 });
  const joins = [1, 2, 3, 4, 5, 6].map((n) => performGuestJoin(db, anonymous(`${row.tableId}-${n}`), { displayName: "Guest", publicToken: row.publicToken }));
  const drop = performUpdateGuestLimit(db, manager, { tableId: row.tableId, guestLimit: 1 });
  const results = await Promise.allSettled([...joins, drop]);
  const created = results.slice(0, joins.length).filter((result) => result.status === "fulfilled" && result.value.participantCreated).length;
  const people = await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get();
  const session = (await db.collection("tableSessions").doc(opened.sessionId).get()).data();
  assert.equal(session.status, "OPEN");
  assert.equal(people.size, created);
  assert.equal(people.size <= session.guestLimit, true);
  if (results[results.length - 1].status === "fulfilled") {
    assert.equal(results[results.length - 1].value.guestLimit, 1);
    assert.equal(people.size <= 1, true);
  }
  assert.equal((await db.collection("tableSessions").where("tableId", "==", row.tableId).where("status", "==", "OPEN").get()).size, 1);
});

emulatorTest("two hostesses cannot seat the same waitlist entry twice", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const first = id("hostess");
  const second = id("hostess");
  await station(db, first, row);
  await station(db, second, row);
  const added = await performAddWaitlistEntry(db, first, {
    restaurantId: row.restaurantId, branchId: row.branchId, guestName: "Noa", partySize: 2,
  });
  const results = await Promise.allSettled([
    performSeatWaitlistParty(db, first, { entryId: added.entryId, tableId: row.tableId }),
    performSeatWaitlistParty(db, second, { entryId: added.entryId, tableId: row.tableId }),
  ]);
  const seated = results.filter((result) => result.status === "fulfilled" && result.value.sessionCreated === true && result.value.entryRemoved === true);
  const rejected = results.filter((result) => result.status === "rejected");
  assert.equal(seated.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "failed-precondition");
  assert.equal((await db.collection("waitlistEntries").doc(added.entryId).get()).exists, false);
  assert.equal((await db.collection("tableSessions").where("tableId", "==", row.tableId).where("status", "==", "OPEN").get()).size, 1);
  assert.equal((await db.collection("tableSessions").doc(seated[0].value.sessionId).get()).data().guestLimit, 2);
});

emulatorTest("seating onto an open table keeps the waitlist entry and does not open another session", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const hostess = id("hostess");
  await station(db, hostess, row);
  const opened = await performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 3 });
  const added = await performAddWaitlistEntry(db, hostess, {
    restaurantId: row.restaurantId, branchId: row.branchId, guestName: "Adam", partySize: 2,
  });
  const kept = await performSeatWaitlistParty(db, hostess, { entryId: added.entryId, tableId: row.tableId });
  assert.equal(kept.outcome, "TABLE_ALREADY_OPEN");
  assert.equal(kept.sessionCreated, false);
  assert.equal(kept.entryRemoved, false);
  assert.equal(kept.entryRetained, true);
  assert.equal(kept.sessionId, opened.sessionId);
  assert.equal(kept.guestLimit, 3);
  const entry = await db.collection("waitlistEntries").doc(added.entryId).get();
  assert.equal(entry.exists, true);
  assert.equal(entry.data().status, "WAITING");
  await entry.ref.update({ status: "SEATING", claimedBy: "stale-staff" });
  const restored = await performSeatWaitlistParty(db, hostess, { entryId: added.entryId, tableId: row.tableId });
  assert.equal(restored.entryRemoved, false);
  assert.equal(restored.entryRetained, true);
  assert.equal((await entry.ref.get()).data().status, "WAITING");
  assert.equal((await db.collection("tableSessions").where("tableId", "==", row.tableId).where("status", "==", "OPEN").get()).size, 1);
});

emulatorTest("a crash after the session write rolls the waitlist seat back", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const hostess = id("hostess");
  await station(db, hostess, row);
  const added = await performAddWaitlistEntry(db, hostess, {
    restaurantId: row.restaurantId, branchId: row.branchId, guestName: "Lia", partySize: 2,
  });
  setSeatWaitlistAfterSessionWriteForTests(() => {
    throw new Error("crash before delete");
  });
  try {
    await assert.rejects(
      performSeatWaitlistParty(db, hostess, { entryId: added.entryId, tableId: row.tableId }),
      (error) => error instanceof Error && error.message === "crash before delete",
    );
  } finally {
    setSeatWaitlistAfterSessionWriteForTests(null);
  }
  const entry = await db.collection("waitlistEntries").doc(added.entryId).get();
  assert.equal(entry.exists, true);
  assert.equal(entry.data().status, "WAITING");
  assert.equal((await db.collection("tableSessions").where("tableId", "==", row.tableId).where("status", "==", "OPEN").get()).size, 0);
  const seated = await performSeatWaitlistParty(db, hostess, { entryId: added.entryId, tableId: row.tableId });
  assert.equal(seated.sessionCreated, true);
  assert.equal(seated.entryRemoved, true);
  assert.equal((await db.collection("waitlistEntries").doc(added.entryId).get()).exists, false);
  assert.equal((await db.collection("tableSessions").where("tableId", "==", row.tableId).where("status", "==", "OPEN").get()).size, 1);
});

emulatorTest("hostess and waiter cannot exceptionally close a table", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const manager = id("manager");
  const hostess = id("hostess");
  const waiter = id("waiter");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  await station(db, hostess, row);
  await staff(db, waiter, { role: "WAITER", restaurantId: row.restaurantId, branchId: row.branchId });
  const opened = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 2 });
  await assertRejects(closeTableSession(db, hostess, { sessionId: opened.sessionId, mode: "EXCEPTIONAL", reason: "guest left" }), "failed-precondition");
  await assertRejects(closeTableSession(db, waiter, { sessionId: opened.sessionId, mode: "EXCEPTIONAL", reason: "guest left" }), "failed-precondition");
  const session = (await db.collection("tableSessions").doc(opened.sessionId).get()).data();
  assert.equal(session.status, "OPEN");
  assert.equal((await db.collection("tableSessions").where("tableId", "==", row.tableId).where("status", "==", "OPEN").get()).size, 1);
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().publicToken, row.publicToken);
});

async function openCount(db, tableId) {
  const found = await db.collection("tableSessions").where("tableId", "==", tableId).where("status", "==", "OPEN").get();
  return found.size;
}

emulatorTest("pointer repair keeps a clearing balance and does not resolve NEEDS_CLEARING", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const manager = id("manager");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  const opened = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 2 });
  await db.collection("tables").doc(row.tableId).update({
    activeTableSessionId: "stale-pointer",
    seatingStatus: "NEEDS_CLEARING",
    clearingOutstandingMinor: 1800,
  });
  const repaired = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 9 });
  assert.equal(repaired.sessionCreated, false);
  assert.equal(repaired.sessionId, opened.sessionId);
  const table = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(table.activeTableSessionId, opened.sessionId);
  assert.equal(table.seatingStatus, "NEEDS_CLEARING");
  assert.equal(table.clearingOutstandingMinor, 1800);
  assert.equal(table.publicToken, row.publicToken);
  assert.equal(await openCount(db, row.tableId), 1);
  const visit = (await db.collection("tableSessions").doc(opened.sessionId).get()).data();
  assert.equal(visit.guestLimit, 2);
  assert.equal(visit.outstandingMinor, 0);
});

emulatorTest("seating a waitlist party onto another branch is rejected without writes", async () => {
  const db = emulatorDb();
  const home = place({ label: "1" });
  const away = place({ restaurantId: home.restaurantId, label: "9" });
  await seed(db, home);
  await seed(db, away);
  const hostess = id("hostess");
  await station(db, hostess, home);
  const added = await performAddWaitlistEntry(db, hostess, {
    restaurantId: home.restaurantId, branchId: home.branchId, guestName: "Noa", partySize: 3,
  });
  const before = (await db.collection("waitlistEntries").doc(added.entryId).get()).data();
  await assertRejects(performSeatWaitlistParty(db, hostess, { entryId: added.entryId, tableId: away.tableId }), "failed-precondition");
  assert.deepEqual((await db.collection("waitlistEntries").doc(added.entryId).get()).data(), before);
  assert.equal(await openCount(db, away.tableId), 0);
  assert.equal(await openCount(db, home.tableId), 0);
  assert.equal((await db.collection("tables").doc(away.tableId).get()).data().activeTableSessionId, null);
});

emulatorTest("a legacy SEATING entry on a free table can be seated once", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const hostess = id("hostess");
  await station(db, hostess, row);
  const added = await performAddWaitlistEntry(db, hostess, {
    restaurantId: row.restaurantId, branchId: row.branchId, guestName: "Lia", partySize: 4,
  });
  await db.collection("waitlistEntries").doc(added.entryId).update({ status: "SEATING", claimedBy: "stale-staff" });
  const seated = await performSeatWaitlistParty(db, hostess, { entryId: added.entryId, tableId: row.tableId });
  assert.equal(seated.sessionCreated, true);
  assert.equal(seated.entryRemoved, true);
  assert.equal(seated.guestLimit, 4);
  assert.equal((await db.collection("waitlistEntries").doc(added.entryId).get()).exists, false);
  assert.equal(await openCount(db, row.tableId), 1);
  assert.equal((await db.collection("tableSessions").doc(seated.sessionId).get()).data().guestLimit, 4);
  await assertRejects(performSeatWaitlistParty(db, hostess, { entryId: added.entryId, tableId: row.tableId }), "failed-precondition");
  assert.equal(await openCount(db, row.tableId), 1);
});

emulatorTest("owner, shift manager, and kitchen cannot change the waitlist", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const owner = id("owner");
  const manager = id("manager");
  const kitchen = id("kitchen");
  const hostess = id("hostess");
  await staff(db, owner, { role: "RESTAURANT_OWNER", restaurantIds: [row.restaurantId] });
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, kitchen, { role: "KITCHEN_EMPLOYEE", restaurantId: row.restaurantId, branchId: row.branchId });
  await station(db, hostess, row);
  const input = { restaurantId: row.restaurantId, branchId: row.branchId, guestName: "Noa", partySize: 2 };
  await assertRejects(performAddWaitlistEntry(db, owner, input), "permission-denied");
  await assertRejects(performAddWaitlistEntry(db, manager, input), "permission-denied");
  await assertRejects(performAddWaitlistEntry(db, kitchen, input), "permission-denied");
  assert.equal((await db.collection("waitlistEntries").where("branchId", "==", row.branchId).get()).size, 0);
  const added = await performAddWaitlistEntry(db, hostess, input);
  await assertRejects(performRemoveWaitlistEntry(db, owner, { entryId: added.entryId }), "permission-denied");
  await assertRejects(performRemoveWaitlistEntry(db, manager, { entryId: added.entryId }), "permission-denied");
  await assertRejects(performRemoveWaitlistEntry(db, kitchen, { entryId: added.entryId }), "permission-denied");
  await assertRejects(performSeatWaitlistParty(db, owner, { entryId: added.entryId, tableId: row.tableId }), "permission-denied");
  await assertRejects(performSeatWaitlistParty(db, manager, { entryId: added.entryId, tableId: row.tableId }), "permission-denied");
  await assertRejects(performSeatWaitlistParty(db, kitchen, { entryId: added.entryId, tableId: row.tableId }), "permission-denied");
  const entry = await db.collection("waitlistEntries").doc(added.entryId).get();
  assert.equal(entry.exists, true);
  assert.equal(entry.data().status, "WAITING");
  assert.equal(await openCount(db, row.tableId), 0);
});

emulatorTest("the same QR token joins the next visit after clear and open", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const manager = id("manager");
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  const first = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 2 });
  const closed = await closeTableSession(db, manager, { sessionId: first.sessionId, mode: "NORMAL" });
  assert.equal(closed.status, "CLOSED");
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().seatingStatus, "NEEDS_CLEARING");
  const cleared = await performClearTable(db, manager, { tableId: row.tableId, clearingSessionId: first.sessionId });
  assert.equal(cleared.seatingStatus, "FREE");
  const between = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(between.publicToken, row.publicToken);
  assert.equal(between.publicTokenState, "ACTIVE");
  assert.equal(between.activeTableSessionId, null);
  await assertRejects(performGuestJoin(db, anonymous(id("guest")), { displayName: "Guest", publicToken: row.publicToken }), "failed-precondition");
  const next = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 3 });
  assert.equal(next.sessionCreated, true);
  assert.notEqual(next.sessionId, first.sessionId);
  const joined = await performGuestJoin(db, anonymous(id("guest")), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal(joined.session.id, next.sessionId);
  assert.equal(joined.sessionCreated, false);
  assert.equal(joined.participantCreated, true);
  const table = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(table.publicToken, row.publicToken);
  assert.equal(table.publicTokenState, "ACTIVE");
  assert.equal(table.activeTableSessionId, next.sessionId);
  assert.equal(await openCount(db, row.tableId), 1);
  assert.equal((await db.collection("tableSessions").doc(first.sessionId).get()).data().status, "CLOSED");
});

emulatorTest("floor plan saves area and coordinates without changing the visit, token, or balance", async () => {
  const db = emulatorDb();
  const row = place({ area: null, posX: null, posY: null, label: "4" });
  const patio = place({ restaurantId: row.restaurantId, branchId: row.branchId, label: "8", area: "INSIDE", posX: 10, posY: 20 });
  const other = place({ label: "2" });
  await seed(db, row);
  await seed(db, patio);
  await seed(db, other);
  const owner = id("owner");
  const otherOwner = id("owner");
  const manager = id("manager");
  const hostess = id("hostess");
  const waiter = id("waiter");
  const admin = id("admin");
  await staff(db, owner, { role: "RESTAURANT_OWNER", restaurantIds: [row.restaurantId] });
  await staff(db, otherOwner, { role: "RESTAURANT_OWNER", restaurantIds: [other.restaurantId] });
  await staff(db, manager, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  await station(db, hostess, row);
  await staff(db, waiter, { role: "WAITER", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, admin, { role: "PLATFORM_ADMIN" });

  const opened = await performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 4 });
  const guest = id("guest");
  await performGuestJoin(db, anonymous(guest), { displayName: "Guest", publicToken: row.publicToken });
  await db.collection("tableSessions").doc(opened.sessionId).update({
    outstandingMinor: 1800,
    paidMinor: 200,
    grossTotalMinor: 2000,
    guestLimit: 4,
  });
  await db.collection("tables").doc(row.tableId).update({ clearingOutstandingMinor: 1800, seatingStatus: "SEATED" });
  const beforeTable = (await db.collection("tables").doc(row.tableId).get()).data();
  const beforePeople = (await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get()).size;

  const denied = {
    branchId: row.branchId,
    role: "PLATFORM_ADMIN",
    restaurantId: row.restaurantId,
    tables: [{ tableId: row.tableId, area: "INSIDE", posX: 30, posY: 40 }],
  };
  await assertRejects(performSaveFloorPlan(db, hostess, denied), "permission-denied");
  await assertRejects(performSaveFloorPlan(db, waiter, denied), "permission-denied");
  await assertRejects(performSaveFloorPlan(db, manager, denied), "permission-denied");
  await assertRejects(performSaveFloorPlan(db, otherOwner, denied), "permission-denied");
  await assertRejects(performSaveFloorPlan(db, owner, {
    branchId: row.branchId,
    tables: [
      { tableId: row.tableId, area: "INSIDE", posX: 15, posY: 25 },
      { tableId: patio.tableId, area: "PATIO", posX: 140, posY: 10 },
    ],
  }), "invalid-argument");
  await assertRejects(performSaveFloorPlan(db, owner, {
    branchId: row.branchId,
    tables: [
      { tableId: row.tableId, area: "INSIDE", posX: 15, posY: 25 },
      { tableId: other.tableId, area: "INSIDE", posX: 15, posY: 25 },
    ],
  }), "permission-denied");

  const untouched = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(untouched.area, null);
  assert.equal(untouched.posX, null);
  assert.equal(untouched.posY, null);
  assert.equal(untouched.publicToken, beforeTable.publicToken);
  assert.equal(untouched.activeTableSessionId, opened.sessionId);
  const patioUntouched = (await db.collection("tables").doc(patio.tableId).get()).data();
  assert.equal(patioUntouched.area, "INSIDE");
  assert.equal(patioUntouched.posX, 10);
  assert.equal(patioUntouched.posY, 20);

  const assigned = await performSaveFloorPlan(db, owner, {
    branchId: row.branchId,
    role: "WAITER",
    restaurantId: "not-trusted",
    tables: [{ tableId: row.tableId, area: "INSIDE", posX: 15, posY: 25 }],
  });
  assert.equal(assigned.updated, 1);
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().area, "INSIDE");

  const movedArea = await performSaveFloorPlan(db, admin, {
    branchId: row.branchId,
    tables: [{ tableId: patio.tableId, area: "PATIO", posX: 60, posY: 70 }],
  });
  assert.equal(movedArea.updated, 1);
  const onPatio = (await db.collection("tables").doc(patio.tableId).get()).data();
  assert.equal(onPatio.area, "PATIO");
  assert.equal(onPatio.posX, 60);
  assert.equal(onPatio.posY, 70);
  assert.equal(onPatio.publicToken, patio.publicToken);

  await performSaveFloorPlan(db, owner, {
    branchId: row.branchId,
    tables: [{ tableId: row.tableId, area: "PATIO", posX: 33, posY: 44 }],
  });
  const saved = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(saved.area, "PATIO");
  assert.equal(saved.posX, 33);
  assert.equal(saved.posY, 44);
  assert.equal(saved.publicToken, beforeTable.publicToken);
  assert.equal(saved.publicTokenState, beforeTable.publicTokenState);
  assert.equal(saved.activeTableSessionId, beforeTable.activeTableSessionId);
  assert.equal(saved.seatingStatus, "SEATED");
  assert.equal(saved.clearingOutstandingMinor, 1800);
  assert.equal(saved.active, true);
  assert.equal(saved.label, "4");
  const session = (await db.collection("tableSessions").doc(opened.sessionId).get()).data();
  assert.equal(session.guestLimit, 4);
  assert.equal(session.outstandingMinor, 1800);
  assert.equal(session.paidMinor, 200);
  assert.equal(session.grossTotalMinor, 2000);
  assert.equal(session.status, "OPEN");
  const people = await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get();
  assert.equal(people.size, beforePeople);
  assert.equal(people.docs.some((doc) => doc.id === guest), true);
});

async function movedVisitFixture(db) {
  const from = place();
  const { restaurantId, branchId } = from;
  const to = place({ restaurantId, branchId, label: "8" });
  await seed(db, from);
  await seed(db, to);
  const host = id("host");
  await station(db, host, from);
  const table = async (label) => {
    const row = place({ restaurantId, branchId, label });
    await seed(db, row);
    return row;
  };
  const open = async (row) => (await performOpenTableSession(db, host, { tableId: row.tableId, guestLimit: 4 })).sessionId;
  const move = (sessionId, source, target) => performSeatWaitlistParty(db, host, {
    action: "MOVE_TABLE", sessionId, fromTableId: source.tableId, toTableId: target.tableId,
  });
  const preview = (guest, row = from) => performGuestTablePreview(db, guest, { publicToken: row.publicToken });
  const resume = (guest, row = from, extra = {}) => performGuestJoin(db, guest, { publicToken: row.publicToken, resumeMovedVisit: true, ...extra });
  const denied = async (guest, row = from) => {
    const shown = await preview(guest, row);
    assert.equal(shown.movedVisit, undefined);
    assert.equal(shown.tableLabel, row.label);
    await assertRejects(resume(guest, row), "failed-precondition");
    return shown;
  };
  const sessionId = await open(from);
  const guest = anonymous(id("guest-a"));
  await performGuestJoin(db, guest, { publicToken: from.publicToken, displayName: "Lia" });
  await move(sessionId, from, to);
  return { from, to, host, restaurantId, branchId, sessionId, guest, table, open, move, preview, resume, denied,
    visit: db.collection("tableSessions").doc(sessionId) };
}

emulatorTest("IMP-57 a different phone cannot discover or resume a moved visit from the old link", async () => {
  const db = emulatorDb();
  const f = await movedVisitFixture(db);
  await f.visit.update({ grossTotalMinor: 4321, outstandingMinor: 4321 });
  const order = await db.collection("orders").add({ restaurantId: f.restaurantId, branchId: f.branchId,
    tableSessionId: f.sessionId, tableId: f.to.tableId, status: "SUBMITTED", subtotalMinor: 4321 });
  const stranger = anonymous(id("guest-b"));
  const shown = await f.denied(stranger, f.from);
  assert.equal(shown.status, "CLOSED");
  assert.deepEqual(shown.joinedGuests, []);
  assert.equal(shown.ownDisplayName, null);
  const forged = { sessionId: f.sessionId, tableSessionId: f.sessionId, authUid: f.guest.uid, tableId: f.to.tableId };
  await assert.rejects(f.resume(stranger, f.from, forged), (error) => {
    assert.equal(error.code, "failed-precondition");
    const body = JSON.stringify({ message: error.message, ...error });
    for (const secret of [f.sessionId, f.guest.uid, "Lia", order.id, "4321"]) assert.equal(body.includes(secret), false);
    return true;
  });
  await assertRejects(performGuestJoin(db, stranger, { publicToken: f.from.publicToken, displayName: "Lia" }), "failed-precondition");
  await assertRejects(performGuestJoin(db, stranger, { publicToken: f.from.publicToken, displayName: "Lia", resumeMovedVisit: "true" }), "failed-precondition");
  await assert.rejects(resolveGuestTableScope(db, stranger, { sessionId: f.sessionId }));
  const body = JSON.stringify(shown);
  for (const secret of [f.sessionId, f.guest.uid, "Lia", order.id, "4321"]) assert.equal(body.includes(secret), false);
  assert.deepEqual((await f.visit.collection("participants").get()).docs.map((doc) => doc.id), [f.guest.uid]);

  // A new party at the old table is the only visit a stranger sees or joins there.
  const next = await f.open(f.from);
  const reopened = await f.denied(stranger, f.from);
  assert.equal(reopened.status, "OPEN");
  assert.deepEqual(reopened.joinedGuests, []);
  assert.equal((await f.resume(f.guest)).session.id, f.sessionId);
  assert.equal((await performGuestJoin(db, stranger, { publicToken: f.from.publicToken, displayName: "Ben" })).session.id, next);
});

emulatorTest("IMP-57 resume requires an anonymous identity and stays inside the restaurant and branch", async () => {
  const db = emulatorDb();
  const f = await movedVisitFixture(db);
  await assertRejects(f.resume(null), "unauthenticated");
  await assertRejects(f.preview(null), "unauthenticated");
  await assertRejects(f.resume({ uid: f.guest.uid, token: { firebase: { sign_in_provider: "password" } } }), "permission-denied");
  const otherRestaurant = place({ label: "4" });
  const otherBranch = place({ restaurantId: f.restaurantId, label: "4" });
  for (const row of [otherRestaurant, otherBranch]) {
    await seed(db, row);
    // Even a forged history entry on the caller's visit cannot cross the tenant boundary.
    await f.visit.update({ previousTableIds: [f.from.tableId, row.tableId] });
    await f.denied(f.guest, row);
  }
  await f.visit.update({ previousTableIds: [f.from.tableId] });
  const unrelated = await f.table("20");
  await f.denied(f.guest, unrelated);
  assert.equal((await f.resume(f.guest)).session.id, f.sessionId);
});

emulatorTest("IMP-57 ended visits and inconsistent seats cannot be resumed", async () => {
  const db = emulatorDb();
  const f = await movedVisitFixture(db);
  const seat = f.visit.collection("participants").doc(f.guest.uid);
  const destination = db.collection("tables").doc(f.to.tableId);
  for (const [ref, patch] of [
    [seat, { authUid: "someone-else" }], [seat, { branchId: "elsewhere" }], [seat, { restaurantId: "elsewhere" }],
    [seat, { tableSessionId: "other" }], [seat, { tableId: f.from.tableId }],
    [destination, { active: false }], [destination, { activeTableSessionId: null }], [destination, { branchId: "elsewhere" }],
  ]) {
    const before = (await ref.get()).data();
    await ref.update(patch);
    await f.denied(f.guest);
    await ref.set(before);
  }
  assert.equal((await f.resume(f.guest)).session.id, f.sessionId);
  for (const status of ["CLOSED", "CANCELLED"]) {
    await f.visit.update({ status });
    await f.denied(f.guest);
  }
  // A later party moves away from the same table; the earlier guest stays out of it.
  await f.visit.update({ status: "CLOSED" });
  await destination.update({ activeTableSessionId: null, seatingStatus: "FREE" });
  const later = await f.open(f.from);
  const newcomer = anonymous(id("newcomer"));
  await performGuestJoin(db, newcomer, { publicToken: f.from.publicToken, displayName: "Noa" });
  await f.move(later, f.from, await f.table("11"));
  await f.denied(f.guest);
  assert.equal((await f.resume(newcomer)).session.id, later);
});

emulatorTest("IMP-57 every earlier table of a repeatedly moved visit resumes it", async () => {
  const db = emulatorDb();
  const f = await movedVisitFixture(db);
  const third = await f.table("15");
  await f.move(f.sessionId, f.to, third);
  assert.deepEqual((await f.visit.get()).data().previousTableIds, [f.from.tableId, f.to.tableId]);
  for (const row of [f.from, f.to]) {
    const shown = await f.preview(f.guest, row);
    assert.equal(shown.movedVisit, true);
    assert.equal(shown.tableLabel, "15");
    const resumed = await f.resume(f.guest, row);
    assert.equal(resumed.session.id, f.sessionId);
    assert.equal(resumed.session.tableId, third.tableId);
    await f.denied(anonymous(id("stranger")), row);
  }
  // Moving back to the first table between preview and resume still resumes the same visit.
  await f.move(f.sessionId, third, f.from);
  assert.deepEqual((await f.visit.get()).data().previousTableIds, [f.to.tableId, third.tableId]);
  assert.equal((await f.resume(f.guest, f.from)).session.id, f.sessionId);
  assert.equal((await f.resume(f.guest, third)).session.tableId, f.from.tableId);
  // A visit moved before previousTableIds existed is still found.
  await f.visit.update({ previousTableIds: [] });
  assert.equal((await f.resume(f.guest, third)).session.id, f.sessionId);
});

emulatorTest("IMP-57 several matching moved visits resolve to the caller's most recent move", async () => {
  const db = emulatorDb();
  const f = await movedVisitFixture(db);
  const second = await f.open(f.from);
  await performGuestJoin(db, f.guest, { publicToken: f.from.publicToken, displayName: "Lia" });
  const other = anonymous(id("other"));
  await performGuestJoin(db, other, { publicToken: f.from.publicToken, displayName: "Ben" });
  await new Promise((done) => setTimeout(done, 5));
  await f.move(second, f.from, await f.table("30"));
  assert.equal((await f.resume(f.guest)).session.id, second);
  assert.equal((await f.preview(f.guest)).tableLabel, "30");
  assert.equal((await f.resume(other)).session.id, second);
  await db.collection("tableSessions").doc(second).update({ status: "CLOSED" });
  assert.equal((await f.resume(f.guest)).session.id, f.sessionId);
  await f.denied(other);
});

/** Counts documents read inside transactions without changing the production query. */
function countingDb(db) {
  const reads = { total: 0, branchVisits: 0, candidateSeats: 0, branchQueries: 0 };
  const wrap = (tx) => new Proxy(tx, {
    get(target, prop) {
      if (prop === "get") {
        return async (ref) => {
          const snap = await target.get(ref);
          const docs = Array.isArray(snap.docs) ? snap.docs : [snap];
          reads.total += Math.max(1, docs.length);
          const path = ref.path ?? ref._queryOptions?.collectionId ?? "";
          const fields = (ref._queryOptions?.filters ?? []).map((filter) => filter.field?.toString?.() ?? String(filter.field));
          if (path === "tableSessions" && fields.includes("branchId")) {
            reads.branchQueries += 1;
            reads.branchVisits += docs.length;
          }
          if (/\/participants\/[^/]+$/.test(path)) reads.candidateSeats += 1;
          return snap;
        };
      }
      const member = target[prop];
      return typeof member === "function" ? member.bind(target) : member;
    },
  });
  const proxy = new Proxy(db, {
    get(target, prop) {
      if (prop === "runTransaction") return (fn, options) => target.runTransaction((tx) => fn(wrap(tx)), options);
      const member = target[prop];
      return typeof member === "function" ? member.bind(target) : member;
    },
  });
  return { db: proxy, reads };
}

emulatorTest("IMP-57 moved-visit lookup cost grows with every open visit in the branch", async (t) => {
  const db = emulatorDb();
  const f = await movedVisitFixture(db);
  const measure = async (guest) => {
    const counter = countingDb(db);
    const shown = await performGuestTablePreview(counter.db, guest, { publicToken: f.from.publicToken });
    return { shown, ...counter.reads };
  };
  const baseline = await measure(f.guest);
  const batch = db.batch();
  for (let i = 0; i < 60; i += 1) {
    batch.set(db.collection("tableSessions").doc(id("busy")), {
      restaurantId: f.restaurantId, branchId: f.branchId, tableId: id("table"), tableLabel: `X${i}`, status: "OPEN",
    });
  }
  await batch.commit();
  const owner = await measure(f.guest);
  const stranger = await measure(anonymous(id("guest-b")));
  const resumeCounter = countingDb(db);
  const resumed = await performGuestJoin(resumeCounter.db, f.guest, { publicToken: f.from.publicToken, resumeMovedVisit: true });
  t.diagnostic(JSON.stringify({
    baseline: { branchVisits: baseline.branchVisits, total: baseline.total },
    owner: { branchQueries: owner.branchQueries, branchVisits: owner.branchVisits, candidateSeats: owner.candidateSeats, total: owner.total },
    stranger: { branchVisits: stranger.branchVisits, candidateSeats: stranger.candidateSeats, total: stranger.total },
    resume: resumeCounter.reads,
  }));
  assert.equal(baseline.branchVisits, 1);
  assert.equal(owner.branchQueries, 1);
  assert.equal(owner.branchVisits, 61);
  assert.equal(owner.candidateSeats, 1);
  assert.equal(owner.shown.movedVisit, true);
  assert.equal(owner.shown.tableLabel, "8");
  assert.equal(JSON.stringify(owner.shown).includes("X1"), false);
  assert.equal(stranger.branchVisits, 61);
  assert.equal(stranger.candidateSeats, 1);
  assert.equal(stranger.shown.movedVisit, undefined);
  assert.equal(resumeCounter.reads.branchVisits, 61);
  assert.equal(resumed.session.id, f.sessionId);
});
