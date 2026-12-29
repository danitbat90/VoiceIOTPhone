import { createHash, randomBytes } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { loadBranchIncidents } from "./branchIncidents.js";
import { STATION_OFFLINE_MS } from "./stationDevices.js";
import { staffProfileFor } from "./staffMemberships.js";

const COLLECTION = "managerPushSubscriptions";
const LEASE_MS = 16 * 60 * 60 * 1000;
const SEND_RETRY_MS = 2 * 60 * 1000;
const MAX_PER_DEVICE = 8;
const id = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,180}$/.test(value) ? value : "";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const millis = (value) => value?.toMillis?.() ?? Number(value || 0);
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const locales = new Set(["he", "en", "ar", "ru"]);

export function managerPushEnabled(env = process.env) {
  return env.GAIA_MANAGER_PUSH_ENABLED === "true" && !env.FIRESTORE_EMULATOR_HOST
    && env.FUNCTIONS_EMULATOR !== "true" && !String(env.GCLOUD_PROJECT ?? "").startsWith("demo-");
}

export function mayReceiveManagerPush(account, scope) {
  const profile = staffProfileFor(account, scope.restaurantId);
  return profile?.active === true && profile.role === "SHIFT_MANAGER"
    && profile.restaurantId === scope.restaurantId && profile.branchId === scope.branchId;
}

function scopeOf(input) {
  const restaurantId = id(input?.restaurantId);
  const branchId = id(input?.branchId);
  if (!restaurantId || !branchId) fail("invalid-argument", "A restaurant and branch are required.");
  return { restaurantId, branchId };
}

async function authorize(db, auth, scope) {
  const uid = id(auth?.uid);
  if (!uid || auth.token?.firebase?.sign_in_provider === "anonymous") fail("permission-denied", "Manager sign-in required.");
  const [profile, branch, restaurant] = await Promise.all([
    db.collection("users").doc(uid).get(), db.collection("branches").doc(scope.branchId).get(),
    db.collection("restaurants").doc(scope.restaurantId).get(),
  ]);
  if (!mayReceiveManagerPush(profile.data(), scope) || branch.data()?.restaurantId !== scope.restaurantId
    || branch.data()?.active === false || !restaurant.exists || restaurant.data()?.active === false) {
    fail("permission-denied", "Manager access to this branch is required.");
  }
  return uid;
}

export async function managerPushStatus(db, auth, input) {
  await authorize(db, auth, scopeOf(input));
  return { enabled: managerPushEnabled() };
}

/** FCM registration is deliberately explicit and scoped to a single logged-in manager and branch. */
export async function registerManagerPush(db, auth, input, { enabled = managerPushEnabled(), nowMs = Date.now() } = {}) {
  if (!enabled) fail("failed-precondition", "Background manager alerts are not configured.");
  const scope = scopeOf(input);
  const uid = await authorize(db, auth, scope);
  const token = typeof input?.token === "string" ? input.token.trim() : "";
  if (token.length < 20 || token.length > 4096 || !/^[A-Za-z0-9:_-]+$/.test(token)) {
    fail("invalid-argument", "Invalid device registration.");
  }
  const language = locales.has(input?.language) ? input.language : "he";
  const subscriptionId = hash(token);
  const ref = db.collection(COLLECTION).doc(subscriptionId);
  const leaseId = await db.runTransaction(async (tx) => {
    const old = (await tx.get(ref)).data();
    const profile = (await tx.get(db.collection("users").doc(uid))).data();
    if (!mayReceiveManagerPush(profile, scope)) fail("permission-denied", "Manager access has changed.");
    const same = old?.uid === uid && old.restaurantId === scope.restaurantId && old.branchId === scope.branchId;
    const binding = same && /^[a-f0-9]{64}$/.test(old.leaseId ?? "") ? old.leaseId : randomBytes(32).toString("hex");
    tx.set(ref, { ...scope, uid, token, language, leaseId: binding, expiresAt: Timestamp.fromMillis(nowMs + LEASE_MS),
      updatedAt: FieldValue.serverTimestamp(), deliveries: same && old.leaseId === binding ? (old.deliveries ?? {}) : {} });
    return binding;
  });
  return { subscriptionId, leaseId, expiresAtMs: nowMs + LEASE_MS };
}

export async function unregisterManagerPush(db, auth, input) {
  const uid = id(auth?.uid);
  const key = input?.subscriptionId;
  if (!uid || auth.token?.firebase?.sign_in_provider === "anonymous") fail("permission-denied", "Manager sign-in required.");
  if (typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key)) fail("invalid-argument", "Invalid registration.");
  await db.runTransaction(async (tx) => {
    const ref = db.collection(COLLECTION).doc(key);
    const current = await tx.get(ref);
    if (current.exists && current.data().uid !== uid) fail("permission-denied", "This registration belongs to another account.");
    if (current.exists) tx.delete(ref);
  });
  return { ok: true };
}

export function managerPushEvents(incidents, devices, nowMs = Date.now()) {
  const events = new Map();
  for (const incident of incidents ?? []) {
    const kinds = new Set(incident.kinds ?? []);
    if (kinds.has("cash") && !kinds.has("late")) continue;
    const kind = incident.reminderDue ? "reminder"
      : kinds.has("complaint") ? "complaint" : kinds.has("remake") ? "remake"
      : kinds.has("payment") ? "payment" : incident.approval ? "approval" : kinds.has("late") ? "late" : null;
    if (!kind) continue;
    const tab = ["approvals", "runners", "floor"].includes(incident.destination) ? incident.destination : "floor";
    const ordinal = kind === "reminder" ? Math.max(1, Number(incident.reminderOrdinal ?? 1)) : 0;
    const eventKey = hash(`${incident.id}:${incident.startedAtMs || 0}:${kind}:${ordinal}`);
    events.set(eventKey, {
      key: eventKey, kind, tab, tableLabel: String(incident.tableLabel ?? "").slice(0, 40),
      sessionId: id(incident.sessionId), stationMode: "", stationLabel: "",
    });
  }
  const groups = new Map();
  for (const device of devices ?? []) {
    if (device.active !== true || !["KITCHEN", "BAR", "RUNNERS", "HOSTESS"].includes(device.mode)) continue;
    const key = `${device.mode}:${device.stationId ?? ""}`;
    const seen = millis(device.lastSeenAt ?? device.pairedAt);
    const group = groups.get(key) ?? { ...device, seen: 0, online: false };
    group.seen = Math.max(group.seen, seen);
    group.online ||= seen > 0 && nowMs - seen < STATION_OFFLINE_MS;
    groups.set(key, group);
  }
  for (const [key, device] of groups) {
    if (device.online) continue;
    const eventKey = hash(`offline:${key}:${device.seen}`);
    events.set(eventKey, { key: eventKey, kind: "offline", tab: "stations",
      tableLabel: "", sessionId: "", stationMode: device.mode,
      stationLabel: String(device.stationLabel ?? "").slice(0, 40) });
  }
  return [...events.values()];
}

export function managerPushData(subscriptionId, language, event, leaseId = "") {
  // Never send guest names, order contents, allergy descriptions, balance or credentials.
  return { subscriptionId, leaseId, eventKey: event.key, language: locales.has(language) ? language : "he",
    kind: event.kind, tab: event.tab, tableLabel: event.tableLabel, sessionId: event.sessionId,
    stationMode: event.stationMode, stationLabel: event.stationLabel };
}

function currentLease(row, nowMs) {
  return Boolean(row && millis(row.expiresAt) > nowMs);
}

/** Claim only unresolved current incidents, keeping duplicate invocations from sending twice. */
async function claimEvents(db, ref, scope, events, nowMs) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const row = snap.data();
    if (!currentLease(row, nowMs) || !/^[a-f0-9]{64}$/.test(row.leaseId ?? "") || row.restaurantId !== scope.restaurantId || row.branchId !== scope.branchId) return null;
    const profile = (await tx.get(db.collection("users").doc(row.uid))).data();
    if (!mayReceiveManagerPush(profile, row)) { tx.delete(ref); return null; }
    const currentKeys = new Set(events.map((event) => event.key));
    const state = Object.fromEntries(Object.entries(row.deliveries ?? {}).filter(([key]) => currentKeys.has(key)));
    const selected = events.filter((event) => !state[event.key]?.sent && Number(state[event.key]?.retryAtMs ?? 0) <= nowMs)
      .slice(0, MAX_PER_DEVICE);
    for (const event of selected) state[event.key] = { sent: false, retryAtMs: nowMs + SEND_RETRY_MS };
    tx.update(ref, { deliveries: state });
    return { selected, row };
  });
}

async function finalize(db, ref, uid, token, leaseId, key, sent, nowMs) {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const row = snap.data();
    if (!row || row.uid !== uid || row.token !== token || row.leaseId !== leaseId || !row.deliveries?.[key]) return;
    tx.update(ref, { [`deliveries.${key}`]: { sent, retryAtMs: sent ? 0 : nowMs + SEND_RETRY_MS } });
  });
}

async function loadPushEvents(db, scope, nowMs) {
  const [restaurant, branch, incidents, devices, stations] = await Promise.all([
    db.collection("restaurants").doc(scope.restaurantId).get(), db.collection("branches").doc(scope.branchId).get(),
    loadBranchIncidents(db, scope, nowMs),
    db.collection("stationDevices").where("restaurantId", "==", scope.restaurantId).where("branchId", "==", scope.branchId).get(),
    db.collection("preparationStations").where("restaurantId", "==", scope.restaurantId).where("branchId", "==", scope.branchId).get(),
  ]);
  if (!restaurant.exists || restaurant.data()?.active === false || branch.data()?.restaurantId !== scope.restaurantId || branch.data()?.active === false) return [];
  const names = new Map(stations.docs.map(doc => [doc.id, doc.data().name]));
  return managerPushEvents(incidents.incidents, devices.docs.map(doc => ({
    ...doc.data(), stationLabel: names.get(doc.data().stationId),
  })), nowMs);
}

/** A scheduled local-state scan. The caller must opt in operationally; tests inject a fake send. */
export async function dispatchManagerPush(db, send, { enabled = managerPushEnabled(), nowMs = Date.now(), scope: targetScope } = {}) {
  if (!enabled) return { sent: 0, failed: 0 };
  const results = { sent: 0, failed: 0 };
  const perBranch = new Map();
  let cursor;
  do {
    let query = db.collection(COLLECTION).orderBy("expiresAt").limit(100);
    if (targetScope) query = query.where("restaurantId", "==", targetScope.restaurantId).where("branchId", "==", targetScope.branchId);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    for (const doc of page.docs) {
      const row = doc.data();
      if (!currentLease(row, nowMs)) {
        // Avoid deleting a lease that was renewed while this page was fetched.
        await db.runTransaction(async tx => { if (!currentLease((await tx.get(doc.ref)).data(), nowMs)) tx.delete(doc.ref); });
        continue;
      }
      const scope = { restaurantId: row.restaurantId, branchId: row.branchId };
      const key = `${scope.restaurantId}/${scope.branchId}`;
      try {
        if (!perBranch.has(key)) perBranch.set(key, loadPushEvents(db, scope, nowMs));
        const events = await perBranch.get(key);
        const claimed = await claimEvents(db, doc.ref, scope, events, nowMs);
        if (!claimed || claimed.row.restaurantId !== scope.restaurantId || claimed.row.branchId !== scope.branchId) continue;
        for (const event of claimed.selected) {
          try {
            const current = (await doc.ref.get()).data();
            const profile = (await db.collection("users").doc(claimed.row.uid).get()).data();
            if (!currentLease(current, nowMs) || current.leaseId !== claimed.row.leaseId
              || current.uid !== claimed.row.uid || !mayReceiveManagerPush(profile, scope)) break;
            const latest = await loadPushEvents(db, scope, nowMs);
            if (!latest.some(candidate => candidate.key === event.key)) continue;
            await send({ token: claimed.row.token, data: managerPushData(doc.id, claimed.row.language, event, claimed.row.leaseId),
              webpush: { headers: { TTL: "90", Urgency: "high" } } });
            await finalize(db, doc.ref, claimed.row.uid, claimed.row.token, claimed.row.leaseId, event.key, true, nowMs);
            results.sent++;
          } catch (error) {
            results.failed++;
            if (error?.code === "messaging/registration-token-not-registered" || error?.code === "messaging/invalid-registration-token") {
              await db.runTransaction(async tx => {
                const current = (await tx.get(doc.ref)).data();
                if (current?.token === claimed.row.token && current.uid === claimed.row.uid && current.leaseId === claimed.row.leaseId) tx.delete(doc.ref);
              });
              break;
            }
            await finalize(db, doc.ref, claimed.row.uid, claimed.row.token, claimed.row.leaseId, event.key, false, nowMs);
          }
        }
      } catch { results.failed++; }
    }
    cursor = page.size === 100 ? page.docs.at(-1) : null;
  } while (cursor);
  return results;
}
