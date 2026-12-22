import type { GuestTableBill } from "./entryFlow";
import { billRows } from "./guestBillSummary";

export type BillLock = "open" | "reserved" | "paid" | "waiting_for_runner" | "held";
export type DinerBillRow = ReturnType<typeof billRows>[number];

export interface DinerBillCard {
  guestId: string;
  name: string;
  amountMinor: number;
  outstandingMinor: number;
  status: BillLock;
  method: string | null;
  payerName: string | null;
  payerId: string | null;
  coveredByName: string | null;
  rows: DinerBillRow[];
}

const STATUS_RANK: Record<BillLock, number> = {
  waiting_for_runner: 4,
  reserved: 3,
  held: 2,
  open: 1,
  paid: 0,
};

function cashCoversRow(bill: GuestTableBill, row: DinerBillRow) {
  const requests = bill.cashRequests ?? [];
  if (!requests.length) return false;
  return requests.some((request) => {
    if (!request.accountId) return false;
    const account = bill.accounts?.find((entry) => entry.accountId === request.accountId);
    if (!account) return request.participantAuthUid === row.guestId;
    return account.lines.some((line) => {
      if (line.shareParticipantId) return line.shareParticipantId === row.guestId
        && (!line.orderId || line.orderId === row.ticket.orderId)
        && (!line.lineId || line.lineId === row.line.lineId);
      if (line.orderId && line.lineId) return line.orderId === row.ticket.orderId && line.lineId === row.line.lineId;
      return request.participantAuthUid === row.guestId;
    });
  });
}

export function dinerRowLock(bill: GuestTableBill, row: DinerBillRow): BillLock {
  if (row.lock === "held") return "held";
  if (row.lock === "paid") return "paid";
  if (row.lock === "waiting_for_runner" || cashCoversRow(bill, row)) return "waiting_for_runner";
  if (row.lock === "reserved") return "reserved";
  return "open";
}

function cardStatus(locks: BillLock[]): BillLock {
  if (!locks.length) return "open";
  if (locks.every((lock) => lock === "paid")) return "paid";
  return locks.reduce((worst, lock) => (STATUS_RANK[lock] > STATUS_RANK[worst] ? lock : worst), "paid" as BillLock);
}

function coveringPayment(bill: GuestTableBill, guestId: string) {
  return [...(bill.payments ?? [])].reverse().find((payment) => payment.coverage.some((line) => line.guestId === guestId)) ?? null;
}

export function dinerBillCards(
  bill: GuestTableBill,
  diners: Array<{ id: string; displayName: string }> = [],
  fallbackName = "Guest",
): DinerBillCard[] {
  const rows = billRows(bill).filter(({ ticket, line }) => ticket.status !== "CANCELLED" && (line.quantity || 0) > 0);
  const names = new Map<string, string>();
  for (const diner of [...(bill.participants ?? []), ...diners]) {
    if (diner.id && diner.displayName.trim()) names.set(diner.id, diner.displayName.trim());
  }
  for (const ticket of bill.orders) {
    if (ticket.guestId && ticket.guestName?.trim() && !names.has(ticket.guestId)) names.set(ticket.guestId, ticket.guestName.trim());
  }
  const rowOwner = (row: DinerBillRow) => row.guestId || row.ticket.guestName || `order:${row.ticket.orderId}`;
  const ids = new Set<string>([
    ...diners.map((diner) => diner.id),
    ...(bill.participants ?? []).map((diner) => diner.id),
    ...rows.map(rowOwner),
  ]);
  return [...ids].map((guestId) => {
    const owned = rows.filter((row) => rowOwner(row) === guestId);
    const locks = owned.map((row) => dinerRowLock(bill, row));
    const payment = coveringPayment(bill, guestId);
    const amountMinor = owned.reduce((sum, row) => sum + row.unitMinor * (row.line.shares?.length ? 1 : row.line.quantity), 0);
    const outstandingMinor = owned.reduce((sum, row) => {
      const lock = dinerRowLock(bill, row);
      if (lock === "paid" || lock === "held") return sum;
      return sum + row.unitMinor * (row.line.shares?.length ? 1 : row.line.quantity);
    }, 0);
    return {
      guestId,
      name: names.get(guestId) || owned[0]?.ticket.guestName || (guestId.startsWith("order:") ? fallbackName : guestId) || fallbackName,
      amountMinor,
      outstandingMinor,
      status: cardStatus(locks),
      method: payment?.method ?? null,
      payerName: payment?.payerName || (payment?.payerId ? names.get(payment.payerId) ?? null : null),
      payerId: payment?.payerId ?? null,
      coveredByName: payment && payment.payerId && payment.payerId !== guestId
        ? (payment.payerName || names.get(payment.payerId) || fallbackName)
        : null,
      rows: owned,
    };
  }).sort((left, right) => left.name.localeCompare(right.name) || left.guestId.localeCompare(right.guestId));
}

export function sharedBillRows(bill: GuestTableBill) {
  return billRows(bill).filter(({ ticket, line, selection }) =>
    ticket.status !== "CANCELLED" && (line.quantity || 0) > 0 && ticket.shared && !selection.shareParticipantId);
}

export function paymentCoveredNames(
  payment: NonNullable<GuestTableBill["payments"]>[number],
  nameOf: (id?: string | null) => string,
) {
  return [...new Set(payment.coverage.map((line) => line.guestName?.trim() || nameOf(line.guestId)).filter(Boolean))];
}
