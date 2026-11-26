import assert from "node:assert/strict";
import test from "node:test";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { randomBytes } from "node:crypto";
import {
  assertAnonymousGuest,
  generateTableEntryToken,
  guestTableEntryPath,
  normalizePublicToken,
  performGuestJoin,
  performIssueTableEntryToken,
  tableEntryAuditAction,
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

function anonymous(uid) {
  return { uid, token: { firebase: { sign_in_provider: "anonymous" } } };
}

function id(prefix) {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

async function seedPlace(db, place) {
  await db.collection("restaurants").doc(place.restaurantId).set({
    name: "Restaurant",
    active: place.restaurantActive !== false,
    currency: place.currency ?? "ILS",
  });
  await db.collection("branches").doc(place.branchId).set({
    restaurantId: place.branchRestaurantId ?? place.restaurantId,
    name: "Branch",
    active: place.branchActive !== false,
    orderingEnabled: place.orderingEnabled !== false,
  });
  await db.collection("tables").doc(place.tableId).set({
    restaurantId: place.restaurantId,
    branchId: place.branchId,
    label: place.label ?? "7",
    active: place.tableActive !== false,
    publicToken: place.publicToken ?? null,
    publicTokenState: place.publicTokenState ?? (place.publicToken ? "ACTIVE" : null),
    activeTableSessionId: place.activeTableSessionId ?? null,
  });
}

function place(overrides = {}) {
  const restaurantId = overrides.restaurantId ?? id("restaurant");
  const branchId = overrides.branchId ?? id("branch");
  const tableId = overrides.tableId ?? id("table");
  return {
    restaurantId,
    branchId,
    tableId,
    publicToken: overrides.publicToken ?? generateTableEntryToken(),
    ...overrides,
    restaurantId,
    branchId,
    tableId,
  };
}

async function openSessions(db, tableId) {
  const snap = await db.collection("tableSessions").where("tableId", "==", tableId).where("status", "==", "OPEN").get();
  return snap.docs;
}

async function assertRejects(promise, code) {
  await assert.rejects(promise, (error) => error instanceof TableSessionError && error.code === code);
}

async function auditsFor(db, tableId) {
  const snap = await db.collection("auditLogs").where("tableId", "==", tableId).get();
  return snap.docs.map((row) => row.data());
}

function assertAudit(row, expected, secretToken) {
  assert.equal(row.action, expected.action);
  assert.equal(row.actorId, expected.actorId);
  assert.equal(row.actorRole, expected.actorRole);
  assert.equal(row.restaurantId, expected.restaurantId);
  assert.equal(row.branchId, expected.branchId);
  assert.equal(row.tableId, expected.tableId);
  assert.equal(row.tableLabel, expected.tableLabel);
  assert.ok(row.at);
  assert.equal(Object.hasOwn(row, "publicToken"), false);
  assert.equal(Object.hasOwn(row, "entryPath"), false);
  if (secretToken) assert.equal(JSON.stringify(row).includes(secretToken), false);
}

test("guest entry path is shared by QR and NFC and tokens are unguessable", () => {
  const first = generateTableEntryToken();
  const second = generateTableEntryToken();
  assert.equal(first.length >= 32, true);
  assert.match(first, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(first, second);
  assert.equal(guestTableEntryPath(first), `/g/${first}`);
  assert.equal(guestTableEntryPath(first), guestTableEntryPath(first));
  assert.equal(normalizePublicToken(`  ${first}  `), first);
  assert.throws(() => normalizePublicToken("table-a"), (error) => error.code === "invalid-argument");
  assert.throws(() => normalizePublicToken(""), (error) => error.code === "invalid-argument");
});

test("table entry audit names follow the token lifecycle and ignore the token value", () => {
  const token = "a".repeat(43);
  assert.equal(tableEntryAuditAction("issue", { publicToken: null }), "TABLE_ENTRY_TOKEN_ISSUED");
  assert.equal(tableEntryAuditAction("issue", { publicToken: "short" }), "TABLE_ENTRY_TOKEN_ISSUED");
  assert.equal(tableEntryAuditAction("issue", { publicToken: token }), "TABLE_ENTRY_TOKEN_REPLACED");
  assert.equal(tableEntryAuditAction("disable", { publicToken: token }), "TABLE_ENTRY_TOKEN_DISABLED");
  assert.equal(tableEntryAuditAction("enable", { publicToken: token }), "TABLE_ENTRY_TOKEN_ENABLED");
  assert.equal(tableEntryAuditAction("revoke", { publicToken: token }), "TABLE_ENTRY_TOKEN_REVOKED");
  assert.equal(JSON.stringify(tableEntryAuditAction("issue", { publicToken: token })).includes(token), false);
});

test("unauthenticated and non-anonymous callers are rejected before a session write", () => {
  assert.throws(() => assertAnonymousGuest(null), (error) => error.code === "unauthenticated");
  assert.throws(() => assertAnonymousGuest({ uid: "" }), (error) => error.code === "unauthenticated");
  assert.throws(
    () => assertAnonymousGuest({ uid: "staff-1", token: { firebase: { sign_in_provider: "password" } } }),
    (error) => error.code === "permission-denied",
  );
});

function emulatorTest(name, fn) {
  test(name, { skip: EMULATOR ? false : "FIRESTORE_EMULATOR_HOST is not set" }, fn);
}

emulatorTest("rejects an unauthenticated join without creating a session", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  await assertRejects(performGuestJoin(db, null, { publicToken: row.publicToken }), "unauthenticated");
  assert.equal((await openSessions(db, row.tableId)).length, 0);
});

emulatorTest("a valid token resolves to the server table and ignores client tenant ids", async () => {
  const db = emulatorDb();
  const row = place({ label: "12" });
  const other = place();
  await seedPlace(db, row);
  await seedPlace(db, other);
  const result = await performGuestJoin(db, anonymous("guest-real"), {
    publicToken: row.publicToken,
    restaurantId: other.restaurantId,
    branchId: other.branchId,
    tableId: other.tableId,
    sessionId: "forged-session",
    participantId: "forged-guest",
  });
  assert.equal(result.session.restaurantId, row.restaurantId);
  assert.equal(result.session.branchId, row.branchId);
  assert.equal(result.session.tableId, row.tableId);
  assert.equal(result.session.tableLabel, "12");
  assert.equal(result.session.status, "OPEN");
  assert.equal(result.participant.authUid, "guest-real");
  assert.equal(result.sessionCreated, true);
  assert.equal(JSON.stringify(result).includes(row.publicToken), false);
  const participant = await db.collection("tableSessions").doc(result.session.id).collection("participants").doc("guest-real").get();
  assert.equal(participant.exists, true);
  assert.equal(participant.id, "guest-real");
  assert.equal(participant.data().authUid, "guest-real");
  assert.equal(participant.data().tableSessionId, result.session.id);
  const forged = await db.collection("tableSessions").doc(result.session.id).collection("participants").doc("forged-guest").get();
  assert.equal(forged.exists, false);
  assert.equal((await openSessions(db, other.tableId)).length, 0);
  const session = await db.collection("tableSessions").doc(result.session.id).get();
  assert.equal(session.data().grossTotalMinor, 0);
  assert.equal(session.data().paidMinor, 0);
  assert.equal(session.data().currency, "ILS");
});

emulatorTest("unknown, revoked, disabled, inactive, and ineligible destinations are rejected", async () => {
  const db = emulatorDb();
  const unknown = generateTableEntryToken();
  await assertRejects(performGuestJoin(db, anonymous("guest-unknown"), { publicToken: unknown }), "not-found");

  const revoked = place({ publicTokenState: "REVOKED" });
  const disabled = place({ publicTokenState: "DISABLED" });
  const inactiveTable = place({ tableActive: false });
  const inactiveBranch = place({ branchActive: false });
  const ineligibleBranch = place({ orderingEnabled: false });
  const inactiveRestaurant = place({ restaurantActive: false });
  const broken = place({ branchRestaurantId: id("other-restaurant") });
  await Promise.all([
    seedPlace(db, revoked),
    seedPlace(db, disabled),
    seedPlace(db, inactiveTable),
    seedPlace(db, inactiveBranch),
    seedPlace(db, ineligibleBranch),
    seedPlace(db, inactiveRestaurant),
    seedPlace(db, broken),
  ]);

  await assertRejects(performGuestJoin(db, anonymous("g-revoked"), { publicToken: revoked.publicToken }), "failed-precondition");
  await assert.rejects(
    performGuestJoin(db, anonymous("g-disabled"), { publicToken: disabled.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("disabled"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-table"), { publicToken: inactiveTable.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("table"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-branch"), { publicToken: inactiveBranch.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("branch is not active"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-order"), { publicToken: ineligibleBranch.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("not eligible"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-rest"), { publicToken: inactiveRestaurant.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("restaurant"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-hierarchy"), { publicToken: broken.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("hierarchy"),
  );

  for (const row of [revoked, disabled, inactiveTable, inactiveBranch, ineligibleBranch, inactiveRestaurant, broken]) {
    assert.equal((await openSessions(db, row.tableId)).length, 0);
  }
});

async function putSession(db, row, overrides = {}) {
  const ref = overrides.id ? db.collection("tableSessions").doc(overrides.id) : db.collection("tableSessions").doc();
  const data = {
    restaurantId: overrides.restaurantId ?? row.restaurantId,
    branchId: overrides.branchId ?? row.branchId,
    tableId: overrides.tableId ?? row.tableId,
    tableLabel: overrides.tableLabel ?? "7",
    status: overrides.status ?? "OPEN",
    openedAt: Timestamp.now(),
    marker: overrides.marker ?? ref.id,
  };
  await ref.set(data);
  return ref;
}

emulatorTest("a pointer at another table's open session is repaired onto this table", async () => {
  const db = emulatorDb();
  const row = place();
  const other = place();
  await seedPlace(db, row);
  await seedPlace(db, other);
  const foreign = await putSession(db, other, { tableLabel: "2", marker: "foreign-visit" });
  const foreignBefore = (await foreign.get()).data();
  const otherTableBefore = (await db.collection("tables").doc(other.tableId).get()).data();
  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: foreign.id });

  const created = await performGuestJoin(db, anonymous(`${row.tableId}-guest`), { publicToken: row.publicToken });
  assert.equal(created.session.tableId, row.tableId);
  assert.equal(created.session.restaurantId, row.restaurantId);
  assert.equal(created.session.branchId, row.branchId);
  assert.equal(created.session.status, "OPEN");
  assert.equal(created.sessionCreated, true);
  assert.notEqual(created.session.id, foreign.id);
  const open = await openSessions(db, row.tableId);
  assert.equal(open.length, 1);
  assert.equal(open[0].id, created.session.id);
  let table = await db.collection("tables").doc(row.tableId).get();
  assert.equal(table.data().activeTableSessionId, created.session.id);
  assert.deepEqual((await foreign.get()).data(), foreignBefore);
  assert.deepEqual((await db.collection("tables").doc(other.tableId).get()).data(), otherTableBefore);
  assert.equal((await openSessions(db, other.tableId)).length, 1);

  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: foreign.id });
  const reused = await performGuestJoin(db, anonymous(`${row.tableId}-next`), { publicToken: row.publicToken });
  assert.equal(reused.session.id, created.session.id);
  assert.equal(reused.sessionCreated, false);
  assert.equal(reused.session.tableId, row.tableId);
  assert.equal((await openSessions(db, row.tableId)).length, 1);
  table = await db.collection("tables").doc(row.tableId).get();
  assert.equal(table.data().activeTableSessionId, created.session.id);
  assert.deepEqual((await foreign.get()).data(), foreignBefore);
  assert.equal((await openSessions(db, other.tableId))[0].id, foreign.id);
});

emulatorTest("the second guest joins the open session and a retry keeps the same participant", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const first = await performGuestJoin(db, anonymous("guest-a"), { publicToken: row.publicToken });
  const again = await performGuestJoin(db, anonymous("guest-a"), { publicToken: row.publicToken, participantId: "other" });
  const second = await performGuestJoin(db, anonymous("guest-b"), { publicToken: row.publicToken });

  assert.equal(again.session.id, first.session.id);
  assert.equal(again.sessionCreated, false);
  assert.equal(again.participantCreated, false);
  assert.equal(again.participant.authUid, "guest-a");
  assert.equal(again.participant.joinedAt, first.participant.joinedAt);
  assert.equal(second.session.id, first.session.id);
  assert.equal(second.sessionCreated, false);
  assert.equal(second.participantCreated, true);
  assert.equal(second.participant.authUid, "guest-b");
  assert.notEqual(second.participant.authUid, first.participant.authUid);

  const participants = await db.collection("tableSessions").doc(first.session.id).collection("participants").get();
  assert.deepEqual(participants.docs.map((doc) => doc.id).sort(), ["guest-a", "guest-b"]);
  assert.equal((await openSessions(db, row.tableId)).length, 1);
});

emulatorTest("a closed session stays closed and the next entry opens a new visit", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const first = await performGuestJoin(db, anonymous("guest-old"), { publicToken: row.publicToken });
  await db.collection("tableSessions").doc(first.session.id).update({
    status: "CLOSED",
    historyMarker: "visit-1",
    closedAt: Timestamp.now(),
  });
  const next = await performGuestJoin(db, anonymous("guest-new"), { publicToken: row.publicToken });

  assert.notEqual(next.session.id, first.session.id);
  assert.equal(next.sessionCreated, true);
  assert.equal(next.session.status, "OPEN");
  const previous = await db.collection("tableSessions").doc(first.session.id).get();
  assert.equal(previous.data().status, "CLOSED");
  assert.equal(previous.data().historyMarker, "visit-1");
  const previousGuest = await db.collection("tableSessions").doc(first.session.id).collection("participants").doc("guest-old").get();
  assert.equal(previousGuest.exists, true);
  const open = await openSessions(db, row.tableId);
  assert.equal(open.length, 1);
  assert.equal(open[0].id, next.session.id);
  const table = await db.collection("tables").doc(row.tableId).get();
  assert.equal(table.data().activeTableSessionId, next.session.id);
});

emulatorTest("a missing pointer reuses the existing open session", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const first = await performGuestJoin(db, anonymous(`${row.tableId}-first`), { publicToken: row.publicToken });
  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: null });

  const again = await performGuestJoin(db, anonymous(`${row.tableId}-second`), { publicToken: row.publicToken });
  assert.equal(again.session.id, first.session.id);
  assert.equal(again.sessionCreated, false);
  assert.equal(again.participantCreated, true);
  assert.equal(again.session.tableId, row.tableId);
  const open = await openSessions(db, row.tableId);
  assert.equal(open.length, 1);
  assert.equal(open[0].id, first.session.id);
  const table = await db.collection("tables").doc(row.tableId).get();
  assert.equal(table.data().activeTableSessionId, first.session.id);
  const retry = await performGuestJoin(db, anonymous(`${row.tableId}-second`), { publicToken: row.publicToken });
  assert.equal(retry.participantCreated, false);
  assert.equal(retry.session.id, first.session.id);
});

emulatorTest("a stale pointer reuses the existing open session", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const existing = await putSession(db, row, { marker: "already-open" });
  const staleId = id("missing-session");
  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: staleId });

  const result = await performGuestJoin(db, anonymous(`${row.tableId}-stale`), { publicToken: row.publicToken });
  assert.equal(result.session.id, existing.id);
  assert.equal(result.sessionCreated, false);
  assert.equal(result.session.tableId, row.tableId);
  assert.equal(result.session.restaurantId, row.restaurantId);
  assert.equal(result.session.branchId, row.branchId);
  assert.notEqual(result.session.id, staleId);
  assert.equal((await openSessions(db, row.tableId)).length, 1);
  const table = await db.collection("tables").doc(row.tableId).get();
  assert.equal(table.data().activeTableSessionId, existing.id);
  const stored = await existing.get();
  assert.equal(stored.data().marker, "already-open");
  assert.equal(stored.data().status, "OPEN");
  assert.equal((await db.collection("tableSessions").doc(staleId).get()).exists, false);
});

emulatorTest("a closed pointer reuses a different open session for the same table", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const closed = await putSession(db, row, { status: "CLOSED", marker: "history" });
  const open = await putSession(db, row, { marker: "current-visit" });
  const closedBefore = (await closed.get()).data();
  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: closed.id });

  const result = await performGuestJoin(db, anonymous(`${row.tableId}-closed-ptr`), { publicToken: row.publicToken });
  assert.equal(result.session.id, open.id);
  assert.equal(result.sessionCreated, false);
  assert.equal(result.session.status, "OPEN");
  assert.deepEqual((await closed.get()).data(), closedBefore);
  assert.equal((await closed.get()).data().status, "CLOSED");
  const sessions = await openSessions(db, row.tableId);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].id, open.id);
  const table = await db.collection("tables").doc(row.tableId).get();
  assert.equal(table.data().activeTableSessionId, open.id);
});

emulatorTest("a missing pointer with no open session creates one visit", async () => {
  const db = emulatorDb();
  const row = place({ activeTableSessionId: null });
  await seedPlace(db, row);
  const closed = await putSession(db, row, { status: "CLOSED", marker: "previous" });
  const closedBefore = (await closed.get()).data();
  assert.equal((await openSessions(db, row.tableId)).length, 0);

  const result = await performGuestJoin(db, anonymous(`${row.tableId}-new-visit`), { publicToken: row.publicToken });
  assert.equal(result.sessionCreated, true);
  assert.equal(result.session.status, "OPEN");
  assert.equal(result.session.tableId, row.tableId);
  const open = await openSessions(db, row.tableId);
  assert.equal(open.length, 1);
  assert.equal(open[0].id, result.session.id);
  const table = await db.collection("tables").doc(row.tableId).get();
  assert.equal(table.data().activeTableSessionId, result.session.id);
  assert.deepEqual((await closed.get()).data(), closedBefore);
});

emulatorTest("multiple open sessions fail without a new session or any session write", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const first = await putSession(db, row, { marker: "open-a" });
  const second = await putSession(db, row, { marker: "open-b" });
  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: null });
  const firstBefore = (await first.get()).data();
  const secondBefore = (await second.get()).data();

  await assert.rejects(
    performGuestJoin(db, anonymous(`${row.tableId}-ambiguous`), { publicToken: row.publicToken }),
    (error) => error instanceof TableSessionError
      && error.code === "internal"
      && error.message.includes("Multiple OPEN sessions")
      && error.message.includes(row.tableId)
      && error.message.includes("Reconcile manually"),
  );
  assert.equal((await openSessions(db, row.tableId)).length, 2);
  assert.deepEqual((await first.get()).data(), firstBefore);
  assert.deepEqual((await second.get()).data(), secondBefore);
  const table = await db.collection("tables").doc(row.tableId).get();
  assert.equal(table.data().activeTableSessionId, null);
  assert.equal((await first.collection("participants").get()).size, 0);
  assert.equal((await second.collection("participants").get()).size, 0);
  assert.equal((await db.collection("tableSessions").doc(row.tableId).get()).exists, false);
});

emulatorTest("simultaneous first joins create one open session and one participant per guest", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const guests = ["g1", "g2", "g3", "g4", "g5", "g6"].map((suffix) => `${row.tableId}-${suffix}`);
  const results = await Promise.all(guests.map((uid) => performGuestJoin(db, anonymous(uid), {
    publicToken: row.publicToken,
    restaurantId: "client-restaurant",
    branchId: "client-branch",
    tableId: "client-table",
    sessionId: "client-session",
    participantId: "client-participant",
  })));
  const sessionIds = new Set(results.map((result) => result.session.id));
  assert.equal(sessionIds.size, 1);
  assert.equal(results.filter((result) => result.sessionCreated).length, 1);
  const sessionId = results[0].session.id;
  const open = await openSessions(db, row.tableId);
  assert.equal(open.length, 1);
  assert.equal(open[0].id, sessionId);
  const participants = await db.collection("tableSessions").doc(sessionId).collection("participants").get();
  assert.equal(participants.size, guests.length);
  for (const uid of guests) {
    const doc = participants.docs.find((entry) => entry.id === uid);
    assert.ok(doc);
    assert.equal(doc.data().authUid, uid);
    assert.equal(doc.data().tableId, row.tableId);
  }
  const forged = await db.collection("tableSessions").doc(sessionId).collection("participants").doc("client-participant").get();
  assert.equal(forged.exists, false);
});

emulatorTest("concurrent retries for one uid do not duplicate the participant", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const uid = `${row.tableId}-same`;
  const results = await Promise.all(Array.from({ length: 6 }, () => performGuestJoin(db, anonymous(uid), { publicToken: row.publicToken })));
  assert.equal(new Set(results.map((result) => result.session.id)).size, 1);
  assert.equal(results.filter((result) => result.participantCreated).length, 1);
  const participants = await db.collection("tableSessions").doc(results[0].session.id).collection("participants").get();
  assert.equal(participants.size, 1);
  assert.equal(participants.docs[0].id, uid);
  assert.equal((await openSessions(db, row.tableId)).length, 1);
});

emulatorTest("concurrent joins for different tables do not share a session", async () => {
  const db = emulatorDb();
  const first = place();
  const second = place();
  await seedPlace(db, first);
  await seedPlace(db, second);
  const [left, right] = await Promise.all([
    Promise.all([1, 2, 3].map((n) => performGuestJoin(db, anonymous(`${first.tableId}-${n}`), { publicToken: first.publicToken }))),
    Promise.all([1, 2, 3].map((n) => performGuestJoin(db, anonymous(`${second.tableId}-${n}`), { publicToken: second.publicToken }))),
  ]);
  const leftId = left[0].session.id;
  const rightId = right[0].session.id;
  assert.notEqual(leftId, rightId);
  assert.equal(left.every((result) => result.session.id === leftId), true);
  assert.equal(right.every((result) => result.session.id === rightId), true);
  assert.equal((await openSessions(db, first.tableId)).length, 1);
  assert.equal((await openSessions(db, second.tableId)).length, 1);
  assert.equal((await openSessions(db, first.tableId))[0].data().restaurantId, first.restaurantId);
  assert.equal((await openSessions(db, second.tableId))[0].data().branchId, second.branchId);
});

emulatorTest("staff issue, disable, revoke, and rotate tokens without splitting an open visit", async () => {
  const db = emulatorDb();
  const restaurantId = id("restaurant");
  const branchId = id("branch");
  const otherBranchId = id("branch");
  const tableId = id("table");
  const otherTableId = id("table");
  await db.collection("restaurants").doc(restaurantId).set({ active: true, currency: "ILS" });
  await db.collection("branches").doc(branchId).set({ restaurantId, active: true, orderingEnabled: true });
  await db.collection("branches").doc(otherBranchId).set({ restaurantId, active: true, orderingEnabled: true });
  await db.collection("tables").doc(tableId).set({
    restaurantId, branchId, label: "4", active: true, publicToken: null, publicTokenState: null, activeTableSessionId: null,
  });
  await db.collection("tables").doc(otherTableId).set({
    restaurantId, branchId: otherBranchId, label: "5", active: true, publicToken: null, publicTokenState: null, activeTableSessionId: null,
  });
  await db.collection("users").doc("owner-a").set({
    role: "RESTAURANT_OWNER", active: true, restaurantIds: [restaurantId], restaurantId: null, branchId: null,
  });
  await db.collection("users").doc("owner-b").set({
    role: "RESTAURANT_OWNER", active: true, restaurantIds: ["other-restaurant"], restaurantId: null, branchId: null,
  });
  await db.collection("users").doc("manager-a").set({
    role: "SHIFT_MANAGER", active: true, restaurantIds: [], restaurantId, branchId,
  });
  await db.collection("users").doc("manager-other").set({
    role: "SHIFT_MANAGER", active: true, restaurantIds: [], restaurantId, branchId: otherBranchId,
  });
  await db.collection("users").doc("admin-a").set({
    role: "PLATFORM_ADMIN", active: true, restaurantIds: [], restaurantId: null, branchId: null,
  });
  await db.collection("users").doc("waiter-a").set({
    role: "WAITER", active: true, restaurantIds: [], restaurantId, branchId,
  });
  await db.collection("users").doc("kitchen-a").set({
    role: "KITCHEN_EMPLOYEE", active: true, restaurantIds: [], restaurantId, branchId,
  });
  await db.collection("users").doc("owner-inactive").set({
    role: "RESTAURANT_OWNER", active: false, restaurantIds: [restaurantId], restaurantId: null, branchId: null,
  });

  await assertRejects(
    performIssueTableEntryToken(db, "waiter-a", { tableId, action: "issue" }),
    "permission-denied",
  );
  await assertRejects(
    performIssueTableEntryToken(db, "kitchen-a", { tableId, action: "issue" }),
    "permission-denied",
  );
  await assertRejects(
    performIssueTableEntryToken(db, "owner-inactive", { tableId, action: "issue" }),
    "permission-denied",
  );
  assert.equal((await auditsFor(db, tableId)).length, 0);

  await assertRejects(
    performIssueTableEntryToken(db, "owner-b", { tableId, restaurantId, branchId }),
    "permission-denied",
  );
  await assertRejects(
    performIssueTableEntryToken(db, "manager-other", { tableId, branchId }),
    "permission-denied",
  );

  const issued = await performIssueTableEntryToken(db, "owner-a", {
    tableId,
    restaurantId: "client-restaurant",
    branchId: otherBranchId,
    action: "issue",
  });
  assert.equal(issued.tableId, tableId);
  assert.equal(issued.publicTokenState, "ACTIVE");
  assert.equal(issued.entryPath, `/g/${issued.publicToken}`);
  const issuedLogs = await auditsFor(db, tableId);
  assert.equal(issuedLogs.length, 1);
  assertAudit(issuedLogs[0], {
    action: "TABLE_ENTRY_TOKEN_ISSUED",
    actorId: "owner-a",
    actorRole: "RESTAURANT_OWNER",
    restaurantId,
    branchId,
    tableId,
    tableLabel: "4",
  }, issued.publicToken);
  const joined = await performGuestJoin(db, anonymous("guest-issued"), { publicToken: issued.publicToken });
  assert.equal(joined.session.tableId, tableId);
  assert.equal(joined.session.branchId, branchId);

  await performIssueTableEntryToken(db, "manager-a", { tableId, action: "disable" });
  const disabledLogs = await auditsFor(db, tableId);
  assert.equal(disabledLogs.length, 2);
  assertAudit(disabledLogs.find((row) => row.action === "TABLE_ENTRY_TOKEN_DISABLED"), {
    action: "TABLE_ENTRY_TOKEN_DISABLED",
    actorId: "manager-a",
    actorRole: "SHIFT_MANAGER",
    restaurantId,
    branchId,
    tableId,
    tableLabel: "4",
  }, issued.publicToken);
  await assertRejects(performGuestJoin(db, anonymous("guest-issued"), { publicToken: issued.publicToken }), "failed-precondition");
  const stillThere = await db.collection("tableSessions").doc(joined.session.id).collection("participants").doc("guest-issued").get();
  assert.equal(stillThere.exists, true);

  await performIssueTableEntryToken(db, "manager-a", { tableId, action: "enable" });
  assert.equal((await auditsFor(db, tableId)).some((row) => row.action === "TABLE_ENTRY_TOKEN_ENABLED" && row.actorId === "manager-a"), true);
  const rejoined = await performGuestJoin(db, anonymous("guest-issued"), { publicToken: issued.publicToken });
  assert.equal(rejoined.session.id, joined.session.id);
  assert.equal(rejoined.participantCreated, false);

  await performIssueTableEntryToken(db, "owner-a", { tableId, action: "revoke" });
  await assertRejects(performGuestJoin(db, anonymous("guest-next"), { publicToken: issued.publicToken }), "failed-precondition");
  const beforeFailedEnable = (await auditsFor(db, tableId)).length;
  await assertRejects(performIssueTableEntryToken(db, "owner-a", { tableId, action: "enable" }), "failed-precondition");
  assert.equal((await auditsFor(db, tableId)).length, beforeFailedEnable);
  assert.equal((await auditsFor(db, tableId)).some((row) => row.action === "TABLE_ENTRY_TOKEN_REVOKED" && row.actorRole === "RESTAURANT_OWNER"), true);

  const rotated = await performIssueTableEntryToken(db, "manager-a", { tableId, action: "issue" });
  assert.notEqual(rotated.publicToken, issued.publicToken);
  await assertRejects(performGuestJoin(db, anonymous("guest-old-token"), { publicToken: issued.publicToken }), "not-found");
  const afterRotation = await performGuestJoin(db, anonymous("guest-rotated"), { publicToken: rotated.publicToken });
  assert.equal(afterRotation.session.id, joined.session.id);
  assert.equal((await openSessions(db, tableId)).length, 1);
  const replaced = (await auditsFor(db, tableId)).filter((row) => row.action === "TABLE_ENTRY_TOKEN_REPLACED");
  assert.equal(replaced.length, 1);
  assertAudit(replaced[0], {
    action: "TABLE_ENTRY_TOKEN_REPLACED",
    actorId: "manager-a",
    actorRole: "SHIFT_MANAGER",
    restaurantId,
    branchId,
    tableId,
    tableLabel: "4",
  }, rotated.publicToken);

  const otherIssued = await performIssueTableEntryToken(db, "owner-a", { tableId: otherTableId });
  const otherJoin = await performGuestJoin(db, anonymous("guest-other-table"), { publicToken: otherIssued.publicToken });
  assert.equal(otherJoin.session.tableId, otherTableId);
  assert.notEqual(otherJoin.session.id, joined.session.id);

  const adminRotated = await performIssueTableEntryToken(db, "admin-a", { tableId: otherTableId, action: "issue" });
  assert.notEqual(adminRotated.publicToken, otherIssued.publicToken);
  const adminLogs = (await auditsFor(db, otherTableId)).filter((row) => row.actorRole === "PLATFORM_ADMIN");
  assert.equal(adminLogs.length, 1);
  assert.equal(adminLogs[0].action, "TABLE_ENTRY_TOKEN_REPLACED");
  assert.equal(adminLogs[0].branchId, otherBranchId);
  assert.equal(JSON.stringify(adminLogs[0]).includes(adminRotated.publicToken), false);
  await assertRejects(performGuestJoin(db, anonymous("guest-other-old"), { publicToken: otherIssued.publicToken }), "not-found");
});
