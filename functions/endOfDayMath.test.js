import assert from "node:assert/strict";
import test from "node:test";
import { includedVatMinor, shiftBounds, summarizeEndOfDay, zonedDayWindow } from "./endOfDayMath.js";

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
      { status: "RECORDED", method: "CASH", billAmountMinor: 2000, createdAtMs: startMs, tableSessionId: "s1" },
      { status: "RECORDED", method: "DEMO_CARD", billAmountMinor: 3000, createdAtMs: startMs + 1000, tableSessionId: "s1" },
      { status: "RECORDED", method: "EXTERNAL_CARD_TERMINAL", billAmountMinor: 500, createdAtMs: endMs - 1, tableSessionId: "s2" },
      { status: "RECORDED", method: "CASH", billAmountMinor: 9000, createdAtMs: endMs, tableSessionId: "s3" },
      { status: "OPEN", method: "CASH", billAmountMinor: 4000, createdAtMs: startMs, tableSessionId: "s1" },
    ],
    orders: [
      {
        createdAtMs: startMs,
        lines: [
          { nameSnapshot: "Sea bass", quantity: 2, quantityCancelled: 1, unitPriceMinor: 1000, modifiers: [{ quantity: 1, quantityCancelled: 0, unitPriceMinor: 200 }] },
          { nameSnapshot: "Salad", quantity: 1, quantityCancelled: 1, unitPriceMinor: 500, modifiers: [] },
        ],
      },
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
  assert.equal(summary.salesMinor, 2500);
  assert.equal(summary.unclassifiedMinor, 0);
  assert.equal(summary.vatMinor, includedVatMinor(2500));
  assert.equal(summary.tableCount, 2);
  assert.equal(summary.guestCount, 3);
  assert.equal(summary.averagePerGuestMinor, Math.round(2500 / 3));
  assert.deepEqual(summary.dishes, [{ name: "Sea bass", quantity: 1, amountMinor: 1200 }]);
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
