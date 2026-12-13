import type { GuestTableBill } from "./entryFlow";

export function billFigures(bill: Pick<GuestTableBill, "grossTotalMinor" | "paidMinor" | "outstandingMinor">) {
  const total = Math.max(0, Number(bill.grossTotalMinor) || 0);
  const paid = Math.min(total, Math.max(0, Number(bill.paidMinor) || 0));
  const left = Math.max(0, Number(bill.outstandingMinor) || 0);
  return { total, paid, left, progress: total > 0 ? paid / total : 0 };
}

function lineIsOpen(line: GuestTableBill["orders"][number]["lines"][number]): boolean {
  const available = typeof line.availableQuantity === "number" ? Math.max(0, line.availableQuantity) : 0;
  return Boolean(line.lineId) && typeof line.unitPriceMinor === "number" && available > 0 && (line.lock == null || line.lock === "open");
}

/** Open personal lines already accepted for this guest. Shared dishes stay on the table remainder. */
export function openLineSelections(bill: GuestTableBill, guestId: string | null) {
  if (!guestId) return [];
  const selections: Array<{ orderId: string; lineId: string; quantity: number }> = [];
  for (const ticket of bill.orders) {
    if (ticket.shared === true || ticket.guestId !== guestId) continue;
    for (const line of ticket.lines) {
      if (!lineIsOpen(line) || !line.lineId) continue;
      const available = Math.max(0, line.availableQuantity ?? 0);
      selections.push({ orderId: ticket.orderId, lineId: line.lineId, quantity: available });
    }
  }
  return selections;
}
