import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import test from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { createStationInvite, deviceMatches, getStationAppearance, listStationDevices, redeemStationInvite, revokeStationDevice } from "./stationDevices.js";

const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (emulator && !getApps().length) initializeApp({ projectId: "demo-voice-iot-waiter" });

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
