import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { canonicalTableLabel, parseManagedTableSettings, canManageTableStructure } from "./tableManagementRules.js";

const settings = { label: "7", seats: 4, tableShape: "ROUND", tableSize: "MEDIUM" };
test("table labels normalize spaces, case and compatibility digits for branch uniqueness", () => {
  assert.equal(canonicalTableLabel(" Ａ  ７ "), canonicalTableLabel("A 7"));
  assert.equal(canonicalTableLabel("אולם  1"), "אולם 1");
  assert.deepEqual(parseManagedTableSettings({ ...settings, label: " Hall  2 " }), { ...settings, label: "Hall 2" });
});

test("table structure validates input and never changes an occupied or unsettled table", () => {
  for (const invalid of [{ label: "" }, { label: "a".repeat(25) }, { label: "\u0000" }, { seats: 0 }, { seats: 1.5 }, { tableShape: "STAR" }, { tableSize: "TINY" }]) {
    assert.throws(() => parseManagedTableSettings({ ...settings, ...invalid }), { code: "invalid-argument" });
  }
  assert.equal(canManageTableStructure({ seatingStatus: "FREE" }), true);
  for (const table of [{ activeTableSessionId: "visit" }, { clearingSessionId: "visit" }, { seatingStatus: "NEEDS_CLEARING" }, { clearingOutstandingMinor: 50 }]) {
    assert.equal(canManageTableStructure(table), false);
  }
});

test("IMP-04 managed table transactions reject concurrent duplicates, cross-tenant writes and occupied mutation", {
  skip: !process.env.FIRESTORE_EMULATOR_HOST && "Firestore emulator required",
}, async () => {
  const { initializeApp, getApps } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const { manageTable } = await import("./tableManagement.js");
  if (!getApps().length) initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-voice-iot-waiter" });
  const db = getFirestore();
  const suffix = randomUUID();
  const owner = `owner-${suffix}`, manager = `manager-${suffix}`, outsider = `other-${suffix}`;
  const restaurantId = `rest-${suffix}`, branchId = `branch-${suffix}`, otherBranchId = `second-${suffix}`;
  const put = (collection, id, value) => db.collection(collection).doc(id).set(value);
  await Promise.all([
    put("users", owner, { active: true, role: "RESTAURANT_OWNER", restaurantIds: [restaurantId] }),
    put("users", outsider, { active: true, role: "RESTAURANT_OWNER", restaurantIds: ["different"] }),
    put("users", manager, { active: true, role: "SHIFT_MANAGER", restaurantId, branchId }),
    put("branches", branchId, { restaurantId }),
    put("branches", otherBranchId, { restaurantId }),
    put("tables", `legacy-${suffix}`, { restaurantId, branchId, label: "  Ａ   1  ", active: true }),
  ]);
  const command = { restaurantId, branchId, ...settings };
  await assert.rejects(manageTable(db, owner, "create", { ...command, label: "a 1" }), { code: "already-exists" });
  await assert.rejects(manageTable(db, outsider, "create", command), { code: "permission-denied" });
  await assert.rejects(manageTable(db, manager, "create", command), { code: "permission-denied" });
  const race = await Promise.allSettled([manageTable(db, owner, "create", command), manageTable(db, owner, "create", command)]);
  assert.equal(race.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(race.find((result) => result.status === "rejected").reason.code, "already-exists");
  const tableId = race.find((result) => result.status === "fulfilled").value.tableId;
  const table = db.collection("tables").doc(tableId);
  const lock = db.collection("tableStructureLocks").doc(branchId);
  const verifyScope = async () => {
    const data = (await lock.get()).data();
    assert.equal(data.restaurantId, restaurantId);
    assert.equal(data.branchId, branchId);
  };
  await verifyScope();
  const second = await manageTable(db, owner, "create", { ...command, branchId: otherBranchId });
  assert.ok(second.tableId);
  await assert.rejects(manageTable(db, owner, "update", { tableId, ...settings, label: "a 1" }), { code: "already-exists" });
  await table.update({ activeTableSessionId: "visit" });
  await assert.rejects(manageTable(db, owner, "delete", { tableId }), { code: "failed-precondition" });
  await assert.rejects(manageTable(db, owner, "update", { tableId, ...settings }), { code: "failed-precondition" });
  await table.update({ activeTableSessionId: null, clearingSessionId: null, seatingStatus: "FREE" });
  await lock.set({});
  await manageTable(db, owner, "update", { tableId, ...settings, label: "8" });
  await verifyScope();
  assert.equal((await table.get()).data().label, "8");
  await manageTable(db, owner, "delete", { tableId });
  assert.equal((await table.get()).exists, false);
  await manageTable(db, owner, "create", command);
});
