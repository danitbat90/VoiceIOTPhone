import { describe, expect, it } from "vitest";
import type { GuestTableBill } from "./entryFlow";
import { billFigures, openLineSelections } from "./guestBillSummary";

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
});
