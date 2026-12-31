import test from "node:test";
import assert from "node:assert/strict";
import { approvalReminderOrdinal, approvalReminderDue, collectBranchIncidents, readBranchIncidents } from "./branchIncidents.js";

const scope = { restaurantId: "r1", branchId: "b1" };
const session = { ...scope, id: "s1", tableId: "t1", tableLabel: "1", status: "OPEN" };
const nowMs = 1_000_000;
const old = { toMillis: () => nowMs - 300_000 };
const current = { toMillis: () => nowMs - 10_000 };
const task = (id, props) => ({ ...scope, tableSessionId: session.id, id, ...props });
const collect = (record = {}, clearing = [], settings = {}) => collectBranchIncidents({
  scope, rows: [{ session, ...record }], clearing, settings, nowMs,
});

test("payment review identifies the affected guest and amount only for open incidents in scope", () => {
  const failure = task("review", { status: "OPEN", reason: "PAYPLUS_RECONCILIATION", guestName: "Dana", billAmountMinor: 3250 });
  const { incidents } = collect({ failures: [
    failure, { ...failure, id: "closed", status: "RESOLVED" }, { ...failure, id: "other", branchId: "b2" },
  ] });
  assert.equal(incidents.length, 1);
  assert.deepEqual(incidents[0].payment, { guestName: "Dana", amountMinor: 3250, pendingVerification: true });
});

test("pending count is independent of overlapping categories and reminders use original timestamps", () => {
  const record = { tasks: [
    task("approval1", { primaryComponent: true, approvalPending: true, allergyFlag: true, alcoholApproval: true, status: "HELD", createdAt: old }),
    task("approval2", { primaryComponent: true, approvalPending: true, quantityApproval: true, status: "HELD", createdAt: current }),
    task("cancelled", { primaryComponent: true, approvalPending: true, status: "CANCELLED", createdAt: old }),
    task("secondary", { primaryComponent: false, approvalPending: true, status: "HELD", createdAt: old }),
  ] };
  const result = collect(record);
  assert.equal(result.approvalCount, 2);
  assert.deepEqual(result.incidents.map((r) => [r.id, r.kinds, r.reminderDue]), [
    ["approval:approval1", ["allergy", "alcohol"], true],
    ["approval:approval2", ["quantity"], false],
  ]);
  assert.equal(collect(record, [], { approvalReminderMinutes: 6 }).incidents[0].reminderDue, false);
  record.tasks[0].approvalPending = false;
  assert.equal(collect(record).approvalCount, 1);
  assert.equal(collect(record).incidents.some((row) => row.reminderDue), false);
});

test("late runner pickup batches, service, cash and closed-table clearing are independently escalated", () => {
  const record = {
    tasks: [task("a", { status: "READY", readyAt: old, readyBatchId: "batch" }),
      task("b", { status: "READY", readyAt: old, readyBatchId: "batch" }),
      task("c", { status: "READY", readyAt: current }), task("d", { status: "SERVED", readyAt: old })],
    requests: [{ id: "req", status: "PENDING", requestedAtMs: nowMs - 300_000 },
      { id: "done", status: "COMPLETED", requestedAtMs: nowMs - 300_000 }],
    intents: [task("cash", { status: "OPEN", createdAt: old }), task("closed", { status: "RECORDED", createdAt: old })],
  };
  const clearing = [{ table: { ...scope, id: "t2", seatingStatus: "NEEDS_CLEARING", clearingSessionId: "s2" },
    session: { ...scope, id: "s2", tableId: "t2", status: "CLOSED", closedAt: old } }];
  const result = collect(record, clearing);
  assert.deepEqual(result.incidents.map((r) => r.id).sort(), ["cash:cash", "clearing:t2:s2", "pickup:s1:batch", "service:s1:req"]);
  assert.ok(result.incidents.every((r) => r.kinds.includes("late") && r.destination === "runners"));
  assert.equal(collect(record, clearing, { stationTimers: { runnersRed: 6 } }).incidents.filter((r) => r.kinds.includes("late")).length, 0);
  clearing[0].table.activeTableSessionId = "new";
  assert.ok(!collect(record, clearing).incidents.some((r) => r.id.startsWith("clearing:")));
});

test("untrusted cross-branch rows and timestamp-less work never raise a false late incident", () => {
  const result = collect({ tasks: [
    task("cross", { restaurantId: "other", status: "READY", readyAt: old }),
    task("different-visit", { tableSessionId: "other", status: "READY", readyAt: old }),
    task("unknown", { status: "READY" }),
  ], requests: [{ id: "foreign", branchId: "other", status: "PENDING", requestedAtMs: nowMs - 300_000 }],
    failures: [task("paid", { status: "RESOLVED", createdAt: old })] });
  assert.deepEqual(result.incidents, []);
  assert.equal(approvalReminderDue(undefined, 3, nowMs), false);
  assert.equal(approvalReminderDue(nowMs - 240_000, 5, nowMs), false);
  assert.equal(approvalReminderDue(nowMs - 300_000, 5, nowMs), true);
  assert.equal(approvalReminderOrdinal(nowMs - 600_000, 5, nowMs), 2);
  assert.equal(approvalReminderDue(nowMs - 180_000, 0, nowMs), true);
  assert.equal(approvalReminderDue(nowMs - 179_999, 3, nowMs), false);
});

test("IMP-02 rejects an owner of another restaurant and a mismatched branch before reading incidents", async () => {
  const db = { collection: (name) => {
    assert.ok(name === "users" || name === "branches");
    return { doc: () => ({ get: async () => ({ data: () => name === "users"
      ? { active: true, role: "RESTAURANT_OWNER", restaurantIds: ["r2"] }
      : { restaurantId: "r1" } }) }) };
  } };
  await assert.rejects(readBranchIncidents(db, "owner", scope), { code: "permission-denied" });
  await assert.rejects(readBranchIncidents(db, "owner", { ...scope, restaurantId: "r2" }), { code: "permission-denied" });
});

test("callable rejects unauthenticated, wrong role, and cross-branch manager before reading incident data", async () => {
  const db = { collection: (name) => {
    assert.equal(name, "users");
    return { doc: () => ({ get: async () => ({ data: () => ({ active: true, role: "SHIFT_MANAGER", restaurantId: "r1", branchId: "b2" }) }) }) };
  } };
  await assert.rejects(readBranchIncidents(db, undefined, scope), { code: "unauthenticated" });
  await assert.rejects(readBranchIncidents(db, "manager", scope), { code: "permission-denied" });
  await assert.rejects(readBranchIncidents(db, "manager", { ...scope, branchId: "../b1" }), { code: "invalid-argument" });
});

test("manager escalates actual kitchen and bar eligibility, not old held orders", () => {
  const rows = { tasks: [
    task("k1", { status: "PENDING", orderId: "kitchen", course: "main", eligibleAt: nowMs - 900_000 }),
    task("k2", { status: "IN_PROGRESS", orderId: "kitchen", course: "main", eligibleAt: nowMs - 910_000 }),
    task("b1", { status: "PENDING", orderId: "drinks", course: "drink", eligibleAt: nowMs - 420_000 }),
    task("held", { status: "HELD", course: "drink", eligibleAt: 1 }),
    task("noEligibility", { status: "PENDING", course: "drink", createdAt: 1 }),
    task("recent", { status: "PENDING", course: "drink", eligibleAt: nowMs - 419_999 }),
  ] };
  const result = collect(rows);
  assert.equal(result.incidents.length, 2);
  assert.deepEqual(result.incidents.map(row => row.kinds), [["late", "kitchenLate"], ["late", "barLate"]]);
  assert.ok(result.incidents.every(row => row.destination === "floor"));
  assert.equal(collect(rows, [], { stationTimers: { kitchenRed: 20, barRed: 10 }}).incidents.length, 0);
});

test("reminder ordinals are stable until the next configured interval", () => {
  const row = { tasks: [task("approval", { status: "HELD", primaryComponent: true, approvalPending: true, createdAt: nowMs - 360_000 })] };
  assert.equal(collect(row).incidents[0].reminderOrdinal, 2);
  assert.equal(collect(row, [], { approvalReminderMinutes: 4 }).incidents[0].reminderOrdinal, 1);
  row.tasks[0].approvalPending = false;
  assert.equal(collect(row).incidents.length, 0);
});

test("overdue requests routed away from runners lead managers to the table", () => {
  const { incidents } = collect({ requests: [{ id:"bar", status:"PENDING", targetStation:"BAR", requestedAtMs:nowMs-300000 }] });
  assert.equal(incidents[0].destination, "floor");
});

test("IMP-42 only pending manager complaints survive closure", () => {
  const request = task("issue", { complaint: true, managerStatus: "PENDING", kind: "COLD", note: "Cold", status: "PENDING", requestedAtMs: 1 });
  const rows = [{ session: { ...session, status: "CLOSED" }, requests: [request, { ...request, id: "foreign", branchId: "b2" }] }];
  const result = collectBranchIncidents({ scope, rows, nowMs });
  assert.equal(result.incidents.length, 1);
  assert.equal(result.incidents[0].closedComplaint.note, "Cold");
  request.managerStatus = "ACKNOWLEDGED";
  assert.equal(collectBranchIncidents({ scope, rows, nowMs }).approvalCount, 0);
});

test("manager still sees complaint after runner completion or declined remake and can acknowledge it", () => {
  const issue = { id: "other", complaint: true, kind: "OTHER", note: "Dirty table",
    status: "COMPLETED", managerStatus: "PENDING", remakeDeclined: true, requestedAtMs: nowMs - 300000 };
  assert.equal(collect({ requests: [issue] }).approvalCount, 1);
  assert.equal(collect({ requests: [{ ...issue, managerStatus: "ACKNOWLEDGED" }] }).approvalCount, 0);
});
