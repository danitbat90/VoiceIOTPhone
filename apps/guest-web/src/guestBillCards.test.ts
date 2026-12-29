import { describe, expect, it } from "vitest";
import type { GuestTableBill } from "./entryFlow";
import { dinerBillCards, dinerRowPayments, paymentCoveredNames, sharedBillSplits } from "./guestBillCards";

const bill: GuestTableBill = {
  currency: "ILS",
  grossItemsMinor: 4200,
  serviceChargeMinor: 0,
  grossTotalMinor: 4200,
  paidMinor: 1800,
  outstandingMinor: 2400,
  participants: [
    { id: "ada", displayName: "Ada" },
    { id: "ben", displayName: "Ben" },
    { id: "cara", displayName: "Cara" },
  ],
  orders: [
    {
      orderId: "ada-order",
      status: "SUBMITTED",
      subtotalMinor: 1800,
      guestId: "ada",
      guestName: "Ada",
      lines: [{ lineId: "hummus", name: "Hummus", quantity: 1, availableQuantity: 0, unitPriceMinor: 1800, extrasMinor: 0, modifiers: [], lock: "paid" }],
    },
    {
      orderId: "ben-order",
      status: "SUBMITTED",
      subtotalMinor: 1400,
      guestId: "ben",
      guestName: "Ben",
      lines: [{ lineId: "pepsi", name: "Pepsi", quantity: 1, availableQuantity: 1, unitPriceMinor: 1400, extrasMinor: 0, modifiers: [], lock: "open" }],
    },
    {
      orderId: "shared",
      status: "SUBMITTED",
      subtotalMinor: 1000,
      shared: true,
      lines: [{
        lineId: "fries", name: "Fries", quantity: 1, availableQuantity: 1, unitPriceMinor: 1000, extrasMinor: 0, modifiers: [], lock: "open",
        shares: [
          { participantId: "ada", amountMinor: 334, status: "PAID" },
          { participantId: "ben", amountMinor: 333, status: "OPEN" },
          { participantId: "cara", amountMinor: 333, status: "OPEN" },
        ],
      }],
    },
  ],
  payments: [{
    paymentId: "pay-1",
    method: "CASH",
    amountMinor: 2134,
    payerId: "ben",
    payerName: "Ben",
    coverage: [
      { orderId: "ada-order", lineId: "hummus", name: "Hummus", quantity: 1, guestId: "ada", guestName: "Ada", amountMinor: 1800 },
      { orderId: "shared", lineId: "fries", name: "Fries", quantity: 1, guestId: "ada", guestName: "Ada", amountMinor: 334 },
    ],
  }],
};

describe("diner bill cards", () => {
  it("builds one VAT-inclusive card per diner without double-counting shared shares", () => {
    const cards = dinerBillCards(bill);
    expect(cards.map((card) => card.guestId)).toEqual(["ada", "ben", "cara"]);
    expect(cards.find((card) => card.guestId === "ada")).toMatchObject({
      amountMinor: 2134, status: "paid", method: "CASH", payerName: "Ben", coveredByName: "Ben",
    });
    expect(cards.find((card) => card.guestId === "ben")?.amountMinor).toBe(1733);
    expect(cards.find((card) => card.guestId === "cara")?.amountMinor).toBe(333);
    expect(cards.reduce((sum, card) => sum + card.amountMinor, 0)).toBe(4200);
    expect(cards.find((card) => card.guestId === "ada")?.rows.map((row) => row.line.name)).toEqual(["Hummus", "Fries"]);
  });

  it("names every covered diner on a payment", () => {
    expect(paymentCoveredNames(bill.payments![0], (id) => id ?? "")).toEqual(["Ada"]);
    const later = structuredClone(bill);
    later.payments!.push({
      paymentId: "pay-2", method: "DEMO_CARD", amountMinor: 333, payerId: "cara", payerName: "Cara",
      coverage: [{ orderId: "shared", lineId: "fries", name: "Fries", quantity: 1, guestId: "cara", guestName: "Cara", amountMinor: 333 }],
    });
    expect(dinerBillCards(later).find((card) => card.guestId === "cara")).toMatchObject({
      method: "DEMO_CARD", payerName: "Cara",
    });
  });

  it("IMP-46 retains the total split but excludes written-off shares from the diner balance", () => {
    const next = structuredClone(bill);
    next.orders[2].lines[0].shares![2].status = "WRITTEN_OFF";
    expect(sharedBillSplits(next)[0]).toMatchObject({ amountMinor: 1000, splitCount: 3 });
    const cara = dinerBillCards(next).find(card => card.guestId === "cara")!;
    expect(cara).toMatchObject({ status: "written_off", amountMinor: 0, outstandingMinor: 0 });
    expect(dinerRowPayments(next, cara.rows[0])).toEqual([]);
  });

  it("IMP-46 keeps partial payments on their own line and counts only the unpaid units", () => {
    const next = structuredClone(bill);
    const line = next.orders[0].lines[0];
    Object.assign(line, { quantity: 2, paidQuantity: 1, availableQuantity: 1, lock: "open" });
    const ada = dinerBillCards(next).find(card => card.guestId === "ada")!;
    expect(ada.outstandingMinor).toBe(1800);
    expect(dinerRowPayments(next, ada.rows[0])[0]).toMatchObject({ payerName: "Ben", method: "CASH" });
  });

  it("IMP-46 does not assign an unrelated payment to a paid share with missing coverage", () => {
    const next = structuredClone(bill);
    next.orders[2].lines[0].shares![2].status = "PAID";
    const cara = dinerBillCards(next).find(card => card.guestId === "cara")!;
    expect(cara).toMatchObject({ status: "paid", payerName: null, method: null });
    expect(dinerRowPayments(next, cara.rows[0])).toEqual([]);
  });

  it("shows waiting for runner on a reserved cash share", () => {
    const waiting = structuredClone(bill);
    waiting.orders[1].lines[0].lock = "reserved";
    waiting.cashRequests = [{ intentId: "cash-1", billAmountMinor: 1400, accountId: "acct", participantAuthUid: "ben" }];
    waiting.accounts = [{
      accountId: "acct", status: "RESERVED", participantAuthUid: "ben", billAmountMinor: 1400, fullSelectionPriceMinor: 1400,
      lines: [{ name: "Pepsi", quantity: 1, orderId: "ben-order", lineId: "pepsi" }],
    }];
    expect(dinerBillCards(waiting).find((card) => card.guestId === "ben")?.status).toBe("waiting_for_runner");
  });
});
