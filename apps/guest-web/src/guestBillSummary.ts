import type { GuestTableBill, PaySelection } from "./entryFlow";

export function billFigures(bill: Pick<GuestTableBill, "grossTotalMinor" | "paidMinor" | "outstandingMinor">) {
  const total = Math.max(0, Number(bill.grossTotalMinor) || 0);
  const paid = Math.min(total, Math.max(0, Number(bill.paidMinor) || 0));
  const left = Math.max(0, Number(bill.outstandingMinor) || 0);
  return { total, paid, left, progress: total > 0 ? paid / total : 0 };
}

export function hasHeld(bill: GuestTableBill) {
  return bill.hasHeldItems || bill.tasks?.some(task => task.status === "HELD")
    || bill.heldItems?.some(item => item.approvalPending)
    || bill.orders.some(ticket => ticket.lines.some(line => line.lock === "held"));
}

export function allocationKey({ orderId, lineId, shareParticipantId }: PaySelection) {
  return JSON.stringify([orderId, lineId, shareParticipantId]);
}

/** One payable unit per server share, regardless of the number of plates ordered. */
export function billRows(bill: GuestTableBill) {
  const heldOrders = new Set(bill.tasks?.filter(task => task.status === "HELD").map(task => task.orderId));
  const hasLineLocks = bill.orders.some(ticket => ticket.lines.some(line => line.lock === "held"));
  const unidentifiedHold = !hasLineLocks && !heldOrders.size && hasHeld(bill);
  return bill.orders.flatMap(ticket => ticket.lines.flatMap((line, index) => {
    const shares = line.shares?.length ? line.shares : [null];
    return shares.map(share => {
      const held = line.lock === "held" || (!hasLineLocks && heldOrders.has(ticket.orderId));
      const lock = share?.status === "WRITTEN_OFF" ? "written_off"
        : held ? "held" : share?.status === "PAID" ? "paid"
        : share?.status === "RESERVED" && line.lock !== "waiting_for_runner" ? "reserved" : line.lock;
      const unitMinor = share?.amountMinor ?? ((line.unitPriceMinor ?? 0) + (line.extrasMinor ?? 0));
      const available = !unidentifiedHold && ticket.status !== "CANCELLED" && line.lineId && (!lock || lock === "open")
        && (line.availableQuantity ?? line.quantity) > 0 && Number.isSafeInteger(unitMinor) && unitMinor > 0
        ? share ? 1 : ticket.shared ? 0 : line.availableQuantity ?? line.quantity : 0;
      const selection: PaySelection = {
        orderId: ticket.orderId, lineId: line.lineId ?? "", quantity: available,
        ...(share ? { shareParticipantId: share.participantId } : {}),
      };
      return {
        ticket, line, lock, unitMinor, available, selection, guestId: share?.participantId ?? ticket.guestId,
        key: line.lineId ? allocationKey(selection) : `${ticket.orderId}-${index}`,
      };
    });
  }));
}

export function openLineSelections(bill: GuestTableBill, guestId: string | null): PaySelection[] {
  return guestId ? billRows(bill).filter(row => row.guestId === guestId && row.available).map(row => row.selection) : [];
}
