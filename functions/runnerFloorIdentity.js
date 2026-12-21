const scoped = (row, session) => row && row.restaurantId === session.restaurantId && row.branchId === session.branchId
  && row.tableSessionId === session.id;
const name = (value) => typeof value === "string" ? value.trim() : "";

/** Resolve cash ownership from the authoritative reserved account, not the display name. */
export function runnerCashIdentity(intent, account, orders, people, session) {
  const payerId = intent.participantAuthUid;
  const guestName = name(people.get(payerId)) || name(intent.guestDisplayName);
  if (!scoped(account, session) || account.status !== "RESERVED" || account.participantAuthUid !== payerId
    || account.id !== intent.accountId || account.intentId !== intent.id) return { guestName, coveredGuestNames: [] };
  const byId = new Map(orders.filter((order) => scoped(order, session)).map((order) => [order.id, order]));
  const covered = new Set();
  for (const line of Array.isArray(account.lines) ? account.lines : []) {
    const order = byId.get(line.orderId);
    if (!order) continue;
    const id = line.shareParticipantId || order.beneficiaryParticipantId || order.participantAuthUid;
    if (id) covered.add(id);
  }
  // If the guest pays only their own items the existing compact payer display is sufficient.
  const coveredGuestNames = [...covered].some((id) => id !== payerId)
    ? [...covered].map((id) => id === payerId ? guestName : name(people.get(id))).filter(Boolean) : [];
  return { guestName, coveredGuestNames };
}
