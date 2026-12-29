import { createHash, randomBytes } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { TableSessionError } from "./tableSession.js";
import { callerCanOperate } from "./agent/canonicalOrder.js";
import { staffProfileFor } from "./staffMemberships.js";
import { storedStationType } from "./stationType.js";

function fail(code, message) { throw new TableSessionError(code, message); }
export const STATION_OFFLINE_MS = 60_000;
const MODES = ["KITCHEN", "BAR", "RUNNERS", "HOSTESS"];
const digest = (secret) => createHash("sha256").update(secret).digest("hex");
const cleanId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,180}$/.test(value) ? value : "";

export function activeDevice(snapshot, mode) {
  const device = snapshot?.data();
  return device?.active === true && (!mode || device.mode === mode) ? device : null;
}

export function deviceMatches(device, mode, restaurantId, branchId) {
  return Boolean(device && device.active === true && device.mode === mode
    && device.restaurantId === restaurantId && device.branchId === branchId);
}

function assertManager(auth, account, restaurantId, branchId) {
  const profile = staffProfileFor(account, restaurantId);
  if (!auth?.uid || auth.token?.firebase?.sign_in_provider === "anonymous"
    || !["RESTAURANT_OWNER", "SHIFT_MANAGER"].includes(profile?.role)
    || !callerCanOperate(profile, restaurantId, branchId)) {
    fail("permission-denied", "A manager for this branch is required.");
  }
  return profile;
}

export async function createStationInvite(db, auth, data) {
  const uid = cleanId(auth?.uid);
  const restaurantId = cleanId(data?.restaurantId);
  const branchId = cleanId(data?.branchId);
  const mode = data?.mode;
  const stationId = cleanId(data?.stationId);
  const preparation = mode === "KITCHEN" || mode === "BAR";
  if (!uid || !restaurantId || !branchId || !MODES.includes(mode) || (preparation && !stationId)) {
    fail("invalid-argument", "Select a branch and station.");
  }
  const replace = data?.replace === true;
  const persistent = data?.persistent === true;
  const secret = randomBytes(32).toString("hex");
  const assignedStation = preparation ? stationId : null;
  // Deterministic private lookup serializes concurrent requests for the
  // permanent station URL. The invite lookup itself remains a SHA256 hash.
  const linkRef = db.collection("stationLinkKeys").doc(digest(JSON.stringify([restaurantId, branchId, mode, assignedStation])));
  return db.runTransaction(async (tx) => {
    const [profile, branch, station, existingLink] = await Promise.all([
      tx.get(db.collection("users").doc(uid)),
      tx.get(db.collection("branches").doc(branchId)),
      preparation ? tx.get(db.collection("preparationStations").doc(stationId)) : null,
      tx.get(linkRef),
    ]);
    const manager = assertManager(auth, profile.data(), restaurantId, branchId);
    if (replace && manager.role !== "RESTAURANT_OWNER") {
      fail("permission-denied", "Only a restaurant owner can replace a station link.");
    }
    if (branch.data()?.restaurantId !== restaurantId || branch.data()?.active === false || (preparation
      && (station.data()?.restaurantId !== restaurantId || station.data()?.branchId !== branchId))) {
      fail("failed-precondition", "This station is unavailable.");
    }
    const stationType = preparation ? storedStationType(station.data()?.stationType) : null;
    if (stationType && stationType !== mode) {
      fail("failed-precondition", "This station uses a different display type.");
    }
    if (persistent && !replace && existingLink.exists) {
      const previous = existingLink.data()?.secret;
      if (typeof previous === "string" && /^[a-f0-9]{64}$/.test(previous)) {
        const invite = (await tx.get(db.collection("stationInvites").doc(digest(previous)))).data();
        if (invite?.persistent === true && invite.restaurantId === restaurantId && invite.branchId === branchId
          && invite.mode === mode && (invite.stationId ?? null) === assignedStation) return { secret: previous };
      }
    }
    if (replace) {
      const [devices, invites] = await Promise.all([
        tx.get(db.collection("stationDevices").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId)),
        tx.get(db.collection("stationInvites").where("restaurantId", "==", restaurantId)),
      ]);
      for (const doc of devices.docs) {
        const device = doc.data();
        if (device.active === true && device.mode === mode && (device.stationId ?? null) === assignedStation) {
          tx.update(doc.ref, { active: false, revokedAt: FieldValue.serverTimestamp() });
        }
      }
      for (const doc of invites.docs) {
        const invite = doc.data();
        if (invite.branchId === branchId && invite.mode === mode && (invite.stationId ?? null) === assignedStation) {
          tx.delete(doc.ref);
        }
      }
      if (!persistent && existingLink.exists) tx.delete(linkRef);
    }
    tx.create(db.collection("stationInvites").doc(digest(secret)), {
      restaurantId, branchId, mode, stationId: assignedStation,
      ...(persistent ? { persistent: true } : { expiresAt: Timestamp.fromMillis(Date.now() + 10 * 60 * 1000) }),
    });
    if (persistent) tx.set(linkRef, { restaurantId, branchId, mode, stationId: assignedStation, secret });
    return { secret };
  });
}

export async function redeemStationInvite(db, auth, data) {
  const uid = cleanId(auth?.uid);
  const secret = data?.secret;
  if (!uid || auth.token?.firebase?.sign_in_provider !== "anonymous") fail("permission-denied", "Device sign-in is required.");
  if (typeof secret !== "string" || !/^[a-f0-9]{64}$/.test(secret)) fail("invalid-argument", "Invalid station link.");
  return db.runTransaction(async (tx) => {
    const inviteRef = db.collection("stationInvites").doc(digest(secret));
    const deviceRef = db.collection("stationDevices").doc(uid);
    const [snap, deviceSnap, userSnap] = await Promise.all([
      tx.get(inviteRef), tx.get(deviceRef), tx.get(db.collection("users").doc(uid)),
    ]);
    if (userSnap.exists) fail("permission-denied", "A station requires a dedicated device identity.");
    const invite = snap.data();
    if (!invite || (invite.persistent !== true && !(invite.expiresAt?.toMillis() > Date.now()))) fail("failed-precondition", "This station link has expired or was used.");
    if (activeDevice(deviceSnap)) fail("failed-precondition", "This browser is already assigned to a station.");
    const { restaurantId, branchId, mode, stationId } = invite;
    const [branch, station] = await Promise.all([
      tx.get(db.collection("branches").doc(branchId)),
      stationId ? tx.get(db.collection("preparationStations").doc(stationId)) : null,
    ]);
    if (branch.data()?.restaurantId !== restaurantId || branch.data()?.active === false
      || (stationId && (station.data()?.restaurantId !== restaurantId || station.data()?.branchId !== branchId))) {
      fail("failed-precondition", "This station is unavailable.");
    }
    if (invite.persistent === true && deviceSnap.data()?.revokedAt && deviceSnap.data()?.stationCredentialId === inviteRef.id) {
      fail("permission-denied", "This tablet was disconnected. Ask a manager to replace the station link.");
    }
    tx.set(deviceRef, { restaurantId, branchId, mode, stationId, active: true, stationCredentialId: inviteRef.id,
      pairedAt: FieldValue.serverTimestamp(), lastSeenAt: FieldValue.serverTimestamp() });
    if (invite.persistent !== true) tx.delete(inviteRef);
    return { ok: true };
  });
}

export async function listStationDevices(db, auth, data) {
  const uid = cleanId(auth?.uid);
  const restaurantId = cleanId(data?.restaurantId);
  const branchId = cleanId(data?.branchId);
  if (!uid || !restaurantId || !branchId) fail("invalid-argument", "Select a branch.");
  const profile = await db.collection("users").doc(uid).get();
  assertManager(auth, profile.data(), restaurantId, branchId);
  const devices = await db.collection("stationDevices").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId).get();
  const now = Date.now();
  return { devices: devices.docs.filter((doc) => doc.data().active === true).map((doc) => {
    const device = doc.data();
    const lastSeenMs = (device.lastSeenAt ?? device.pairedAt)?.toMillis?.() ?? null;
    return { id: doc.id, mode: device.mode, stationId: device.stationId,
      lastSeenMs, online: lastSeenMs !== null && now - lastSeenMs < STATION_OFFLINE_MS };
  }) };
}

export async function revokeStationDevice(db, auth, data) {
  const deviceId = cleanId(data?.deviceId);
  const uid = cleanId(auth?.uid);
  if (!deviceId || !uid) fail("invalid-argument", "Select a station device.");
  return db.runTransaction(async (tx) => {
    const ref = db.collection("stationDevices").doc(deviceId);
    const [device, profile] = await Promise.all([tx.get(ref), tx.get(db.collection("users").doc(uid))]);
    const station = device.data();
    if (!station) fail("not-found", "Station device was not found.");
    assertManager(auth, profile.data(), station.restaurantId, station.branchId);
    tx.update(ref, { active: false, revokedAt: FieldValue.serverTimestamp() });
    return { ok: true };
  });
}


export async function getStationAppearance(db, auth) {
  const uid = cleanId(auth?.uid);
  if (!uid || auth.token?.firebase?.sign_in_provider !== "anonymous") fail("permission-denied", "Device sign-in is required.");
  const ref = db.collection("stationDevices").doc(uid);
  return db.runTransaction(async (tx) => {
    const device = activeDevice(await tx.get(ref));
    if (!device) fail("permission-denied", "This station device is not active.");
    const restaurant = (await tx.get(db.collection("restaurants").doc(device.restaurantId))).data() ?? {};
    tx.update(ref, { lastSeenAt: FieldValue.serverTimestamp() });
    return { themeId: restaurant.themeId ?? null, stationTimers: restaurant.stationTimers ?? null,
      stationDisplayLanguage: ["he", "en", "ar"].includes(restaurant.stationDisplayLanguage) ? restaurant.stationDisplayLanguage : "he" };
  });
}
