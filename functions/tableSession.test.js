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
  performGuestTablePreview,
  performIssueTableEntryToken,
  performOpenTableSession,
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

async function seat(db, row, uid = `opener-${row.tableId}`) {
  await db.collection("users").doc(uid).set({
    active: true,
    role: "SHIFT_MANAGER",
    restaurantIds: [],
    restaurantId: row.restaurantId,
    branchId: row.branchId,
  });
  return performOpenTableSession(db, uid, {
    tableId: row.tableId,
    restaurantId: "client-restaurant",
    branchId: "client-branch",
    role: "WAITER",
    guestLimit: 24,
  });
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

test("guest preview requires anonymous auth and a well-formed QR token", async () => {
  await assertRejects(performGuestTablePreview(null, null, {}), "unauthenticated");
  await assertRejects(performGuestTablePreview(null, anonymous("phone"), { publicToken: "bad" }), "invalid-argument");
  await assertRejects(performGuestJoin(null, anonymous("phone"), {
    publicToken: generateTableEntryToken(), displayName: "   ",
  }), "invalid-argument");
});

emulatorTest("preview is read-only and two named phones join the same session", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const input = { publicToken: row.publicToken };
  const first = anonymous("phone-one");
  const second = anonymous("phone-two");
  const closed = await performGuestTablePreview(db, first, input);
  assert.equal(closed.status, "CLOSED");
  assert.equal(closed.voiceEnabled, true);
  assert.deepEqual(closed.joinedGuests, []);
  const { sessionId } = await seat(db, row);
  const preview = await performGuestTablePreview(db, first, input);
  assert.deepEqual(preview.joinedGuests, []);
  const participants = db.collection("tableSessions").doc(sessionId).collection("participants");
  assert.equal((await participants.get()).size, 0);
  const joined = await Promise.all([
    performGuestJoin(db, first, { ...input, displayName: "  Dana  ", language: "ar" }),
    performGuestJoin(db, second, { ...input, displayName: "Noam" }),
  ]);
  assert.deepEqual(joined.map((result) => result.session.id), [sessionId, sessionId]);
  assert.deepEqual(joined.map((result) => result.participant.displayName), ["Dana", "Noam"]);
  const returning = await performGuestTablePreview(db, first, input);
  assert.equal(returning.ownDisplayName, "Dana");
  assert.deepEqual([...returning.joinedGuests].sort(), ["Dana", "Noam"]);
  assert.equal(JSON.stringify(returning).includes("phone-two"), false);
  assert.equal(JSON.stringify(returning).includes(sessionId), false);
  const member = participants.doc(first.uid);
  assert.equal((await member.get()).get("language"), "ar");
  await assertRejects(performGuestJoin(db, first, { ...input, displayName: "Guest", language: "unknown" }), "invalid-argument");
  const again = await performGuestJoin(db, first, { ...input, displayName: "Changed", language: "fr" });
  assert.equal((await member.get()).get("language"), "ar");
  assert.equal(again.participant.language, "ar");
  const { saveGuestLanguage } = await import("./guestExperience.js");
  await saveGuestLanguage(db, first, { sessionId: again.session.id, language: "fr" });
  const resumed = await performGuestJoin(db, first, { ...input, resumeVisit: true });
  assert.equal(resumed.participant.displayName, "Dana");
  assert.equal(resumed.participant.language, "fr");
  await assertRejects(performGuestJoin(db, anonymous("new-phone"), { ...input, resumeVisit: true }), "failed-precondition");
  await assertRejects(performGuestJoin(db, first, input), "invalid-argument");
  assert.equal(again.participantCreated, false);
  assert.equal(again.participant.displayName, "Dana");
  assert.equal((await participants.get()).size, 2);
});

emulatorTest("preview returns restaurant voiceEnabled unless it is explicitly false", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const input = { publicToken: row.publicToken };
  const guest = anonymous("phone-voice");
  assert.equal((await performGuestTablePreview(db, guest, input)).voiceEnabled, true);
  await db.collection("restaurants").doc(row.restaurantId).update({ voiceEnabled: false });
  assert.equal((await performGuestTablePreview(db, guest, input)).voiceEnabled, false);
  await db.collection("restaurants").doc(row.restaurantId).update({ voiceEnabled: true });
  assert.equal((await performGuestTablePreview(db, guest, input)).voiceEnabled, true);
});

emulatorTest("rejects an unauthenticated join without creating a session", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  await assertRejects(performGuestJoin(db, null, { displayName: "Guest", publicToken: row.publicToken }), "unauthenticated");
  assert.equal((await openSessions(db, row.tableId)).length, 0);
});

emulatorTest("a valid token resolves to the server table and ignores client tenant ids", async () => {
  const db = emulatorDb();
  const row = place({ label: "12" });
  const other = place();
  await seedPlace(db, row);
  await seedPlace(db, other);
  const opened = await seat(db, row);
  const tableAfterOpen = (await db.collection("tables").doc(row.tableId).get()).data();
  const result = await performGuestJoin(db, anonymous("guest-real"), {
    displayName: "Guest",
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
  assert.equal(result.session.id, opened.sessionId);
  assert.equal(result.sessionCreated, false);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), tableAfterOpen);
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
  await assertRejects(performGuestJoin(db, anonymous("guest-unknown"), { displayName: "Guest", publicToken: unknown }), "not-found");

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

  await assertRejects(performGuestJoin(db, anonymous("g-revoked"), { displayName: "Guest", publicToken: revoked.publicToken }), "failed-precondition");
  await assert.rejects(
    performGuestJoin(db, anonymous("g-disabled"), { displayName: "Guest", publicToken: disabled.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("disabled"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-table"), { displayName: "Guest", publicToken: inactiveTable.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("table"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-branch"), { displayName: "Guest", publicToken: inactiveBranch.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("branch is not active"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-order"), { displayName: "Guest", publicToken: ineligibleBranch.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("not eligible"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-rest"), { displayName: "Guest", publicToken: inactiveRestaurant.publicToken }),
    (error) => error instanceof TableSessionError && error.message.includes("restaurant"),
  );
  await assert.rejects(
    performGuestJoin(db, anonymous("g-hierarchy"), { displayName: "Guest", publicToken: broken.publicToken }),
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

emulatorTest("a pointer at another table does not open this table or move the pointer", async () => {
  const db = emulatorDb();
  const row = place();
  const other = place();
  await seedPlace(db, row);
  await seedPlace(db, other);
  const foreign = await putSession(db, other, { tableLabel: "2", marker: "foreign-visit" });
  const foreignBefore = (await foreign.get()).data();
  const otherTableBefore = (await db.collection("tables").doc(other.tableId).get()).data();
  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: foreign.id });
  const parked = (await db.collection("tables").doc(row.tableId).get()).data();

  await assert.rejects(
    performGuestJoin(db, anonymous(`${row.tableId}-guest`), { displayName: "Guest", publicToken: row.publicToken }),
    (error) => error instanceof TableSessionError
      && error.code === "failed-precondition"
      && error.message === "Please ask staff to open the table.",
  );
  assert.equal((await openSessions(db, row.tableId)).length, 0);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), parked);
  assert.deepEqual((await foreign.get()).data(), foreignBefore);
  assert.deepEqual((await db.collection("tables").doc(other.tableId).get()).data(), otherTableBefore);

  const opened = await seat(db, row);
  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: foreign.id });
  const stillForeign = (await db.collection("tables").doc(row.tableId).get()).data();
  const reused = await performGuestJoin(db, anonymous(`${row.tableId}-next`), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal(reused.session.id, opened.sessionId);
  assert.equal(reused.sessionCreated, false);
  assert.equal(reused.session.tableId, row.tableId);
  assert.equal((await openSessions(db, row.tableId)).length, 1);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), stillForeign);
  assert.deepEqual((await foreign.get()).data(), foreignBefore);
  assert.equal((await openSessions(db, other.tableId))[0].id, foreign.id);
});

emulatorTest("the second guest joins the open session and a retry keeps the same participant", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const opened = await seat(db, row);
  const tableAfterOpen = (await db.collection("tables").doc(row.tableId).get()).data();
  const first = await performGuestJoin(db, anonymous("guest-a"), { displayName: "Guest", publicToken: row.publicToken });
  const again = await performGuestJoin(db, anonymous("guest-a"), { displayName: "Guest", publicToken: row.publicToken, participantId: "other" });
  const second = await performGuestJoin(db, anonymous("guest-b"), { displayName: "Guest", publicToken: row.publicToken });

  assert.equal(first.session.id, opened.sessionId);
  assert.equal(first.sessionCreated, false);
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
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), tableAfterOpen);
});

emulatorTest("a closed session stays closed until staff opens the next visit", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const opened = await seat(db, row);
  const first = await performGuestJoin(db, anonymous("guest-old"), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal(first.session.id, opened.sessionId);
  await db.collection("tableSessions").doc(first.session.id).update({
    status: "CLOSED",
    historyMarker: "visit-1",
    closedAt: Timestamp.now(),
  });
  const tableBefore = (await db.collection("tables").doc(row.tableId).get()).data();
  await assert.rejects(
    performGuestJoin(db, anonymous("guest-new"), { displayName: "Guest", publicToken: row.publicToken }),
    (error) => error instanceof TableSessionError
      && error.code === "failed-precondition"
      && error.message === "Please ask staff to open the table.",
  );

  const previous = await db.collection("tableSessions").doc(first.session.id).get();
  assert.equal(previous.data().status, "CLOSED");
  assert.equal(previous.data().historyMarker, "visit-1");
  const previousGuest = await db.collection("tableSessions").doc(first.session.id).collection("participants").doc("guest-old").get();
  assert.equal(previousGuest.exists, true);
  assert.equal((await openSessions(db, row.tableId)).length, 0);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), tableBefore);

  const next = await performOpenTableSession(db, `opener-${row.tableId}`, { tableId: row.tableId, guestLimit: 4 });
  assert.equal(next.sessionCreated, true);
  assert.notEqual(next.sessionId, first.session.id);
  assert.equal((await db.collection("tableSessions").doc(first.session.id).get()).data().status, "CLOSED");
  assert.equal((await db.collection("tableSessions").doc(first.session.id).get()).data().historyMarker, "visit-1");
  const open = await openSessions(db, row.tableId);
  assert.equal(open.length, 1);
  assert.equal(open[0].id, next.sessionId);
  const table = await db.collection("tables").doc(row.tableId).get();
  assert.equal(table.data().activeTableSessionId, next.sessionId);
  assert.equal(table.data().publicToken, row.publicToken);
  assert.equal(table.data().publicTokenState, "ACTIVE");
});

emulatorTest("a missing pointer reuses the existing open session", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const opened = await seat(db, row);
  const first = await performGuestJoin(db, anonymous(`${row.tableId}-first`), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal(first.session.id, opened.sessionId);
  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: null });
  const parked = (await db.collection("tables").doc(row.tableId).get()).data();

  const again = await performGuestJoin(db, anonymous(`${row.tableId}-second`), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal(again.session.id, first.session.id);
  assert.equal(again.sessionCreated, false);
  assert.equal(again.participantCreated, true);
  assert.equal(again.session.tableId, row.tableId);
  const open = await openSessions(db, row.tableId);
  assert.equal(open.length, 1);
  assert.equal(open[0].id, first.session.id);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), parked);
  assert.equal(parked.activeTableSessionId, null);
  const retry = await performGuestJoin(db, anonymous(`${row.tableId}-second`), { displayName: "Guest", publicToken: row.publicToken });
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
  const parked = (await db.collection("tables").doc(row.tableId).get()).data();

  const result = await performGuestJoin(db, anonymous(`${row.tableId}-stale`), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal(result.session.id, existing.id);
  assert.equal(result.sessionCreated, false);
  assert.equal(result.session.tableId, row.tableId);
  assert.equal(result.session.restaurantId, row.restaurantId);
  assert.equal(result.session.branchId, row.branchId);
  assert.notEqual(result.session.id, staleId);
  assert.equal((await openSessions(db, row.tableId)).length, 1);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), parked);
  assert.equal(parked.activeTableSessionId, staleId);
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
  const parked = (await db.collection("tables").doc(row.tableId).get()).data();

  const result = await performGuestJoin(db, anonymous(`${row.tableId}-closed-ptr`), { displayName: "Guest", publicToken: row.publicToken });
  assert.equal(result.session.id, open.id);
  assert.equal(result.sessionCreated, false);
  assert.equal(result.session.status, "OPEN");
  assert.deepEqual((await closed.get()).data(), closedBefore);
  assert.equal((await closed.get()).data().status, "CLOSED");
  const sessions = await openSessions(db, row.tableId);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].id, open.id);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), parked);
  assert.equal(parked.activeTableSessionId, closed.id);
});

emulatorTest("a guest join with no open session writes nothing", async () => {
  const db = emulatorDb();
  const row = place({ activeTableSessionId: null });
  await seedPlace(db, row);
  const closed = await putSession(db, row, { status: "CLOSED", marker: "previous" });
  const closedBefore = (await closed.get()).data();
  const orderRef = db.collection("orders").doc(id("order"));
  const paymentRef = db.collection("payments").doc(id("payment"));
  await orderRef.set({ tableId: row.tableId, tableSessionId: closed.id, marker: "order-keep", status: "SERVED" });
  await paymentRef.set({ tableId: row.tableId, tableSessionId: closed.id, marker: "payment-keep", status: "CAPTURED" });
  const orderBefore = (await orderRef.get()).data();
  const paymentBefore = (await paymentRef.get()).data();
  const tableBefore = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal((await openSessions(db, row.tableId)).length, 0);

  await assert.rejects(
    performGuestJoin(db, anonymous(`${row.tableId}-new-visit`), { displayName: "Guest", publicToken: row.publicToken }),
    (error) => error instanceof TableSessionError
      && error.code === "failed-precondition"
      && error.message === "Please ask staff to open the table.",
  );
  assert.equal((await openSessions(db, row.tableId)).length, 0);
  assert.deepEqual((await closed.get()).data(), closedBefore);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), tableBefore);
  assert.equal(tableBefore.activeTableSessionId, null);
  assert.equal(tableBefore.publicToken, row.publicToken);
  assert.deepEqual((await orderRef.get()).data(), orderBefore);
  assert.deepEqual((await paymentRef.get()).data(), paymentBefore);
  assert.equal((await closed.collection("participants").get()).size, 0);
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
  const tableBefore = (await db.collection("tables").doc(row.tableId).get()).data();

  await assert.rejects(
    performGuestJoin(db, anonymous(`${row.tableId}-ambiguous`), { displayName: "Guest", publicToken: row.publicToken }),
    (error) => error instanceof TableSessionError
      && error.code === "internal"
      && error.message.includes("Multiple OPEN sessions")
      && error.message.includes(row.tableId)
      && error.message.includes("Reconcile manually"),
  );
  assert.equal((await openSessions(db, row.tableId)).length, 2);
  assert.deepEqual((await first.get()).data(), firstBefore);
  assert.deepEqual((await second.get()).data(), secondBefore);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), tableBefore);
  assert.equal(tableBefore.activeTableSessionId, null);
  assert.equal((await first.collection("participants").get()).size, 0);
  assert.equal((await second.collection("participants").get()).size, 0);
  assert.equal((await db.collection("tableSessions").doc(row.tableId).get()).exists, false);
});

emulatorTest("simultaneous guest joins share the staff-opened session and do not create one", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const guests = ["g1", "g2", "g3", "g4", "g5", "g6"].map((suffix) => `${row.tableId}-${suffix}`);
  const closedBefore = (await db.collection("tables").doc(row.tableId).get()).data();
  const blocked = await Promise.allSettled(guests.map((uid) => performGuestJoin(db, anonymous(uid), { displayName: "Guest", publicToken: row.publicToken })));
  assert.equal(blocked.every((result) => result.status === "rejected" && result.reason.code === "failed-precondition"), true);
  assert.equal((await openSessions(db, row.tableId)).length, 0);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), closedBefore);

  const opened = await seat(db, row);
  const tableAfterOpen = (await db.collection("tables").doc(row.tableId).get()).data();
  const results = await Promise.all(guests.map((uid) => performGuestJoin(db, anonymous(uid), {
    displayName: "Guest",
    publicToken: row.publicToken,
    restaurantId: "client-restaurant",
    branchId: "client-branch",
    tableId: "client-table",
    sessionId: "client-session",
    participantId: "client-participant",
  })));
  const sessionIds = new Set(results.map((result) => result.session.id));
  assert.equal(sessionIds.size, 1);
  assert.equal(results.filter((result) => result.sessionCreated).length, 0);
  assert.equal(results[0].session.id, opened.sessionId);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), tableAfterOpen);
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
  await seat(db, row);
  const uid = `${row.tableId}-same`;
  const results = await Promise.all(Array.from({ length: 6 }, () => performGuestJoin(db, anonymous(uid), { displayName: "Guest", publicToken: row.publicToken })));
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
  const leftOpen = await seat(db, first);
  const rightOpen = await seat(db, second);
  const [left, right] = await Promise.all([
    Promise.all([1, 2, 3].map((n) => performGuestJoin(db, anonymous(`${first.tableId}-${n}`), { displayName: "Guest", publicToken: first.publicToken }))),
    Promise.all([1, 2, 3].map((n) => performGuestJoin(db, anonymous(`${second.tableId}-${n}`), { displayName: "Guest", publicToken: second.publicToken }))),
  ]);
  const leftId = left[0].session.id;
  const rightId = right[0].session.id;
  assert.notEqual(leftId, rightId);
  assert.equal(leftId, leftOpen.sessionId);
  assert.equal(rightId, rightOpen.sessionId);
  assert.equal(left.every((result) => result.session.id === leftId && result.sessionCreated === false), true);
  assert.equal(right.every((result) => result.session.id === rightId && result.sessionCreated === false), true);
  assert.equal((await openSessions(db, first.tableId)).length, 1);
  assert.equal((await openSessions(db, second.tableId)).length, 1);
  assert.equal((await openSessions(db, first.tableId))[0].data().restaurantId, first.restaurantId);
  assert.equal((await openSessions(db, second.tableId))[0].data().branchId, second.branchId);
});

async function staffUser(db, uid, profile) {
  await db.collection("users").doc(uid).set({ active: true, restaurantIds: [], restaurantId: null, branchId: null, ...profile });
}

emulatorTest("only an authorized active staff profile can open a table", async () => {
  const db = emulatorDb();
  const restaurantId = id("restaurant");
  const otherRestaurantId = id("restaurant");
  const branchId = id("branch");
  const otherBranchId = id("branch");
  const row = place({ restaurantId, branchId, label: "9" });
  const elsewhere = place({ restaurantId: otherRestaurantId, branchId: otherBranchId });
  await seedPlace(db, row);
  await seedPlace(db, elsewhere);
  await staffUser(db, "open-admin", { role: "PLATFORM_ADMIN" });
  await staffUser(db, "open-owner", { role: "RESTAURANT_OWNER", restaurantIds: [restaurantId] });
  await staffUser(db, "open-owner-other", { role: "RESTAURANT_OWNER", restaurantIds: [otherRestaurantId] });
  await staffUser(db, "open-manager", { role: "SHIFT_MANAGER", restaurantId, branchId });
  await staffUser(db, "open-manager-other", { role: "SHIFT_MANAGER", restaurantId, branchId: otherBranchId });
  await staffUser(db, "open-waiter", { role: "WAITER", restaurantId, branchId });
  await staffUser(db, "open-kitchen", { role: "KITCHEN_EMPLOYEE", restaurantId, branchId });
  await staffUser(db, "open-inactive", { role: "SHIFT_MANAGER", active: false, restaurantId, branchId });

  await assertRejects(performOpenTableSession(db, "", { tableId: row.tableId }), "unauthenticated");
  await assertRejects(performOpenTableSession(db, "missing-anon", { tableId: row.tableId, role: "PLATFORM_ADMIN" }), "permission-denied");
  await assertRejects(performOpenTableSession(db, "open-inactive", { tableId: row.tableId }), "permission-denied");
  await assertRejects(performOpenTableSession(db, "open-kitchen", { tableId: row.tableId, guestLimit: 2 }), "permission-denied");
  await assertRejects(performOpenTableSession(db, "open-waiter", { tableId: elsewhere.tableId, guestLimit: 2 }), "permission-denied");
  await assertRejects(performOpenTableSession(db, "open-manager", { tableId: row.tableId }), "invalid-argument");
  await assertRejects(performOpenTableSession(db, "open-owner-other", { tableId: row.tableId, restaurantId }), "permission-denied");
  await assertRejects(performOpenTableSession(db, "open-manager-other", { tableId: row.tableId, branchId }), "permission-denied");
  assert.equal((await openSessions(db, row.tableId)).length, 0);

  const waiterRow = place({ restaurantId, branchId, label: "11" });
  await seedPlace(db, waiterRow);
  await staffUser(db, "open-hostess", { role: "HOSTESS", restaurantId, branchId });
  await staffUser(db, "open-hostess-other", { role: "HOSTESS", restaurantId, branchId: otherBranchId });
  await assertRejects(performOpenTableSession(db, "open-waiter", { tableId: waiterRow.tableId, guestLimit: 3, role: "SHIFT_MANAGER" }), "permission-denied");
  assert.equal((await openSessions(db, waiterRow.tableId)).length, 0);
  const hostessRow = place({ restaurantId, branchId, label: "12" });
  await seedPlace(db, hostessRow);
  await assertRejects(performOpenTableSession(db, "open-hostess", { tableId: hostessRow.tableId, guestLimit: 5 }), "permission-denied");
  const station = id("hostess");
  await db.collection("stationDevices").doc(station).set({ active: true, restaurantId, branchId, mode: "HOSTESS" });
  const byHostess = await performOpenTableSession(db, station, { tableId: hostessRow.tableId, guestLimit: 5 });
  assert.equal(byHostess.sessionCreated, true);
  assert.equal((await db.collection("tableSessions").doc(byHostess.sessionId).get()).data().guestLimit, 5);
  await assertRejects(performOpenTableSession(db, "open-hostess-other", { tableId: hostessRow.tableId, guestLimit: 2 }), "permission-denied");

  const byManager = await performOpenTableSession(db, "open-manager", { tableId: row.tableId, restaurantId: "forged", role: "WAITER", guestLimit: 4 });
  assert.equal(byManager.sessionCreated, true);
  assert.equal(byManager.session.restaurantId, restaurantId);
  assert.equal(byManager.session.branchId, branchId);
  const repeated = await performOpenTableSession(db, "open-manager", { tableId: row.tableId });
  assert.equal(repeated.sessionCreated, false);
  assert.equal(repeated.sessionId, byManager.sessionId);
  assert.equal((await openSessions(db, row.tableId)).length, 1);

  const byOwner = await performOpenTableSession(db, "open-owner", { tableId: row.tableId });
  assert.equal(byOwner.sessionCreated, false);
  assert.equal(byOwner.sessionId, byManager.sessionId);
  await assertRejects(performOpenTableSession(db, "open-owner", { tableId: elsewhere.tableId }), "permission-denied");
  assert.equal((await openSessions(db, elsewhere.tableId)).length, 0);

  const byAdmin = await performOpenTableSession(db, "open-admin", { tableId: elsewhere.tableId, restaurantId, branchId, guestLimit: 4 });
  assert.equal(byAdmin.sessionCreated, true);
  assert.equal(byAdmin.session.restaurantId, otherRestaurantId);
  assert.equal(byAdmin.session.branchId, otherBranchId);
  assert.equal((await db.collection("tables").doc(elsewhere.tableId).get()).data().activeTableSessionId, byAdmin.sessionId);
});

emulatorTest("staff open is idempotent, repairs only the pointer, and refuses a split visit", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const opener = `owner-open-${row.tableId}`;
  await staffUser(db, opener, { role: "RESTAURANT_OWNER", restaurantIds: [row.restaurantId] });
  const tableBefore = (await db.collection("tables").doc(row.tableId).get()).data();

  const first = await performOpenTableSession(db, opener, { tableId: row.tableId, guestLimit: 4 });
  assert.equal(first.sessionCreated, true);
  const created = await db.collection("tableSessions").doc(first.sessionId).get();
  assert.equal(created.data().status, "OPEN");
  assert.equal(created.data().outstandingMinor, 0);
  assert.equal(created.data().paidMinor, 0);
  assert.equal(created.data().currency, "ILS");
  assert.equal(created.data().closedAt, null);
  const again = await performOpenTableSession(db, opener, { tableId: row.tableId });
  assert.equal(again.sessionCreated, false);
  assert.equal(again.sessionId, first.sessionId);
  assert.equal((await openSessions(db, row.tableId)).length, 1);
  assert.deepEqual((await created.ref.get()).data(), created.data());

  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: null });
  const repaired = await performOpenTableSession(db, opener, { tableId: row.tableId });
  assert.equal(repaired.sessionCreated, false);
  assert.equal(repaired.sessionId, first.sessionId);
  const repairedTable = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(repairedTable.activeTableSessionId, first.sessionId);
  assert.equal(repairedTable.publicToken, tableBefore.publicToken);
  assert.equal(repairedTable.publicTokenState, tableBefore.publicTokenState);
  assert.deepEqual((await created.ref.get()).data(), created.data());

  const staleId = id("stale");
  await db.collection("tables").doc(row.tableId).update({ activeTableSessionId: staleId });
  const staleRepair = await performOpenTableSession(db, opener, { tableId: row.tableId });
  assert.equal(staleRepair.sessionId, first.sessionId);
  assert.equal(staleRepair.sessionCreated, false);
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().activeTableSessionId, first.sessionId);
  assert.equal((await db.collection("tableSessions").doc(staleId).get()).exists, false);

  const closed = await putSession(db, row, { status: "CLOSED", marker: "history-stays" });
  const closedBefore = (await closed.get()).data();
  await db.collection("tableSessions").doc(first.sessionId).update({ status: "CLOSED", historyMarker: "staff-closed" });
  const next = await performOpenTableSession(db, opener, { tableId: row.tableId, guestLimit: 4 });
  assert.equal(next.sessionCreated, true);
  assert.notEqual(next.sessionId, first.sessionId);
  assert.equal((await db.collection("tableSessions").doc(first.sessionId).get()).data().status, "CLOSED");
  assert.equal((await db.collection("tableSessions").doc(first.sessionId).get()).data().historyMarker, "staff-closed");
  assert.deepEqual((await closed.get()).data(), closedBefore);
  assert.equal((await openSessions(db, row.tableId)).length, 1);
  const tokenTable = (await db.collection("tables").doc(row.tableId).get()).data();
  assert.equal(tokenTable.publicToken, row.publicToken);
  assert.equal(tokenTable.publicTokenState, "ACTIVE");
  assert.equal(tokenTable.activeTableSessionId, next.sessionId);

  const extra = await putSession(db, row, { marker: "second-open" });
  const extraBefore = (await extra.get()).data();
  const nextBefore = (await db.collection("tableSessions").doc(next.sessionId).get()).data();
  const splitTable = (await db.collection("tables").doc(row.tableId).get()).data();
  await assert.rejects(
    performOpenTableSession(db, opener, { tableId: row.tableId }),
    (error) => error instanceof TableSessionError && error.code === "internal" && error.message.includes("Multiple OPEN sessions"),
  );
  assert.deepEqual((await extra.get()).data(), extraBefore);
  assert.deepEqual((await db.collection("tableSessions").doc(next.sessionId).get()).data(), nextBefore);
  assert.deepEqual((await db.collection("tables").doc(row.tableId).get()).data(), splitTable);
  assert.equal((await openSessions(db, row.tableId)).length, 2);
});

emulatorTest("two concurrent first opens leave one open session", async () => {
  const db = emulatorDb();
  const row = place();
  await seedPlace(db, row);
  const opener = `race-${row.tableId}`;
  await staffUser(db, opener, { role: "SHIFT_MANAGER", restaurantId: row.restaurantId, branchId: row.branchId });
  const results = await Promise.all(Array.from({ length: 8 }, () => performOpenTableSession(db, opener, { tableId: row.tableId, guestLimit: 4 })));
  assert.equal(new Set(results.map((result) => result.sessionId)).size, 1);
  assert.equal(results.filter((result) => result.sessionCreated).length, 1);
  assert.equal((await openSessions(db, row.tableId)).length, 1);
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().activeTableSessionId, results[0].sessionId);
  assert.equal((await db.collection("tables").doc(row.tableId).get()).data().publicToken, row.publicToken);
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
  const opened = await performOpenTableSession(db, "owner-a", { tableId, restaurantId: "client-restaurant", role: "WAITER", guestLimit: 4 });
  const afterOpen = (await db.collection("tables").doc(tableId).get()).data();
  assert.equal(afterOpen.publicToken, issued.publicToken);
  assert.equal(afterOpen.publicTokenState, "ACTIVE");
  assert.equal(opened.sessionCreated, true);
  const joined = await performGuestJoin(db, anonymous("guest-issued"), { displayName: "Guest", publicToken: issued.publicToken });
  assert.equal(joined.session.id, opened.sessionId);
  assert.equal(joined.sessionCreated, false);
  assert.equal(joined.session.tableId, tableId);
  assert.equal(joined.session.branchId, branchId);

  for (const uid of ["manager-a", "admin-a", "owner-b", "owner-inactive", "waiter-a", "kitchen-a"]) {
    for (const action of ["issue", "enable", "disable", "revoke"]) {
      await assertRejects(performIssueTableEntryToken(db, uid, { tableId, action, role: "RESTAURANT_OWNER" }), "permission-denied");
    }
  }
  assert.equal((await db.collection("tables").doc(tableId).get()).data().publicToken, issued.publicToken);
  await performIssueTableEntryToken(db, "owner-a", { tableId, action: "disable" });
  const disabledLogs = await auditsFor(db, tableId);
  assert.equal(disabledLogs.length, 3);
  assertAudit(disabledLogs.find((row) => row.action === "TABLE_ENTRY_TOKEN_DISABLED"), {
    action: "TABLE_ENTRY_TOKEN_DISABLED",
    actorId: "owner-a",
    actorRole: "RESTAURANT_OWNER",
    restaurantId,
    branchId,
    tableId,
    tableLabel: "4",
  }, issued.publicToken);
  await assertRejects(performGuestJoin(db, anonymous("guest-issued"), { displayName: "Guest", publicToken: issued.publicToken }), "failed-precondition");
  const stillThere = await db.collection("tableSessions").doc(joined.session.id).collection("participants").doc("guest-issued").get();
  assert.equal(stillThere.exists, true);

  await performIssueTableEntryToken(db, "owner-a", { tableId, action: "enable" });
  assert.equal((await auditsFor(db, tableId)).some((row) => row.action === "TABLE_ENTRY_TOKEN_ENABLED" && row.actorId === "owner-a"), true);
  const rejoined = await performGuestJoin(db, anonymous("guest-issued"), { displayName: "Guest", publicToken: issued.publicToken });
  assert.equal(rejoined.session.id, joined.session.id);
  assert.equal(rejoined.participantCreated, false);

  await performIssueTableEntryToken(db, "owner-a", { tableId, action: "revoke" });
  await assertRejects(performGuestJoin(db, anonymous("guest-next"), { displayName: "Guest", publicToken: issued.publicToken }), "failed-precondition");
  const beforeFailedEnable = (await auditsFor(db, tableId)).length;
  await assertRejects(performIssueTableEntryToken(db, "owner-a", { tableId, action: "enable" }), "failed-precondition");
  assert.equal((await auditsFor(db, tableId)).length, beforeFailedEnable);
  assert.equal((await auditsFor(db, tableId)).some((row) => row.action === "TABLE_ENTRY_TOKEN_REVOKED" && row.actorRole === "RESTAURANT_OWNER"), true);

  const rotated = await performIssueTableEntryToken(db, "owner-a", { tableId, action: "issue" });
  assert.notEqual(rotated.publicToken, issued.publicToken);
  await assertRejects(performGuestJoin(db, anonymous("guest-old-token"), { displayName: "Guest", publicToken: issued.publicToken }), "not-found");
  const afterRotation = await performGuestJoin(db, anonymous("guest-rotated"), { displayName: "Guest", publicToken: rotated.publicToken });
  assert.equal(afterRotation.session.id, joined.session.id);
  assert.equal((await openSessions(db, tableId)).length, 1);
  const replaced = (await auditsFor(db, tableId)).filter((row) => row.action === "TABLE_ENTRY_TOKEN_REPLACED");
  assert.equal(replaced.length, 1);
  assertAudit(replaced[0], {
    action: "TABLE_ENTRY_TOKEN_REPLACED",
    actorId: "owner-a",
    actorRole: "RESTAURANT_OWNER",
    restaurantId,
    branchId,
    tableId,
    tableLabel: "4",
  }, rotated.publicToken);

  const otherIssued = await performIssueTableEntryToken(db, "owner-a", { tableId: otherTableId });
  const otherOpened = await performOpenTableSession(db, "admin-a", { tableId: otherTableId, guestLimit: 4 });
  assert.equal((await db.collection("tables").doc(otherTableId).get()).data().publicToken, otherIssued.publicToken);
  const otherJoin = await performGuestJoin(db, anonymous("guest-other-table"), { displayName: "Guest", publicToken: otherIssued.publicToken });
  assert.equal(otherJoin.session.id, otherOpened.sessionId);
  assert.equal(otherJoin.session.tableId, otherTableId);
  assert.notEqual(otherJoin.session.id, joined.session.id);

  await assertRejects(performIssueTableEntryToken(db, "admin-a", { tableId: otherTableId, action: "issue" }), "permission-denied");
  const otherRotated = await performIssueTableEntryToken(db, "owner-a", { tableId: otherTableId, action: "issue" });
  assert.notEqual(otherRotated.publicToken, otherIssued.publicToken);
  const adminLogs = (await auditsFor(db, otherTableId)).filter((row) => row.actorRole === "PLATFORM_ADMIN");
  assert.equal(adminLogs.some((row) => row.action === "TABLE_ENTRY_TOKEN_REPLACED"), false);
  const replacements = (await auditsFor(db, otherTableId)).filter((row) => row.action === "TABLE_ENTRY_TOKEN_REPLACED");
  assert.equal(replacements.length, 1);
  assert.equal(replacements[0].branchId, otherBranchId);
  assert.equal(JSON.stringify(replacements[0]).includes(otherRotated.publicToken), false);
  assert.equal(adminLogs.some((row) => row.action === "TABLE_SESSION_OPENED"), true);
  await assertRejects(performGuestJoin(db, anonymous("guest-other-old"), { displayName: "Guest", publicToken: otherIssued.publicToken }), "not-found");
});
