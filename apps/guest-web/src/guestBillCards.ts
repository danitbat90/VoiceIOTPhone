import type { GuestTableBill } from "./entryFlow";
import { billRows } from "./guestBillSummary";

export type BillLock = "open" | "reserved" | "paid" | "waiting_for_runner" | "held" | "written_off";
export type DinerBillRow = ReturnType<typeof billRows>[number];
type BillPayment = NonNullable<GuestTableBill["payments"]>[number];

export interface RowPayment {
  paymentId: string;
  method: string;
  payerId: string | null;
  payerName: string | null;
  staffRecorded: boolean;
}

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
  written_off: 0,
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
  if (row.lock === "written_off") return "written_off";
  if (row.lock === "held") return "held";
  if (row.lock === "paid") return "paid";
  if (row.lock === "waiting_for_runner" || cashCoversRow(bill, row)) return "waiting_for_runner";
  if (row.lock === "reserved") return "reserved";
  return "open";
}

function cardStatus(locks: BillLock[]): BillLock {
  if (!locks.length) return "open";
  if (locks.every((lock) => lock === "written_off")) return "written_off";
  if (locks.every((lock) => lock === "paid" || lock === "written_off")) return "paid";
  return locks.reduce((worst, lock) => (STATUS_RANK[lock] > STATUS_RANK[worst] ? lock : worst), "paid" as BillLock);
}

/** Guest cash requests are also stored as STAFF_RECORDED, but they keep the requesting guest as payer. */
export function isStaffRecordedCash(payment: BillPayment) {
  return payment.method === "CASH" && !payment.payerId
    && (!payment.recordingSource || payment.recordingSource === "STAFF_RECORDED");
}

/** Payments whose own allocation covers this exact line or share. */
function rowPayments(bill: GuestTableBill, row: DinerBillRow): BillPayment[] {
  const lineId = row.line.lineId;
  if (!lineId || row.lock === "written_off") return [];
  const share = row.selection.shareParticipantId;
  return (bill.payments ?? []).filter((payment) => payment.coverage.some((entry) =>
    entry.orderId === row.ticket.orderId && entry.lineId === lineId && (!share || entry.guestId === share)));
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
    const allocations = owned.map(row => rowPayments(bill, row));
    const covering = [...new Set(allocations.flat())];
    const missingCoverage = owned.some((row, index) => row.lock === "paid" && allocations[index].length === 0);
    const first = missingCoverage ? null : covering[0] ?? null;
    // The collapsed card summarizes only when every covering payment agrees.
    const samePayer = covering.every((entry) => entry.payerId === first?.payerId && entry.payerName === first?.payerName
      && isStaffRecordedCash(entry) === (first && isStaffRecordedCash(first)));
    const sameMethod = covering.every((entry) => entry.method === first?.method);
    const payment = samePayer ? first : null;
    const amountMinor = owned.reduce((sum, row) => row.lock === "written_off" ? sum
      : sum + row.unitMinor * (row.line.shares?.length ? 1 : row.line.quantity), 0);
    const outstandingMinor = owned.reduce((sum, row) => {
      const lock = dinerRowLock(bill, row);
      if (lock === "paid" || lock === "held" || lock === "written_off") return sum;
      const unpaidUnits = row.line.quantity - (row.line.paidQuantity ?? 0);
      return sum + row.unitMinor * (row.line.shares?.length ? 1 : Math.max(0, unpaidUnits));
    }, 0);
    return {
      guestId,
      name: names.get(guestId) || owned[0]?.ticket.guestName || (guestId.startsWith("order:") ? fallbackName : guestId) || fallbackName,
      amountMinor,
      outstandingMinor,
      status: cardStatus(locks),
      method: sameMethod ? first?.method ?? null : null,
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

export function dinerRowPayments(
  bill: GuestTableBill,
  row: DinerBillRow,
  diners: Array<{ id: string; displayName: string }> = [],
  fallbackName = "Guest",
): RowPayment[] {
  const nameOf = (id: string) => diners.find((diner) => diner.id === id)?.displayName.trim()
    || bill.participants?.find((diner) => diner.id === id)?.displayName.trim()
    || bill.orders.find((ticket) => ticket.guestId === id && ticket.guestName?.trim())?.guestName?.trim()
    || fallbackName;
  return rowPayments(bill, row).map((payment) => ({
    paymentId: payment.paymentId,
    method: payment.method,
    payerId: payment.payerId ?? null,
    payerName: payment.payerName || (payment.payerId ? nameOf(payment.payerId) : null),
    staffRecorded: isStaffRecordedCash(payment),
  }));
}

/** Total amount and split size of each shared order that has server-computed shares. */
export function sharedBillSplits(bill: GuestTableBill) {
  return bill.orders.flatMap((ticket) => {
    if (!ticket.shared || ticket.status === "CANCELLED") return [];
    const lines = ticket.lines.filter((line) => (line.quantity || 0) > 0 && line.shares?.length);
    const shares = lines.flatMap((line) => line.shares ?? []);
    if (!shares.length) return [];
    return [{
      ticket,
      lines,
      amountMinor: shares.reduce((sum, share) => sum + (Number(share.amountMinor) || 0), 0),
      splitCount: new Set(shares.map((share) => share.participantId)).size,
    }];
  });
}

export function paymentCoveredNames(
  payment: BillPayment,
  nameOf: (id?: string | null) => string,
) {
  return [...new Set(payment.coverage.map((line) => line.guestName?.trim() || (line.guestId ? nameOf(line.guestId) : "")).filter(Boolean))];
}
