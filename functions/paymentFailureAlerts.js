import { FieldValue } from "firebase-admin/firestore";

export function paymentFailureIncidentId(sessionId, participantAuthUid) {
  return `${String(sessionId ?? "").trim()}__${String(participantAuthUid ?? "").trim()}`;
}

export function paymentFailureView(row) {
  if (!row || row.status !== "OPEN") return null;
  return {
    incidentId: row.id ?? paymentFailureIncidentId(row.tableSessionId, row.participantAuthUid),
    sessionId: String(row.tableSessionId ?? ""),
    tableLabel: String(row.tableLabel ?? ""),
    guestName: String(row.guestName ?? ""),
    participantAuthUid: String(row.participantAuthUid ?? ""),
    accountId: row.accountId ? String(row.accountId) : null,
    billAmountMinor: Number(row.billAmountMinor ?? 0),
    outstandingMinor: Number(row.outstandingMinor ?? 0),
    failureCount: Number(row.failureCount ?? 1),
  };
}

export function nextPaymentFailure(existing, entry) {
  const failureCount = existing?.status === "OPEN" ? Number(existing.failureCount ?? 1) + 1 : 1;
  return {
    restaurantId: entry.restaurantId,
    branchId: entry.branchId,
    tableSessionId: entry.tableSessionId,
    tableLabel: String(entry.tableLabel ?? ""),
    participantAuthUid: entry.participantAuthUid,
    guestName: String(entry.guestName ?? ""),
    accountId: entry.accountId || null,
    targets: entry.targets ?? [],
    billAmountMinor: Number(entry.billAmountMinor ?? 0),
    outstandingMinor: Number(entry.outstandingMinor ?? 0),
    reason: entry.reason === "PAYPLUS_DECLINED" ? "PAYPLUS_DECLINED" : entry.reason === "PAYPLUS_RECONCILIATION" ? "PAYPLUS_RECONCILIATION" : "SIMULATED_FAILURE",
    status: "OPEN",
    failureCount,
  };
}

export function incidentRef(db, sessionId, participantAuthUid) {
  return db.collection("paymentFailureIncidents").doc(paymentFailureIncidentId(sessionId, participantAuthUid));
}

export function writeOpenPaymentFailure(tx, db, existing, entry) {
  const row = nextPaymentFailure(existing, entry);
  tx.set(incidentRef(db, entry.tableSessionId, entry.participantAuthUid), {
    ...row,
    updatedAt: FieldValue.serverTimestamp(),
    ...(existing?.status === "OPEN" ? {} : { createdAt: FieldValue.serverTimestamp(), resolvedAt: null }),
  }, { merge: true });
  return row;
}

export async function loadSessionPaymentFailures(tx, db, tableSessionId) {
  const query = db.collection("paymentFailureIncidents").where("tableSessionId", "==", tableSessionId);
  const snap = await (tx ? tx.get(query) : query.get());
  return snap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...doc.data() }));
}

function componentFor(orders, target) {
  const order = orders.find(entry => entry.id === target.orderId);
  const line = order?.lines?.find(entry => entry.lineId === target.lineId);
  if (target.shareParticipantId) return line?.shares?.find(share => share.participantId === target.shareParticipantId);
  return target.optionId ? line?.modifiers?.find(option => option.optionId === target.optionId) : line;
}

/** Store the required paid count, including units that were already paid before this attempt. */
export function paymentFailureTargets(orders, coverage) {
  const targets = new Map();
  for (const item of coverage) {
    const target = {
      orderId: item.orderId, lineId: item.lineId, optionId: item.optionId ?? null,
      shareParticipantId: item.shareParticipantId ?? null,
    };
    const key = JSON.stringify(target);
    const previous = targets.get(key);
    const paid = previous?.requiredPaidQuantity ?? Number(componentFor(orders, target)?.quantityPaid ?? 0);
    targets.set(key, { ...target, requiredPaidQuantity: paid + Number(item.quantity) });
  }
  return [...targets.values()];
}

export function resolvePaymentFailures(tx, rows, { visit, accountId = null, all = false }) {
  for (const row of rows) {
    if (row.status !== "OPEN" || row.restaurantId !== visit.session.restaurantId
      || row.branchId !== visit.session.branchId) continue;
    const account = visit.accounts.find(entry => entry.id === row.accountId);
    // Legacy account incidents have no snapshot of the paid count at the time of the decline.
    const targets = row.targets?.length ? row.targets : paymentFailureTargets([], account?.lines ?? []);
    const covered = targets.length > 0 && targets.every(target => {
      const component = componentFor(visit.orders, target);
      return target.shareParticipantId ? component?.status === "PAID"
        : Number(component?.quantityPaid ?? 0) >= target.requiredPaidQuantity;
    });
    const sameAccount = accountId && row.accountId === accountId;
    if (!sameAccount && !covered && !(all && !targets.length)) continue;
    tx.update(row.ref, {
      status: "RESOLVED",
      resolvedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
}
