import assert from "node:assert/strict";
import test from "node:test";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomBytes } from "node:crypto";
import { closeTableSession } from "./phoneFloor.js";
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
} from "./seating.js";
import {
  generateTableEntryToken,
  performGuestJoin,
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

emulatorTest("hostess and waiter can open a table in scope, and other roles cannot", async () => {
  const db = emulatorDb();
  const row = place();
  const other = place();
  await seed(db, row);
  await seed(db, other);
  const hostess = id("hostess");
  const waiter = id("waiter");
  const kitchen = id("kitchen");
  const outsider = id("hostess");
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, waiter, { role: "WAITER", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, kitchen, { role: "KITCHEN_EMPLOYEE", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, outsider, { role: "HOSTESS", restaurantId: other.restaurantId, branchId: other.branchId });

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
  const byWaiter = await performOpenTableSession(db, waiter, { tableId: waiterTable.tableId, guestLimit: 2 });
  assert.equal(byWaiter.sessionCreated, true);
  assert.equal((await db.collection("tableSessions").doc(byWaiter.sessionId).get()).data().guestLimit, 2);
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().publicToken, row.publicToken);
});

emulatorTest("guest limit counts people, blocks overflow, and allows the same guest back in", async () => {
  const db = emulatorDb();
  const row = place();
  await seed(db, row);
  const hostess = id("hostess");
  const waiter = id("waiter");
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, waiter, { role: "WAITER", restaurantId: row.restaurantId, branchId: row.branchId });
  const opened = await performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 2 });
  const first = id("guest");
  const second = id("guest");
  const third = id("guest");
  const joined = await performGuestJoin(db, anonymous(first), { publicToken: row.publicToken });
  assert.equal(joined.participantCreated, true);
  const again = await performGuestJoin(db, anonymous(first), { publicToken: row.publicToken });
  assert.equal(again.participantCreated, false);
  assert.equal(again.session.id, opened.sessionId);
  await performGuestJoin(db, anonymous(second), { publicToken: row.publicToken });
  await assertRejects(performGuestJoin(db, anonymous(third), { publicToken: row.publicToken }), "resource-exhausted");
  const people = await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get();
  assert.equal(people.size, 2);
  assert.equal(people.docs.some((doc) => doc.id === first), true);

  const increased = await performUpdateGuestLimit(db, waiter, { tableId: row.tableId, guestLimit: 4 });
  assert.equal(increased.guestLimit, 4);
  const decreased = await performUpdateGuestLimit(db, hostess, { tableId: row.tableId, guestLimit: 2 });
  assert.equal(decreased.guestLimit, 2);
  assert.equal(decreased.participantCount, 2);
  await assertRejects(performUpdateGuestLimit(db, hostess, { tableId: row.tableId, guestLimit: 1 }), "failed-precondition");
  await performUpdateGuestLimit(db, waiter, { tableId: row.tableId, guestLimit: 3 });
  await performGuestJoin(db, anonymous(third), { publicToken: row.publicToken });
  assert.equal((await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get()).size, 3);
  assert.equal((await db.collection("tableSessions").doc(opened.sessionId).collection("participants").get()).size, 3);

  const kitchen = id("kitchen");
  await staff(db, kitchen, { role: "KITCHEN_EMPLOYEE", restaurantId: row.restaurantId, branchId: row.branchId });
  await assertRejects(performUpdateGuestLimit(db, kitchen, { tableId: row.tableId, guestLimit: 4 }), "permission-denied");
  const other = id("waiter");
  await staff(db, other, { role: "WAITER", restaurantId: row.restaurantId, branchId: id("branch") });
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
  const results = await Promise.allSettled(guests.map((uid) => performGuestJoin(db, anonymous(uid), { publicToken: row.publicToken })));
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
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
  const issued = await performIssueTableEntryToken(db, manager, { tableId: row.tableId, action: "issue" });
  const opened = await performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 2 });
  await performGuestJoin(db, anonymous(id("guest")), { publicToken: issued.publicToken });
  const closed = await closeTableSession(db, manager, { sessionId: opened.sessionId, mode: "NORMAL" });
  assert.equal(closed.status, "CLOSED");
  const table = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(table.publicToken, issued.publicToken);
  assert.equal(table.publicTokenState, "ACTIVE");
  assert.equal(table.activeTableSessionId, null);
  assert.equal(table.seatingStatus, "NEEDS_CLEARING");
  const session = (await db.collection("tableSessions").doc(opened.sessionId).get()).data();
  assert.equal(session.status, "CLOSED");
  await assertRejects(performGuestJoin(db, anonymous(id("guest")), { publicToken: issued.publicToken }), "failed-precondition");
  await assertRejects(performUpdateGuestLimit(db, hostess, { tableId: row.tableId, guestLimit: 3 }), "failed-precondition");
  await assertRejects(performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 2 }), "failed-precondition");

  const cleared = await performClearTable(db, hostess, { tableId: row.tableId });
  assert.equal(cleared.seatingStatus, "FREE");
  const afterClear = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(afterClear.publicToken, issued.publicToken);
  assert.equal(afterClear.publicTokenState, "ACTIVE");
  assert.equal(afterClear.seatingStatus, "FREE");
  assert.equal((await db.collection("tableSessions").doc(opened.sessionId).get()).data().status, "CLOSED");

  const replaced = await performIssueTableEntryToken(db, manager, { tableId: row.tableId, action: "issue" });
  assert.notEqual(replaced.publicToken, issued.publicToken);
  await performIssueTableEntryToken(db, manager, { tableId: row.tableId, action: "disable" });
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().publicTokenState, "DISABLED");
  await performIssueTableEntryToken(db, manager, { tableId: row.tableId, action: "enable" });
  await performIssueTableEntryToken(db, manager, { tableId: row.tableId, action: "revoke" });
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
  const closed = await closeTableSession(db, manager, { sessionId: opened.sessionId, mode: "EXCEPTIONAL", reason: "guest left" });
  assert.equal(closed.outstandingMinor, 1800);
  await assertRejects(performClearTable(db, manager, { tableId: row.tableId }), "failed-precondition");
  const still = (await db.collection("tableSessions").doc(opened.sessionId).get()).data();
  assert.equal(still.outstandingAtCloseMinor, 1800);
  assert.equal(still.status, "CLOSED");
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().seatingStatus, "NEEDS_CLEARING");
  await performClearTable(db, manager, { tableId: row.tableId, acknowledgeUnpaid: true });
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().seatingStatus, "FREE");
  assert.equal((await db.collection("tableSessions").doc(opened.sessionId).get()).data().outstandingAtCloseMinor, 1800);
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().publicToken, row.publicToken);
});

emulatorTest("a failed seating keeps the waitlist entry", async () => {
  const db = emulatorDb();
  const row = place({ active: false, label: "2" });
  const free = place({ restaurantId: row.restaurantId, branchId: row.branchId, label: "8" });
  await seed(db, row);
  await seed(db, free);
  const hostess = id("hostess");
  const waiter = id("waiter");
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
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
  const waiterBoard = await performGetSeatingBoard(db, waiter, { restaurantId: row.restaurantId, branchId: row.branchId });
  assert.equal(waiterBoard.canManageWaitlist, false);
  assert.equal(waiterBoard.waitlist.length, 0);
  assert.equal(waiterBoard.tables.every((table) => table.publicToken == null), true);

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
  const joins = [1, 2, 3, 4, 5, 6].map((n) => performGuestJoin(db, anonymous(`${row.tableId}-${n}`), { publicToken: row.publicToken }));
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
  await staff(db, first, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, second, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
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
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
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
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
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
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, waiter, { role: "WAITER", restaurantId: row.restaurantId, branchId: row.branchId });
  const opened = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 2 });
  await assertRejects(closeTableSession(db, hostess, { sessionId: opened.sessionId, mode: "EXCEPTIONAL", reason: "guest left" }), "permission-denied");
  await assertRejects(closeTableSession(db, waiter, { sessionId: opened.sessionId, mode: "EXCEPTIONAL", reason: "guest left" }), "permission-denied");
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
  await staff(db, hostess, { role: "HOSTESS", restaurantId: home.restaurantId, branchId: home.branchId });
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
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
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
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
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
  const cleared = await performClearTable(db, manager, { tableId: row.tableId });
  assert.equal(cleared.seatingStatus, "FREE");
  const between = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(between.publicToken, row.publicToken);
  assert.equal(between.publicTokenState, "ACTIVE");
  assert.equal(between.activeTableSessionId, null);
  await assertRejects(performGuestJoin(db, anonymous(id("guest")), { publicToken: row.publicToken }), "failed-precondition");
  const next = await performOpenTableSession(db, manager, { tableId: row.tableId, guestLimit: 3 });
  assert.equal(next.sessionCreated, true);
  assert.notEqual(next.sessionId, first.sessionId);
  const joined = await performGuestJoin(db, anonymous(id("guest")), { publicToken: row.publicToken });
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
  await staff(db, hostess, { role: "HOSTESS", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, waiter, { role: "WAITER", restaurantId: row.restaurantId, branchId: row.branchId });
  await staff(db, admin, { role: "PLATFORM_ADMIN" });

  const opened = await performOpenTableSession(db, hostess, { tableId: row.tableId, guestLimit: 4 });
  const guest = id("guest");
  await performGuestJoin(db, anonymous(guest), { publicToken: row.publicToken });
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
