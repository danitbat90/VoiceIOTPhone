import { describe, expect, it } from "vitest";
import type { GuestTableBill } from "./entryFlow";
import { billFigures, billRows, openLineSelections } from "./guestBillSummary";
import { currentTarget, remainderKey } from "./useGuestBill";

const bill: GuestTableBill = {
  currency: "ILS",
  grossItemsMinor: 5000,
  serviceChargeMinor: 0,
  grossTotalMinor: 5000,
  paidMinor: 1800,
  outstandingMinor: 3200,
  orders: [
    {
      orderId: "mine",
      status: "SUBMITTED",
      subtotalMinor: 1800,
      guestId: "dana",
      guestName: "Dana",
      lines: [
        { lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 1, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "open" },
      ],
    },
    {
      orderId: "shared",
      status: "SUBMITTED",
      subtotalMinor: 400,
      guestId: "dana",
      shared: true,
      lines: [
        { lineId: "fries", name: "Fries", quantity: 1, availableQuantity: 1, unitPriceMinor: 400, extrasMinor: 0, modifiers: [], lock: "open" },
      ],
    },
    {
      orderId: "paid",
      status: "SUBMITTED",
      subtotalMinor: 1400,
      guestId: "dana",
      lines: [
        { lineId: "pepsi", name: "Pepsi", quantity: 1, availableQuantity: 0, unitPriceMinor: 1400, extrasMinor: 0, modifiers: [], lock: "paid" },
      ],
    },
  ],
};

describe("guest bill summary", () => {
  it("uses the server paid and outstanding amounts for the progress", () => {
    expect(billFigures(bill)).toEqual({ total: 5000, paid: 1800, left: 3200, progress: 0.36 });
    expect(billFigures({ grossTotalMinor: 0, paidMinor: 0, outstandingMinor: 0 }).progress).toBe(0);
  });

  it("pays only the viewer's open personal lines", () => {
    expect(openLineSelections(bill, "dana")).toEqual([{ orderId: "mine", lineId: "hummus", quantity: 1 }]);
    expect(openLineSelections(bill, null)).toEqual([]);
    expect(openLineSelections(bill, "yossi")).toEqual([]);
  });

  it("IMP-46 excludes written-off shares even when the parent line is open", () => {
    const next = structuredClone(bill);
    next.orders[1].lines[0].shares = [
      { participantId: "ada", amountMinor: 200, status: "WRITTEN_OFF" },
      { participantId: "ben", amountMinor: 200, status: "OPEN" },
    ];
    expect(billRows(next).find(row => row.guestId === "ada")).toMatchObject({ lock: "written_off", available: 0 });
    expect(openLineSelections(next, "ada")).toEqual([]);
    expect(openLineSelections(next, "ben")).toEqual([{ orderId: "shared", lineId: "fries", quantity: 1, shareParticipantId: "ben" }]);
  });

  it("preserves server rounding and rejects duplicate, stale, reserved or paid shares", () => {
    const next = structuredClone(bill);
    const line = next.orders[1].lines[0];
    line.shares = [
      { participantId: "dana", amountMinor: 101, status: "OPEN" },
      { participantId: "ben", amountMinor: 100, status: "OPEN" },
      { participantId: "ada", amountMinor: 100, status: "RESERVED" },
      { participantId: "sam", amountMinor: 99, status: "PAID" },
    ];
    const dana = { orderId: "shared", lineId: "fries", quantity: 1, shareParticipantId: "dana" };
    const ben = { ...dana, shareParticipantId: "ben" };
    expect(openLineSelections(next, "dana")).toEqual([...openLineSelections(bill, "dana"), dana]);
    expect(openLineSelections(next, "ada")).toEqual([]);
    expect(openLineSelections(next, "sam")).toEqual([]);
    expect(currentTarget(next, { amountMinor: 201, selections: [dana, ben] })).toBe(true);
    expect(currentTarget(next, { amountMinor: 202, selections: [dana, dana] })).toBe(false);
    expect(currentTarget(next, { amountMinor: 100, selections: [dana] })).toBe(false);
    const remainder = { amountMinor: next.outstandingMinor, remainderKey: remainderKey(next) };
    expect(currentTarget(next, remainder)).toBe(true);
    line.shares[0].participantId = "new";
    expect(currentTarget(next, remainder)).toBe(false);
    expect(currentTarget(next, { amountMinor: 101, selections: [dana] })).toBe(false);
    line.lock = "held";
    expect(currentTarget(next, { amountMinor: next.outstandingMinor })).toBe(false);
    expect(currentTarget(next, { amountMinor: 100, selections: [ben] })).toBe(false);
    expect(currentTarget(next, { amountMinor: 1800, selections: openLineSelections(bill, "dana") })).toBe(true);
  });
});
