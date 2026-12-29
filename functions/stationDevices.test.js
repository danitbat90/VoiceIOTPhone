import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { performGetSeatingBoard } from "./seating.js";
import { createStationInvite, deviceMatches, getStationAppearance, listStationDevices, redeemStationInvite, revokeStationDevice } from "./stationDevices.js";

const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (emulator && !getApps().length) initializeApp({ projectId: "demo-voice-iot-waiter" });

test("a paired hostess can load the board until revoked; a personal worker cannot claim station rights", { skip: !emulator }, async () => {
  const db = getFirestore();
  const scope = { restaurantId: randomUUID(), branchId: randomUUID(), mode: "HOSTESS" };
  const manager = { uid: randomUUID(), token: { firebase: { sign_in_provider: "password" } } };
  const legacy = { uid: randomUUID(), token: manager.token };
  const device = { uid: randomUUID(), token: { firebase: { sign_in_provider: "anonymous" } } };
  await Promise.all([
    db.collection("branches").doc(scope.branchId).set({ restaurantId: scope.restaurantId, active: true }),
    db.collection("users").doc(manager.uid).set({ ...scope, active: true, role: "SHIFT_MANAGER" }),
    db.collection("users").doc(legacy.uid).set({ ...scope, active: true, role: "HOSTESS" }),
  ]);
  await assert.rejects(createStationInvite(db, legacy, scope), { code: "permission-denied" });
  const invite = await createStationInvite(db, manager, scope);
  await assert.rejects(redeemStationInvite(db, { ...device, uid: legacy.uid }, invite), { code: "permission-denied" });
  await redeemStationInvite(db, device, invite);
  assert.equal((await performGetSeatingBoard(db, device.uid, scope)).canManageWaitlist, true);
  assert.equal((await performGetSeatingBoard(db, manager.uid, scope)).canManageWaitlist, false);
  await revokeStationDevice(db, manager, { deviceId: device.uid });
  await assert.rejects(performGetSeatingBoard(db, device.uid, scope), { code: "permission-denied" });
});

test("station invitations are branch-scoped, expire, can only be redeemed once, and allow revocation", { skip: !emulator }, async () => {
  const db = getFirestore();
  const restaurantId = randomUUID();
  const branchId = randomUUID();
  const stationId = randomUUID();
  const manager = { uid: randomUUID(), token: { firebase: { sign_in_provider: "password" } } };
  const device = () => ({ uid: randomUUID(), token: { firebase: { sign_in_provider: "anonymous" } } });
  const first = device();
  const second = device();
  await Promise.all([
    db.collection("users").doc(manager.uid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId }),
    db.collection("branches").doc(branchId).set({ restaurantId, active: true }),
    db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, status: "ACTIVE" }),
  ]);
  const scope = { restaurantId, branchId, stationId, mode: "KITCHEN" };
  await assert.rejects(createStationInvite(db, first, scope), { code: "permission-denied" });
  await assert.rejects(createStationInvite(db, manager, { ...scope, branchId: randomUUID() }), { code: "permission-denied" });

  const { secret } = await createStationInvite(db, manager, scope);
  await assert.rejects(redeemStationInvite(db, manager, { secret }), { code: "permission-denied" });
  assert.deepEqual(await redeemStationInvite(db, first, { secret }), { ok: true });
  await assert.rejects(redeemStationInvite(db, second, { secret }), { code: "failed-precondition" });
  const [{ id, mode }] = (await listStationDevices(db, manager, scope)).devices;
  assert.equal(mode, "KITCHEN");
  assert.equal(id, first.uid);
  assert.equal((await listStationDevices(db, manager, scope)).devices[0].online, true);
  await db.collection("stationDevices").doc(id).update({ lastSeenAt: Timestamp.fromMillis(1) });
  assert.equal((await listStationDevices(db, manager, scope)).devices[0].online, false);
  await getStationAppearance(db, first);
  assert.equal((await listStationDevices(db, manager, scope)).devices[0].online, true);
  const readDevice = async () => (await db.collection("stationDevices").doc(first.uid).get()).data();
  assert.equal(deviceMatches(await readDevice(), "KITCHEN", restaurantId, branchId), true);
  assert.equal(deviceMatches(await readDevice(), "BAR", restaurantId, branchId), false);
  await assert.rejects(revokeStationDevice(db, first, { deviceId: id }), { code: "permission-denied" });
  await revokeStationDevice(db, manager, { deviceId: id });
  await assert.rejects(getStationAppearance(db, first), { code: "permission-denied" });
  assert.equal(deviceMatches(await readDevice(), "KITCHEN", restaurantId, branchId), false);
  assert.deepEqual((await listStationDevices(db, manager, scope)).devices, []);

  const expired = await createStationInvite(db, manager, scope);
  const hash = createHash("sha256").update(expired.secret).digest("hex");
  await db.collection("stationInvites").doc(hash).update({ expiresAt: Timestamp.fromMillis(1) });
  await assert.rejects(redeemStationInvite(db, second, { secret: expired.secret }), { code: "failed-precondition" });
});

test("replacement ends old station access and unused invites without dropping tickets", { skip: !emulator }, async () => {
  const db = getFirestore();
  const restaurantId = randomUUID();
  const branchId = randomUUID();
  const stationId = randomUUID();
  const manager = { uid: randomUUID(), token: { firebase: { sign_in_provider: "password" } } };
  const first = { uid: randomUUID(), token: { firebase: { sign_in_provider: "anonymous" } } };
  const second = { uid: randomUUID(), token: { firebase: { sign_in_provider: "anonymous" } } };
  await Promise.all([
    db.collection("users").doc(manager.uid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId }),
    db.collection("branches").doc(branchId).set({ restaurantId, active: true }),
    db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, status: "ACTIVE" }),
    db.collection("preparationTasks").doc("ticket-keep").set({
      restaurantId, branchId, preparationStationId: stationId, status: "PENDING", nameSnapshot: "Steak",
    }),
  ]);
  const scope = { restaurantId, branchId, stationId, mode: "KITCHEN" };
  const original = await createStationInvite(db, manager, scope);
  await redeemStationInvite(db, first, original);
  const unused = await createStationInvite(db, manager, scope);
  await assert.rejects(createStationInvite(db, manager, { ...scope, replace: true }), { code: "permission-denied" });
  const owner = { ...manager, uid: randomUUID() };
  await db.collection("users").doc(owner.uid).set({ active: true, role: "RESTAURANT_OWNER", restaurantIds: [restaurantId] });
  const replaced = await createStationInvite(db, owner, { ...scope, replace: true });
  await assert.rejects(getStationAppearance(db, first), { code: "permission-denied" });
  await assert.rejects(redeemStationInvite(db, second, { secret: unused.secret }), { code: "failed-precondition" });
  await redeemStationInvite(db, second, replaced);
  assert.equal((await getStationAppearance(db, second)).themeId, null);
  assert.equal((await db.collection("preparationTasks").doc("ticket-keep").get()).data().status, "PENDING");
  assert.deepEqual((await listStationDevices(db, manager, scope)).devices.map((device) => device.id), [second.uid]);
});

test("persistent station addresses are scoped, reusable, stable, and atomically rotated", { skip: !emulator }, async () => {
  const db = getFirestore();
  const restaurantId = randomUUID();
  const branchId = randomUUID();
  const stationId = randomUUID();
  const scope = { restaurantId, branchId, stationId, mode: "KITCHEN", persistent: true };
  const manager = { uid: randomUUID(), token: { firebase: { sign_in_provider: "password" } } };
  const outsider = { ...manager, uid: randomUUID() };
  const device = () => ({ uid: randomUUID(), token: { firebase: { sign_in_provider: "anonymous" } } });
  const [first, second, third] = [device(), device(), device()];
  await Promise.all([
    db.collection("users").doc(manager.uid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId }),
    db.collection("users").doc(outsider.uid).set({ active: true, role: "SHIFT_MANAGER", restaurantId, branchId: randomUUID() }),
    db.collection("branches").doc(branchId).set({ restaurantId, active: true }),
    db.collection("preparationStations").doc(stationId).set({ restaurantId, branchId, status: "ACTIVE" }),
  ]);
  const [link, concurrent] = await Promise.all([createStationInvite(db, manager, scope), createStationInvite(db, manager, scope)]);
  assert.equal(concurrent.secret, link.secret);
  await assert.rejects(createStationInvite(db, outsider, scope), { code: "permission-denied" });
  await redeemStationInvite(db, first, link);
  await redeemStationInvite(db, second, link);
  assert.equal((await listStationDevices(db, manager, scope)).devices.length, 2);
  await revokeStationDevice(db, manager, { deviceId: first.uid });
  await assert.rejects(redeemStationInvite(db, first, link), { code: "permission-denied" });
  await assert.rejects(createStationInvite(db, manager, { ...scope, replace: true }), { code: "permission-denied" });
  const owner = { ...manager, uid: randomUUID() };
  await db.collection("users").doc(owner.uid).set({ active: true, role: "RESTAURANT_OWNER", restaurantIds: [restaurantId] });
  const replacement = await createStationInvite(db, owner, { ...scope, replace: true });
  assert.notEqual(replacement.secret, link.secret);
  await assert.rejects(getStationAppearance(db, second), { code: "permission-denied" });
  await assert.rejects(redeemStationInvite(db, third, link), { code: "failed-precondition" });
  assert.equal((await createStationInvite(db, manager, scope)).secret, replacement.secret);
  await redeemStationInvite(db, third, replacement);
  assert.deepEqual((await listStationDevices(db, manager, scope)).devices.map(row => row.id), [third.uid]);
});
