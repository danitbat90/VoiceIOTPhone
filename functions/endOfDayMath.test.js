import assert from "node:assert/strict";
import test from "node:test";
import { includedVatMinor, shiftBounds, summarizeEndOfDay, zonedDayWindow } from "./endOfDayMath.js";
import { reportExceptions } from "./endOfDayExceptions.js";

const day = zonedDayWindow("2026-11-24", "UTC");
const hours = { morningStart: "06:00", morningEnd: "16:00", dinnerStart: "16:00", dinnerEnd: "23:00" };

test("extracts 18 percent VAT from an inclusive total", () => {
  assert.equal(includedVatMinor(11800), 1800);
  assert.equal(includedVatMinor(100), 15);
  assert.equal(includedVatMinor(0), 0);
});

test("splits a calendar day into configured shifts without including the end minute", () => {
  const morning = shiftBounds(day, "MORNING", hours);
  assert.equal(morning.startMs, Date.parse("2026-11-24T06:00:00.000Z"));
  assert.equal(morning.endMs, Date.parse("2026-11-24T16:00:00.000Z"));
  assert.equal(shiftBounds(day, "MORNING", null), null);
  const overnight = shiftBounds(day, "DINNER", { ...hours, dinnerStart: "16:00", dinnerEnd: "02:00" });
  assert.equal(overnight.endMs, Date.parse("2026-11-25T02:00:00.000Z"));
});

test("totals recorded payments, ignores other statuses, and ranks dishes", () => {
  const startMs = day.startMs;
  const endMs = day.endMs;
  const summary = summarizeEndOfDay({
    startMs,
    endMs,
    payments: [
      { status: "RECORDED", method: "CASH", billAmountMinor: 2000, createdAtMs: startMs, tableSessionId: "s1",
        coverage: [{ orderId: "o1", lineId: "fish", quantity: 1 }, { orderId: "o1", lineId: "fish", optionId: "sauce", quantity: 1 },
          { orderId: "o2", lineId: "drink", quantity: 1 }] },
      { status: "RECORDED", method: "DEMO_CARD", billAmountMinor: 3000, createdAtMs: startMs + 1000, tableSessionId: "s1" },
      { status: "RECORDED", method: "EXTERNAL_CARD_TERMINAL", billAmountMinor: 500, createdAtMs: endMs - 1, tableSessionId: "s2",
        coverage: [{ orderId: "o3", lineId: "tea", quantity: 1 }] },
      { status: "RECORDED", method: "CASH", billAmountMinor: 9000, createdAtMs: endMs, tableSessionId: "s3" },
      { status: "OPEN", method: "CASH", billAmountMinor: 4000, createdAtMs: startMs, tableSessionId: "s1" },
    ],
    orders: [
      {
        id: "o1", tableSessionId: "s1", participantAuthUid: "g1", createdAtMs: startMs,
        lines: [
          { lineId: "fish", nameSnapshot: "Sea bass", quantity: 2, quantityCancelled: 1, unitPriceMinor: 1000, modifiers: [{ optionId: "sauce", quantity: 1, quantityCancelled: 0, unitPriceMinor: 200 }] },
          { nameSnapshot: "Salad", quantity: 1, quantityCancelled: 1, unitPriceMinor: 500, modifiers: [] },
        ],
      },
      { id: "o2", tableSessionId: "s1", participantAuthUid: "g2", lines: [{ lineId: "drink", nameSnapshot: "Juice", quantity: 1, unitPriceMinor: 800 }] },
      { id: "o3", tableSessionId: "s2", participantAuthUid: "g1", lines: [{ lineId: "tea", nameSnapshot: "Tea", quantity: 1, unitPriceMinor: 500 }] },
      { createdAtMs: endMs, lines: [{ nameSnapshot: "Late", quantity: 4, unitPriceMinor: 100, modifiers: [] }] },
    ],
    sessions: [
      { id: "s1", tableId: "t1", createdAtMs: startMs, participantCount: 2 },
      { id: "s2", tableId: "t2", createdAtMs: startMs - 86_400_000, participantCount: 1 },
      { id: "s3", tableId: "t3", createdAtMs: endMs, participantCount: 4 },
    ],
    cashCount: { countedMinor: 1500 },
  });
  assert.equal(summary.cashMinor, 2000);
  assert.equal(summary.gaiaMinor, 500);
  assert.equal(summary.historicalCardMinor, 500);
  assert.equal(summary.payplusMinor, 0);
  assert.equal(summary.salesMinor, 2500);
  assert.equal(summary.unclassifiedMinor, 0);
  assert.equal(summary.vatMinor, includedVatMinor(2500));
  assert.equal(summary.tableCount, 2);
  assert.equal(summary.guestCount, 3);
  assert.equal(summary.averagePerGuestMinor, Math.round(2500 / 3));
  assert.deepEqual(summary.dishes, [
    { name: "Sea bass", quantity: 1, amountMinor: 1200 },
    { name: "Juice", quantity: 1, amountMinor: 800 },
    { name: "Tea", quantity: 1, amountMinor: 500 },
  ]);
  assert.equal(summary.varianceMinor, 1500 - 2000);
  assert.deepEqual(summary.adjustments, []);
  assert.equal(summary.outOfStockRecorded, false);
});

test("a Jerusalem day follows the daylight-saving change", () => {
  const spring = zonedDayWindow("2026-03-27", "Asia/Jerusalem");
  const autumn = zonedDayWindow("2026-10-25", "Asia/Jerusalem");
  assert.equal(spring.endMs - spring.startMs, 23 * 60 * 60 * 1000);
  assert.equal(autumn.endMs - autumn.startMs, 25 * 60 * 60 * 1000);
  assert.equal(zonedDayWindow("2026-06-15", "UTC").endMs - zonedDayWindow("2026-06-15", "UTC").startMs, 24 * 60 * 60 * 1000);
  const cut = zonedDayWindow("2026-06-15", "Asia/Jerusalem", "04:00");
  assert.equal(cut.startMs, Date.parse("2026-06-15T01:00:00.000Z"));
  assert.equal(cut.endMs, Date.parse("2026-06-16T01:00:00.000Z"));
  assert.equal(zonedDayWindow("2026-06-15", "Asia/Jerusalem", "00:00").startMs, zonedDayWindow("2026-06-15", "Asia/Jerusalem").startMs);
  const morning = shiftBounds(spring, "MORNING", hours);
  assert.equal(morning.startMs, Date.parse("2026-03-27T03:00:00.000Z"));
  assert.equal(morning.endMs, Date.parse("2026-03-27T13:00:00.000Z"));
});

test("an empty day has no average and no cash variance", () => {
  const summary = summarizeEndOfDay({ startMs: day.startMs, endMs: day.endMs });
  assert.equal(summary.salesMinor, 0);
  assert.equal(summary.guestCount, 0);
  assert.equal(summary.averagePerGuestMinor, null);
  assert.equal(summary.varianceMinor, null);
  assert.deepEqual(summary.dishes, []);
});

test("before-cutoff shifts belong to the following calendar date, including DST gaps and repeats", () => {
  const cut = zonedDayWindow("2026-11-24", "UTC", "04:00");
  assert.deepEqual(shiftBounds(cut, "DINNER", { dinnerStart: "00:30", dinnerEnd: "03:00" }),
    { startMs: Date.parse("2026-11-25T00:30Z"), endMs: Date.parse("2026-11-25T03:00Z") });
  assert.throws(() => zonedDayWindow("2026-11-24", "UTC", "24:00"));
  assert.equal(zonedDayWindow("2026-03-27", "Asia/Jerusalem", "02:30").startMs, Date.parse("2026-03-27T00:00Z"));
  assert.equal(zonedDayWindow("2026-10-25", "Asia/Jerusalem", "01:30").startMs, Date.parse("2026-10-24T22:30Z"));
});

test("QA-01: real settlements alone count guests, tables and partial quantities, including earlier tickets", () => {
  const order = { id: "real", tableSessionId: "s", createdAtMs: day.startMs - 1, participantAuthUid: "a",
    lines: [{ lineId: "l", nameSnapshot: "Hummus", unitPriceMinor: 3200, quantity: 3 }] };
  const orders = [order, { ...order, id: "demo", participantAuthUid: "b" }];
  const sessions = [{ id: "s", tableId: "t", participantCount: 5 }];
  const cash = { tableSessionId: "s", method: "CASH", status: "RECORDED", createdAtMs: day.startMs,
    billAmountMinor: 3200, coverage: [{ orderId: "real", lineId: "l", quantity: 1 }] };
  const ignored = [
    { ...cash, method: "DEMO_CARD", coverage: [{ orderId: "demo", lineId: "l", quantity: 1 }] },
    ...["PENDING", "FAILED", "CANCELLED", "REVERSED"].map((status) => ({ ...cash, status })),
    { ...cash, synthetic: true }, { ...cash, simulated: true }, { ...cash, providerId: "demo" },
    { ...cash, recordingSource: "DEMO_PROVIDER" }, { ...cash, method: "UNKNOWN" },
  ];
  const empty = summarizeEndOfDay({ ...day, payments: ignored, orders, sessions });
  assert.deepEqual([empty.salesMinor, empty.tableCount, empty.guestCount, empty.vatMinor, empty.dishes], [0, 0, 0, 0, []]);
  const mixed = summarizeEndOfDay({ ...day, payments: [...ignored, cash], orders, sessions });
  assert.deepEqual([mixed.salesMinor, mixed.tableCount, mixed.guestCount, mixed.vatMinor, mixed.averagePerGuestMinor], [3200, 1, 1, 488, 3200]);
  assert.deepEqual(mixed.dishes, [{ name: "Hummus", quantity: 1, amountMinor: 3200 }]);
  const partial = summarizeEndOfDay({ ...day, payments: [{ ...cash, billAmountMinor: 800 }], orders, sessions });
  assert.deepEqual(partial.dishes, [{ name: "Hummus", quantity: 0.25, amountMinor: 800 }]);
  const unknown = summarizeEndOfDay({ ...day, payments: [{ ...cash, coverage: [] }], orders, sessions });
  assert.deepEqual([unknown.cashMinor, unknown.guestCount, unknown.averagePerGuestMinor, unknown.dishes, unknown.incompleteAllocation],
    [3200, 0, null, [], true]);
});

test("split card totals into historical terminal and live PayPlus", () => {
  const startMs = day.startMs;
  const terminal = {
    status: "RECORDED", method: "EXTERNAL_CARD_TERMINAL", billAmountMinor: 900, createdAtMs: startMs,
    tableSessionId: "s1", coverage: [],
  };
  const payplus = {
    status: "RECORDED", method: "PAYPLUS_CARD", providerId: "payplus", recordingSource: "PAYPLUS_LIVE",
    providerReference: "pp-1", billAmountMinor: 1100, createdAtMs: startMs, tableSessionId: "s1", coverage: [],
  };
  const summary = summarizeEndOfDay({
    startMs,
    endMs: day.endMs,
    payments: [terminal, payplus],
    orders: [],
    sessions: [{ id: "s1", tableId: "t1", participantCount: 1 }],
  });
  assert.equal(summary.gaiaMinor, 2000);
  assert.equal(summary.historicalCardMinor, 900);
  assert.equal(summary.payplusMinor, 1100);
  assert.equal(summary.salesMinor, 2000);
});

test("keeps Demo Card, simulated, and PayPlus sandbox receipts out of real revenue", () => {
  const startMs = day.startMs;
  const live = {
    status: "RECORDED", method: "PAYPLUS_CARD", providerId: "payplus", recordingSource: "PAYPLUS_LIVE",
    providerReference: "pp-live", billAmountMinor: 1100, createdAtMs: startMs, tableSessionId: "s1", coverage: [],
  };
  const ignored = [
    { ...live, method: "DEMO_CARD", recordingSource: "DEMO_PROVIDER", providerId: "demo", providerReference: "demo-1", billAmountMinor: 900 },
    { ...live, recordingSource: "PAYPLUS_SANDBOX", providerReference: "pp-sandbox", billAmountMinor: 800 },
    { ...live, simulated: true, providerReference: "pp-sim", billAmountMinor: 700 },
  ];
  const summary = summarizeEndOfDay({
    startMs,
    endMs: day.endMs,
    payments: [...ignored, live],
    orders: [],
    sessions: [{ id: "s1", tableId: "t1", participantCount: 1 }],
  });
  assert.equal(summary.payplusMinor, 1100);
  assert.equal(summary.historicalCardMinor, 0);
  assert.equal(summary.salesMinor, 1100);
  assert.equal(summary.cashMinor, 0);
});

test("a shared dish attributes only the actual real shares, not the whole dish or the payer", () => {
  const shares = ["a", "b"].map((participantId) => ({ participantId, amountMinor: 1600, status: "PAID" }));
  const orders = [{ id: "o", tableSessionId: "s", shared: true,
    lines: [{ lineId: "l", nameSnapshot: "Hummus", quantity: 1, shares }] }];
  const payments = shares.map(({ participantId }, i) => ({ tableSessionId: "s", method: i ? "DEMO_CARD" : "CASH",
    status: "RECORDED", createdAtMs: day.startMs, billAmountMinor: 1600,
    coverage: [{ orderId: "o", lineId: "l", quantity: 1, shareParticipantId: participantId }] }));
  const report = summarizeEndOfDay({ ...day, orders, payments });
  assert.equal(report.guestCount, 1);
  assert.deepEqual(report.dishes, [{ name: "Hummus", quantity: 0.5, amountMinor: 1600 }]);
});

test("void, comp, remake and unpaid-seat rows keep manager, reason and financial impact", async () => {
  const scope = { restaurantId: "r", branchId: "b" };
  const logs = [
    { action: "ORDER_LINE_VOIDED", actorName: "Noa", detail: { nameSnapshot: "Soup", reason: "wrong dish", impactMinor: -1500 } },
    { action: "ORDER_LINE_COMPED", actorName: "Noa", detail: { nameSnapshot: "Tea", reason: "guest complaint", impactMinor: -800 } },
    { action: "REMAKE_PRICED", actorName: "Noa", detail: { remakeId: "r1", dishName: "Fish", reason: "cold", chargeMinor: 0 } },
    { action: "UNPAID_SEAT_CLOSED", actorName: "Noa", detail: { guestName: "Dana", reason: "left", unpaidMinor: 2200 } },
    { action: "ORDER_LINE_VOIDED", actorName: "Demo", synthetic: true, detail: { nameSnapshot: "Demo soup", reason: "sim", impactMinor: -9999 } },
  ];
  const result = await reportExceptions(logs, scope, () => [], () => 50);
  assert.deepEqual(result.adjustments.map((row) => [row.kind, row.managerName, row.reason, row.amountMinor, row.subject]), [
    ["VOID", "Noa", "wrong dish", -1500, "Soup"],
    ["COMP", "Noa", "guest complaint", -800, "Tea"],
    ["REMAKE", "Noa", "cold", 0, "Fish"],
    ["SEAT", "Noa", "left", -2200, "Dana"],
  ]);
});

test("exception evidence is branch scoped, reconstructs rejected extras and keeps unknown impacts distinct from zero", async () => {
  const scope = { restaurantId: "r", branchId: "b" };
  const task = { ...scope, tableSessionId: "s", orderId: "o", id: "t", nameSnapshot: "Soup",
    approvalRejected: true, orderComponentId: "l" };
  const cancelled = { quantity: 2, quantityCancelled: 2, unitPriceMinor: 1500 };
  const order = { ...scope, tableSessionId: "s", id: "o", lines: [{ ...cancelled, lineId: "l",
    rejectedReason: "not available", modifiers: [{ ...cancelled, unitPriceMinor: 100 }] }] };
  const logs = [
    { action: "ORDER_LINE_REJECTED", actorName: "Noa", detail: { orderId: "o", taskId: "t", reason: "not available" } },
    { action: "REMAKE_REQUESTED", detail: { remakeId: "one" } },
    { action: "REMAKE_PRICED", detail: { remakeId: "one", charge: "ONCE", chargeMinor: 0 } },
    { action: "REMAKE_REQUESTED", actorName: "Guest", detail: { remakeId: "two" } },
    { action: "ORDER_ADJUSTED", detail: { impactMinor: 0, quantityBefore: 1, quantityAfter: 1 } },
    { action: "UNPAID_SEAT_CLOSED", detail: { unpaidMinor: 500 } },
    { action: "CASH_COLLECTION_REVERSED", detail: { amount: 700 } },
    { action: "STOCK_CHANGED", detail: { nameSnapshot: "Tea", status: "OUT_OF_STOCK" } },
  ];
  const lookup = (key) => ({ preparationTasks: [task], orders: [order], users: [] })[key];
  const result = await reportExceptions(logs, scope, lookup, () => 100);
  assert.deepEqual(result.adjustments.map((entry) => entry.amountMinor), [-3200, 0, null, -500, -700]);
  assert.equal(result.adjustments[0].subject, "Soup");
  assert.equal(result.adjustments[1].charge, "ONCE");
  assert.equal(result.adjustments[2].charge, "UNDECIDED");
  assert.equal(result.adjustments[2].managerName, null);
  assert.deepEqual(result.outOfStock, [{ name: "Tea", atMs: 100 }]);
  order.branchId = "other";
  assert.equal((await reportExceptions(logs, scope, lookup, () => 100)).adjustments[0].amountMinor, null);
});
