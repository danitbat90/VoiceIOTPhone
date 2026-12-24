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

export function resolvePaymentFailures(tx, rows, { participantAuthUid = null, accountId = null, all = false } = {}) {
  for (const row of rows) {
    if (row.status !== "OPEN") continue;
    if (!all && participantAuthUid && row.participantAuthUid !== participantAuthUid) continue;
    if (!all && accountId && row.accountId && row.accountId !== accountId) continue;
    tx.update(row.ref, {
      status: "RESOLVED",
      resolvedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
}
