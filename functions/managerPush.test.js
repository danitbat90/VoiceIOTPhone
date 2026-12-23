import test from "node:test";
import assert from "node:assert/strict";
import { managerPushEnabled, mayReceiveManagerPush, managerPushEvents, managerPushData, dispatchManagerPush } from "./managerPush.js";

const nowMs = 1_000_000;
const incident = { id: "approval-1", startedAtMs: 500_000, kinds: ["allergy"], approval: true, destination: "approvals", tableLabel: "12", sessionId: "session1", guestName: "private" };
test("push is opt-in, never active in the emulator, and scoped to active shift managers", async () => {
  assert.equal(managerPushEnabled({}), false);
  assert.equal(managerPushEnabled({ GAIA_MANAGER_PUSH_ENABLED: "true", FIRESTORE_EMULATOR_HOST: "localhost" }), false);
  assert.equal(managerPushEnabled({ GAIA_MANAGER_PUSH_ENABLED: "true", GCLOUD_PROJECT: "demo-gaia" }), false);
  assert.equal(managerPushEnabled({ GAIA_MANAGER_PUSH_ENABLED: "true" }), true);
  const scope = { restaurantId: "r", branchId: "b" };
  assert.equal(mayReceiveManagerPush({ ...scope, role: "SHIFT_MANAGER", active: true }, scope), true);
  assert.equal(mayReceiveManagerPush({ ...scope, role: "SHIFT_MANAGER", active: false }, scope), false);
  assert.equal(mayReceiveManagerPush({ ...scope, role: "RESTAURANT_OWNER", active: true }, scope), false);
  assert.equal(mayReceiveManagerPush({ ...scope, branchId: "other", role: "SHIFT_MANAGER", active: true }, scope), false);
  assert.deepEqual(await dispatchManagerPush(null, () => assert.fail(), { enabled: false }), { sent: 0, failed: 0 });
});
test("approval reminders have distinct keys; duplicate incidents and sensitive data are excluded", () => {
  const first = managerPushEvents([incident, incident], [], nowMs);
  assert.equal(first.length, 1);
  assert.equal(first[0].kind, "approval");
  const reminder = managerPushEvents([{ ...incident, reminderDue: true }], [], nowMs)[0];
  assert.notEqual(first[0].key, reminder.key);
  assert.equal(reminder.kind, "reminder");
  const data = managerPushData("subscription", "en", reminder);
  assert.equal(data.tableLabel, "12");
  assert.equal(data.sessionId, "session1");
  assert.equal(data.guestName, undefined);
  assert.equal(JSON.stringify(data).includes("private"), false);
});
test("one connected device suppresses station outage, while overdue cash alerts runners", () => {
  const offline = { active: true, mode: "KITCHEN", stationId: "k", lastSeenAt: 1 };
  const online = { ...offline, lastSeenAt: nowMs - 10 };
  assert.equal(managerPushEvents([], [offline, online], nowMs).length, 0);
  assert.equal(managerPushEvents([], [offline], nowMs)[0].kind, "offline");
  const cash = { ...incident, kinds: ["cash"], approval: false, destination: "runners" };
  assert.equal(managerPushEvents([cash], [], nowMs).length, 0);
  assert.equal(managerPushEvents([{ ...cash, kinds: ["cash", "late"] }], [], nowMs)[0].tab, "runners");
});


test("later reminder intervals replace the old key and do not replay it", () => {
  const data = { ...incident, reminderDue: true, reminderOrdinal: 3 };
  const one = managerPushEvents([data], [], nowMs);
  const duplicate = managerPushEvents([data, data], [], nowMs + 1000);
  const next = managerPushEvents([{ ...data, reminderOrdinal: 4 }], [], nowMs + 180000);
  assert.equal(one.length, 1);
  assert.deepEqual(one, duplicate);
  assert.notEqual(one[0].key, next[0].key);
});
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";

test("scoped push dispatch sends once and stops after manager revocation", { skip: !process.env.FIRESTORE_EMULATOR_HOST }, async () => {
  if (!getApps().length) initializeApp({ projectId: "demo-gaia" });
  const db = getFirestore();
  const suffix = randomUUID();
  const scope = { restaurantId: "r-" + suffix, branchId: "b-" + suffix };
  const uid = "u-" + suffix;
  const subscription = db.collection("managerPushSubscriptions").doc("s-" + suffix);
  const time = Date.now();
  await db.collection("restaurants").doc(scope.restaurantId).set({ active:true });
  await db.collection("branches").doc(scope.branchId).set({ restaurantId:scope.restaurantId, active:true });
  await db.collection("users").doc(uid).set({ ...scope, active:true, role:"SHIFT_MANAGER" });
  await subscription.set({ ...scope, uid, token:"fake-token", language:"en", leaseId:"a".repeat(64), expiresAt:Timestamp.fromMillis(time+600000) });
  await db.collection("stationDevices").doc("d-"+suffix).set({ ...scope, mode:"BAR", active:true, lastSeenAt:Timestamp.fromMillis(time-120000) });
  const messages = [];
  const send = async message => { messages.push(message); };
  const options = { enabled:true, nowMs:time, scope };
  await Promise.all([dispatchManagerPush(db, send, options), dispatchManagerPush(db, send, options)]);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].data.kind, "offline");
  await db.collection("users").doc(uid).update({ active:false });
  await dispatchManagerPush(db, send, options);
  assert.equal(messages.length, 1);
  assert.equal((await subscription.get()).exists, false);
});
