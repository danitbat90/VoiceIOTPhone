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
